begin;
-- One workshop: business configuration stays on its existing singleton row.
alter table public.workshop_settings add column business_settings jsonb not null default '{}' check(jsonb_typeof(business_settings)='object');
alter table public.working_hours add column preferred_minutes integer not null default 480 check(preferred_minutes between 1 and 1440);
update public.working_hours set preferred_minutes=minutes where minutes>0;
-- Table-level SELECT would expose newly added financial / pickup details to makers.
revoke select on public.workshop_settings from authenticated;
grant select(id,timezone,currency,buffer_minutes,created_at,updated_at,telegram_support_username) on public.workshop_settings to authenticated;
create function public.roomlet_workshop_business() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform roomlet_private.require_staff();
  if not exists(select 1 from public.profiles where id=auth.uid() and role='owner') then return '{}'::jsonb; end if;
  return (select business_settings from public.workshop_settings where id=1);
end $$;
create function public.save_workshop_section(p_section text,p_value jsonb,p_version timestamptz) returns timestamptz
language plpgsql security definer set search_path='' as $$
declare stamp timestamptz; keys text[]; k text; v jsonb; n integer;
begin
  perform roomlet_private.require_owner();
  select updated_at into stamp from public.workshop_settings where id=1 for update;
  if p_version is null or stamp<>p_version then raise exception 'Settings changed; reload' using errcode='40001'; end if;
  if jsonb_typeof(p_value) is distinct from 'object' then raise exception 'Invalid settings' using errcode='22023'; end if;
  keys:=case p_section
    when 'workshop' then array['name','description','territory','currency']
    when 'orders' then array['enabled','ready','made','custom','reserve_hours','payment_hours','sketch']
    when 'payment' then array['ready_percent','made_percent','custom_percent','instructions']
    when 'delivery' then array['courier','pickup','zone','city','address','instructions']
    when 'communications' then array['telegram','email','response_hours']
    when 'notifications' then array['telegram','email','orders','payments','deadlines']
    when 'schedule' then array['timezone','buffer','days'] else null end;
  if keys is null or not(p_value ?& keys) or p_value-keys<>'{}'::jsonb then raise exception 'Invalid fields' using errcode='22023'; end if;
  for k,v in select * from jsonb_each(p_value) loop
    if (p_section='orders' and k in ('enabled','ready','made','custom','sketch')) or (p_section='delivery' and k in ('courier','pickup')) or p_section='notifications' then
      if jsonb_typeof(v)<>'boolean' then raise exception 'Invalid switch' using errcode='22023'; end if;
    elsif k in ('reserve_hours','payment_hours','custom_percent') then
      if v<>'null'::jsonb and (v::text !~ '^[0-9]+$' or (v::text)::numeric not between 1 and (case when k='custom_percent' then 100 else 720 end)) then raise exception 'Invalid number' using errcode='22023'; end if;
    elsif p_section='schedule' or k in ('ready_percent','made_percent') then null;
    elsif jsonb_typeof(v)<>'string' or length(p_value->>k)>(case k when 'name' then 100 when 'city' then 100 when 'email' then 254 when 'telegram' then 32 when 'territory' then 300 when 'zone' then 300 when 'address' then 1000 when 'response_hours' then 500 else 2000 end) then
      raise exception 'Invalid text' using errcode='22023';
    end if;
  end loop;
  if p_section='orders' and p_value->'enabled'<>'false'::jsonb then raise exception 'Sales are not released' using errcode='22023'; end if;
  if p_section='payment' and (p_value->'ready_percent'<>'100'::jsonb or p_value->'made_percent'<>'50'::jsonb) then raise exception 'Invalid deposit' using errcode='22023'; end if;
  if p_section='workshop' then
    if btrim(p_value->>'name')='' or btrim(p_value->>'territory')='' or p_value->>'currency' !~ '^[A-Z]{3}$' then raise exception 'Invalid workshop' using errcode='22023'; end if;
    update public.workshop_settings set currency=p_value->>'currency' where id=1;
  end if;
  if p_section='communications' then
    if (p_value->>'telegram'<>'' and p_value->>'telegram' !~ '^[A-Za-z][A-Za-z0-9_]{4,31}$') or (p_value->>'email'<>'' and p_value->>'email' !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') then raise exception 'Invalid contact' using errcode='22023'; end if;
    update public.workshop_settings set telegram_support_username=p_value->>'telegram' where id=1;
  end if;
  if p_section='schedule' then
    if jsonb_typeof(p_value->'buffer') is distinct from 'number' or not exists(select 1 from pg_timezone_names where name=p_value->>'timezone') or p_value->>'buffer' !~ '^[0-9]+$' or (p_value->>'buffer')::numeric not between 0 and 1440 or jsonb_typeof(p_value->'days') is distinct from 'array' then raise exception 'Invalid schedule' using errcode='22023'; end if;
    if jsonb_array_length(p_value->'days')<>7 then raise exception 'Seven weekdays required' using errcode='22023'; end if;
    select count(distinct x->>'weekday') into n from jsonb_array_elements(p_value->'days') x;
    if n<>7 then raise exception 'Duplicate weekday' using errcode='22023'; end if;
    for v in select * from jsonb_array_elements(p_value->'days') loop
      if jsonb_typeof(v) is distinct from 'object' or jsonb_typeof(v->'weekday') is distinct from 'number' or jsonb_typeof(v->'minutes') is distinct from 'number' or jsonb_typeof(v->'preferred_minutes') is distinct from 'number' or not(v ?& array['weekday','minutes','preferred_minutes']) or v-array['weekday','minutes','preferred_minutes']<>'{}'::jsonb or (v->>'weekday') !~ '^[1-7]$' or (v->>'minutes') !~ '^[0-9]+$' or (v->>'preferred_minutes') !~ '^[0-9]+$' or (v->>'minutes')::numeric not between 0 and 1440 or (v->>'preferred_minutes')::numeric not between 1 and 1440 then raise exception 'Invalid day' using errcode='22023'; end if;
    end loop;
    -- Until Phase 04.3 can resolve allocations, never silently change planned work.
    if exists(select 1 from public.production_jobs where status in ('planned','active') and ends_at>now()) then raise exception 'Review scheduled production before changing capacity' using errcode='23514'; end if;
    update public.workshop_settings set timezone=p_value->>'timezone',buffer_minutes=(p_value->>'buffer')::int where id=1;
    insert into public.working_hours(weekday,minutes,preferred_minutes) select (x->>'weekday')::int,(x->>'minutes')::int,(x->>'preferred_minutes')::int from jsonb_array_elements(p_value->'days') x on conflict(weekday) do update set minutes=excluded.minutes,preferred_minutes=excluded.preferred_minutes;
  else
    update public.workshop_settings set business_settings=jsonb_set(business_settings,array[p_section],p_value) where id=1;
  end if;
  return (select updated_at from public.workshop_settings where id=1);
end $$;
revoke all on function public.roomlet_workshop_business(),public.save_workshop_section(text,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.roomlet_workshop_business(),public.save_workshop_section(text,jsonb,timestamptz) to authenticated;
-- Legacy form writes remain available to owners only; no bypass through the old RPC.
create function roomlet_private.guard_workshop_changes() returns trigger language plpgsql security definer set search_path='' as $$
declare capacity_changed boolean;
begin
  if auth.uid() is not null then perform roomlet_private.require_owner(); end if;
  if tg_table_name='working_hours' then
    perform 1 from public.workshop_settings where id=1 for update;
    capacity_changed := tg_op='INSERT' or new.minutes is distinct from old.minutes;
    if new.minutes>0 and (tg_op='INSERT' or new.preferred_minutes=old.preferred_minutes) then new.preferred_minutes:=new.minutes; end if;
  else
    capacity_changed := new.timezone is distinct from old.timezone or new.buffer_minutes is distinct from old.buffer_minutes;
  end if;
  if capacity_changed and exists(select 1 from public.production_jobs where status in ('planned','active') and ends_at>now()) then
    raise exception 'Review scheduled production before changing capacity' using errcode='23514';
  end if;
  return new;
end $$;
revoke all on function roomlet_private.guard_workshop_changes() from public,anon,authenticated;
create trigger owner_workshop_changes before update on public.workshop_settings for each row execute function roomlet_private.guard_workshop_changes();
create trigger owner_hours_changes before insert or update on public.working_hours for each row execute function roomlet_private.guard_workshop_changes();
drop policy block_dates on public.blocked_periods;
drop policy edit_block on public.blocked_periods;
drop policy remove_block on public.blocked_periods;
create policy owner_blocks on public.blocked_periods for all to authenticated using (roomlet_private.is_staff() and exists(select 1 from public.profiles where id=auth.uid() and role='owner')) with check(roomlet_private.is_staff() and exists(select 1 from public.profiles where id=auth.uid() and role='owner'));
create function roomlet_private.guard_block_conflict() returns trigger language plpgsql security definer set search_path='' as $$
declare zone text;
begin
  select timezone into zone from public.workshop_settings where id=1 for update;
  if exists(select 1 from public.blocked_periods where id<>new.id and start_date<=new.end_date and end_date>=new.start_date) then raise exception 'Period already blocked' using errcode='23P01'; end if;
  if exists(select 1 from public.production_jobs where status in ('planned','active') and starts_at < ((new.end_date+1)::timestamp at time zone zone) and ends_at > (new.start_date::timestamp at time zone zone)) then raise exception 'Production overlaps this period' using errcode='23514'; end if;
  return new;
end $$;
revoke all on function roomlet_private.guard_block_conflict() from public,anon,authenticated;
create trigger block_production_conflict before insert or update on public.blocked_periods for each row execute function roomlet_private.guard_block_conflict();
commit;
