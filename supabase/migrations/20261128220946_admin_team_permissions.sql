begin;
alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles add constraint profiles_role_check check(role in ('owner','admin','maker','customer'));
alter table public.profiles add column maker_permissions text[] not null default array['products','orders','customers','calendar']
  check(maker_permissions <@ array['products','orders','customers','calendar']::text[]);

create or replace function roomlet_private.is_staff() returns boolean language sql stable security definer set search_path='' as $$
  select roomlet_private.active_login_session() and exists(select 1 from public.profiles where id=auth.uid() and role in ('owner','admin','maker'))
$$;
create function roomlet_private.has_permission(p_permission text) returns boolean language sql stable security definer set search_path='' as $$
  select roomlet_private.active_login_session() and exists(select 1 from public.profiles where id=auth.uid()
    and (role in ('owner','admin') or (role='maker' and p_permission=any(maker_permissions))))
$$;
create function roomlet_private.require_manager() returns void language plpgsql security definer set search_path='' as $$
begin
  if not roomlet_private.active_login_session() then raise exception 'Active session required' using errcode='42501'; end if;
  perform id from public.profiles where id=auth.uid() and role in ('owner','admin') for share;
  if not found then raise exception 'Workshop manager required' using errcode='42501'; end if;
end $$;
create function roomlet_private.require_permission(p_permission text) returns void language plpgsql security definer set search_path='' as $$
begin
  if not roomlet_private.active_login_session() then raise exception 'Active session required' using errcode='42501'; end if;
  perform id from public.profiles where id=auth.uid() and (role in ('owner','admin') or (role='maker' and p_permission=any(maker_permissions))) for share;
  if not found then raise exception 'Permission required' using errcode='42501'; end if;
end $$;
revoke all on function roomlet_private.has_permission(text),roomlet_private.require_manager(),roomlet_private.require_permission(text) from public,anon,authenticated;
grant execute on function roomlet_private.has_permission(text) to authenticated;

-- An append-only history, separate from marketing analytics and Auth identities.
create table roomlet_private.admin_history(
  id bigint generated always as identity primary key,
  actor_id uuid, target_id uuid, action text not null,
  before_value jsonb not null, after_value jsonb not null,
  created_at timestamptz not null default clock_timestamp()
);
alter table roomlet_private.admin_history enable row level security;
revoke all on roomlet_private.admin_history from public,anon,authenticated;
create function roomlet_private.record_access_change() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.role is distinct from new.role or old.maker_permissions is distinct from new.maker_permissions then
    insert into roomlet_private.admin_history(actor_id,target_id,action,before_value,after_value)
    values(auth.uid(),new.id,'member_access',jsonb_build_object('role',old.role,'permissions',old.maker_permissions),jsonb_build_object('role',new.role,'permissions',new.maker_permissions));
  end if;
  return new;
end $$;
revoke all on function roomlet_private.record_access_change() from public,anon,authenticated;
create trigger record_member_access after update of role,maker_permissions on public.profiles for each row execute function roomlet_private.record_access_change();

create function roomlet_private.change_member_access(p_user_id uuid,p_role text,p_permissions text[],p_expected_role text,p_version timestamptz default null) returns void
language plpgsql security definer set search_path='' as $$
declare previous text; normalized text[]; stamp timestamptz;
begin
  -- Serialize role changes before taking actor / target row locks, including self-demotion.
  perform pg_advisory_xact_lock(6141041);
  perform roomlet_private.require_manager();
  if p_role is null or p_role not in ('admin','maker','customer') then raise exception 'Owner management prohibited' using errcode='42501'; end if;
  select role,updated_at into previous,stamp from public.profiles where id=p_user_id for update;
  if not found then raise exception 'Account unavailable' using errcode='P0002'; end if;
  if previous='owner' then raise exception 'Owner management prohibited' using errcode='42501'; end if;
  if previous is distinct from p_expected_role then raise exception 'Access changed; reload' using errcode='40001'; end if;
  if p_version is not null and p_version<>stamp then raise exception 'Access changed; reload' using errcode='40001'; end if;
  if p_permissions is null or not(p_permissions <@ array['products','orders','customers','calendar']::text[]) or array_position(p_permissions,null) is not null then raise exception 'Invalid permissions' using errcode='22023'; end if;
  perform id from auth.users where id=p_user_id and (banned_until is null or banned_until<now()) for share;
  if not found then raise exception 'Account unavailable' using errcode='P0002'; end if;
  select coalesce(array_agg(distinct x order by x),'{}') into normalized from unnest(p_permissions) x;
  update public.profiles set role=p_role,maker_permissions=case when p_role='maker' then normalized else '{}' end where id=p_user_id;
end $$;
create function public.roomlet_change_member_access(p_user_id uuid,p_role text,p_permissions text[],p_expected_role text,p_version timestamptz default null) returns void
language sql security invoker set search_path='' as $$select roomlet_private.change_member_access(p_user_id,p_role,p_permissions,p_expected_role,p_version)$$;
create function public.roomlet_team_history() returns table(id bigint,actor_id uuid,target_id uuid,action text,before_value jsonb,after_value jsonb,created_at timestamptz)
language plpgsql security definer set search_path='' as $$begin
  perform roomlet_private.require_manager();
  return query select h.id,h.actor_id,h.target_id,h.action,h.before_value,h.after_value,h.created_at from roomlet_private.admin_history h order by h.id desc limit 100;
end $$;
revoke all on function roomlet_private.change_member_access(uuid,text,text[],text,timestamptz),public.roomlet_change_member_access(uuid,text,text[],text,timestamptz),public.roomlet_team_history() from public,anon,authenticated;
grant execute on function roomlet_private.change_member_access(uuid,text,text[],text,timestamptz),public.roomlet_change_member_access(uuid,text,text[],text,timestamptz),public.roomlet_team_history() to authenticated;

-- Keep the owner-only primitive and all Auth protection triggers unchanged.
-- Upgrade only the enumerated operational functions; fail rather than silently miss a guard.
do $$ declare signature text; definition text; begin
  foreach signature in array array['roomlet_private.team_members()','roomlet_private.find_team_account(text)',
    'public.save_workshop_support(text)','public.save_workshop_section(text,jsonb,timestamp with time zone)',
    'roomlet_private.guard_workshop_changes()'] loop
    definition:=pg_get_functiondef(signature::regprocedure);
    if position('roomlet_private.require_owner()' in definition)=0 then raise exception 'Missing expected guard: %',signature; end if;
    definition:=replace(definition,'roomlet_private.require_owner()','roomlet_private.require_manager()');
    if signature='roomlet_private.team_members()' then definition:=replace(definition,'''owner'',''maker''','''owner'',''admin'',''maker'''); end if;
    execute definition;
  end loop;
end $$;
create or replace function public.roomlet_workshop_business() returns jsonb language plpgsql stable security definer set search_path='' as $$begin
  perform roomlet_private.require_staff();
  if not roomlet_private.has_permission('settings') then return '{}'::jsonb; end if;
  return (select business_settings from public.workshop_settings where id=1);
end $$;

-- Older open Team forms use the same transaction and history; they cannot bypass it.
create or replace function roomlet_private.grant_maker_by_id(p_user_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare previous text; begin
  perform pg_advisory_xact_lock(6141041); perform roomlet_private.require_manager();
  select role into previous from public.profiles where id=p_user_id;
  if previous not in ('customer','maker') then raise exception 'Role cannot be changed here' using errcode='42501'; end if;
  perform roomlet_private.change_member_access(p_user_id,'maker',array['products','orders','customers','calendar'],previous);
end $$;
create or replace function roomlet_private.grant_maker_access(p_email text) returns void language plpgsql security definer set search_path='' as $$
declare target uuid; begin
  perform roomlet_private.require_manager();
  select id into strict target from auth.users where lower(email)=lower(btrim(p_email)) and email_confirmed_at is not null;
  perform roomlet_private.grant_maker_by_id(target);
end $$;
create or replace function roomlet_private.revoke_maker_access(p_user_id uuid) returns void language plpgsql security definer set search_path='' as $$begin
  perform roomlet_private.change_member_access(p_user_id,'customer','{}','maker');
end $$;

-- Table policies respect each maker switch, even with a still-valid older JWT.
do $$ declare t text; permission text; begin
  foreach t in array array['products','product_media','categories','product_units','product_offers','content_drafts','product_costs','orders','order_items','custom_requests','production_jobs','production_updates','analytics_events','blocked_periods'] loop
    permission:=case when t in ('orders','order_items') then 'orders' when t='custom_requests' then 'customers'
      when t in ('production_jobs','production_updates','blocked_periods') then 'calendar' when t='analytics_events' then 'analytics' else 'products' end;
    execute format('drop policy staff_read on public.%I',t);
    execute format('create policy staff_read on public.%I for select to authenticated using ((select roomlet_private.has_permission(%L)))',t,permission);
  end loop;
end $$;
drop policy create_category on public.categories;
create policy create_category on public.categories for insert to authenticated with check((select roomlet_private.has_permission('products')));
drop policy owner_blocks on public.blocked_periods;
create policy manager_blocks on public.blocked_periods for all to authenticated using((select roomlet_private.has_permission('settings'))) with check((select roomlet_private.has_permission('settings')));

-- Both permissive and restrictive product-media policies must use the same permission.
do $$ declare p record; expression text; condition text; begin
  for p in select * from pg_policies where schemaname='storage' and tablename='objects' and (coalesce(qual,'')||coalesce(with_check,'')) like '%is_staff()%' loop
    expression:=replace(p.qual,'roomlet_private.is_staff()','roomlet_private.has_permission(''products'')');
    condition:=replace(p.with_check,'roomlet_private.is_staff()','roomlet_private.has_permission(''products'')');
    execute format('alter policy %I on storage.objects %s %s',p.policyname,case when expression is null then '' else 'using ('||expression||')' end,case when condition is null then '' else 'with check ('||condition||')' end);
  end loop;
end $$;
do $$ declare signature text; definition text; begin
  foreach signature in array array['roomlet_private.save_product(uuid,jsonb)','roomlet_private.delete_product(uuid,timestamp with time zone)'] loop
    definition:=pg_get_functiondef(signature::regprocedure);
    definition:=replace(definition,'roomlet_private.require_staff()','roomlet_private.require_permission(''products'')');
    execute definition;
  end loop;
end $$;

-- Costs are financial; makers can read/edit planned minutes without seeing or overwriting costs.
revoke select on public.product_costs from authenticated;
grant select(product_id,planned_minutes,created_at,updated_at) on public.product_costs to authenticated;
create function public.roomlet_product_cost(p_product_id uuid) returns bigint language plpgsql stable security definer set search_path='' as $$begin
  perform roomlet_private.require_manager();
  return (select cost_minor from public.product_costs where product_id=p_product_id);
end $$;
revoke all on function public.roomlet_product_cost(uuid) from public,anon,authenticated;
grant execute on function public.roomlet_product_cost(uuid) to authenticated;
create function roomlet_private.preserve_product_cost() returns trigger language plpgsql security definer set search_path='' as $$begin
  if auth.uid() is not null and not roomlet_private.has_permission('finances') then
    if tg_op='UPDATE' then new.cost_minor:=old.cost_minor; else new.cost_minor:=coalesce((select cost_minor from public.product_costs where product_id=new.product_id),0); end if;
  end if; return new;
end $$;
revoke all on function roomlet_private.preserve_product_cost() from public,anon,authenticated;
create trigger preserve_product_cost before insert or update on public.product_costs for each row execute function roomlet_private.preserve_product_cost();
create function public.roomlet_team_member(p_user_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$begin
  perform roomlet_private.require_manager();
  return (select jsonb_build_object('user_id',p.id,'display_name',p.display_name,'member_role',p.role,'permissions',p.maker_permissions,'updated_at',p.updated_at)
    from public.profiles p where p.id=p_user_id);
end $$;
revoke all on function public.roomlet_team_member(uuid) from public,anon,authenticated;
grant execute on function public.roomlet_team_member(uuid) to authenticated;
-- Caller can read their own permissions but never update them directly.
commit;
