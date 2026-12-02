begin;
alter table public.custom_requests add column reference_urls jsonb not null default '[]', add column contact jsonb not null default '{}', add column accepted_version integer;
create table public.custom_proposals (
 id uuid primary key default gen_random_uuid(), request_id uuid not null references public.custom_requests on delete restrict,
 version integer not null check(version>0), price_minor bigint not null check(price_minor between 1 and 9000000000000),
 currency text not null check(currency='RUB'), ready_date date not null, planned_minutes integer not null check(planned_minutes between 1 and 100000),
 note text not null check(length(note) between 1 and 3000), sketch_urls jsonb not null default '[]',
 created_by uuid not null references public.profiles, created_at timestamptz not null default now(), accepted_at timestamptz,
 unique(request_id,version)
);
alter table public.custom_requests add constraint custom_accepted_proposal foreign key(id,accepted_version) references public.custom_proposals(request_id,version);
alter table public.custom_proposals enable row level security;
revoke all on public.custom_proposals from public,anon,authenticated;
grant select on public.custom_proposals to authenticated;
create policy proposal_read on public.custom_proposals for select to authenticated using(
 roomlet_private.has_permission('customers') or exists(select 1 from public.custom_requests r where r.id=request_id and r.customer_id=auth.uid() and roomlet_private.active_login_session()));
create policy customer_request_read on public.custom_requests for select to authenticated using(customer_id=auth.uid() and roomlet_private.active_login_session());
create function roomlet_private.check_reference_urls(p_urls jsonb) returns void language plpgsql set search_path='' as $$begin
 if jsonb_typeof(p_urls) is distinct from 'array' or jsonb_array_length(p_urls)>6 then raise exception 'Invalid references' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(p_urls) u where jsonb_typeof(u)<>'string' or length(u#>>'{}')>1500 or (u#>>'{}')!~ '^https://[^[:space:]]+$') then raise exception 'Invalid references' using errcode='22023';end if;
end $$;
create function public.roomlet_custom_config() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('enabled',coalesce((business_settings->'orders'->>'custom')::boolean,false),'timezone',timezone) from public.workshop_settings where id=1
$$;
create function public.roomlet_submit_custom(p_key uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare prior roomlet_private.calendar_receipts;target uuid;zone text;budget bigint;desired date;
begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.calendar_identity();
 if not roomlet_private.active_login_session() then raise exception 'Active session required' using errcode='42501';end if;
 if p_key is null or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid request' using errcode='22023';end if;
 select * into prior from roomlet_private.calendar_receipts where actor_id=auth.uid() and request_id=p_key;
 if found then if prior.operation<>'custom-submit' or prior.payload<>p_data then raise exception 'Idempotency conflict' using errcode='22023';end if;return prior.result_id;end if;
 if not coalesce((public.roomlet_custom_config()->>'enabled')::boolean,false) then raise exception 'Requests closed' using errcode='42501';end if;
 if (select count(*) from public.custom_requests where customer_id=auth.uid() and created_at>now()-interval '1 hour')>=5 then raise exception 'Too many requests' using errcode='54000';end if;
 if length(btrim(coalesce(p_data->>'brief',''))) not between 1 and 3000 then raise exception 'Invalid brief' using errcode='22023';end if;
 perform roomlet_private.check_reference_urls(coalesce(p_data->'references','[]'));
 perform roomlet_private.check_contact(p_data->'contact','{"method":"pickup","address":"","comment":""}');
 budget:=nullif(p_data->>'budget_minor','')::bigint;desired:=nullif(p_data->>'desired_date','')::date;
 select timezone into zone from public.workshop_settings where id=1;
 if budget<0 or budget>9000000000000 or desired<(now() at time zone zone)::date then raise exception 'Invalid request values' using errcode='22023';end if;
 insert into public.custom_requests(customer_id,brief,budget_minor,currency,desired_date,reference_urls,contact)
 values(auth.uid(),btrim(p_data->>'brief'),budget,case when budget is not null then 'RUB' end,desired,coalesce(p_data->'references','[]'),p_data->'contact') returning id into target;
 insert into roomlet_private.calendar_receipts values(auth.uid(),p_key,'custom-submit',p_data,target,now());return target;
end $$;
create function public.roomlet_custom_action(p_request uuid,p_action text,p_version integer,p_data jsonb,p_key uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare r public.custom_requests;q public.custom_proposals;latest integer;prior roomlet_private.calendar_receipts;payload jsonb;target uuid;zone text;
begin
 perform pg_advisory_xact_lock(6141042);
 if p_key is null or p_action not in ('offer','accept','convert','cancel') or p_action is null or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid action' using errcode='22023';end if;
 if not roomlet_private.active_login_session() then raise exception 'Active session required' using errcode='42501';end if;
 select * into strict r from public.custom_requests where id=p_request for update;
 if p_action in ('offer','convert') then perform roomlet_private.require_permission('customers');
 elsif r.customer_id is distinct from auth.uid() then raise exception 'Request access required' using errcode='42501';end if;
 payload:=jsonb_build_object('id',p_request,'action',p_action,'version',p_version,'data',p_data);
 select * into prior from roomlet_private.calendar_receipts where actor_id=auth.uid() and request_id=p_key;
 if found then if prior.operation<>'custom-action' or prior.payload<>payload then raise exception 'Idempotency conflict' using errcode='22023';end if;return prior.result_id;end if;
 if r.order_id is not null then if p_action='convert' then perform roomlet_private.require_permission('orders');return r.order_id;else raise exception 'Order already linked' using errcode='23514';end if;end if;
 if r.status in ('cancelled','declined') then raise exception 'Request closed' using errcode='23514';end if;
 select coalesce(max(version),0) into latest from public.custom_proposals where request_id=r.id;
 if p_version is null or p_version<>latest then raise exception 'Proposal changed' using errcode='40001';end if;
 select timezone into zone from public.workshop_settings where id=1;
 target:=r.id;
 if p_action='offer' then
  perform roomlet_private.check_reference_urls(coalesce(p_data->'sketches','[]'));
  if nullif(p_data->>'ready_date','')::date<(now() at time zone zone)::date then raise exception 'Invalid date' using errcode='22023';end if;
  insert into public.custom_proposals(request_id,version,price_minor,currency,ready_date,planned_minutes,note,sketch_urls,created_by)
  values(r.id,latest+1,(p_data->>'price_minor')::bigint,'RUB',(p_data->>'ready_date')::date,(p_data->>'planned_minutes')::int,btrim(p_data->>'note'),coalesce(p_data->'sketches','[]'),auth.uid());
  update public.custom_requests set status='review',accepted_version=null where id=r.id;
 elsif p_action='accept' then
  select * into strict q from public.custom_proposals where request_id=r.id and version=latest;
  if q.ready_date<(now() at time zone zone)::date then raise exception 'Proposal expired' using errcode='23514';end if;
  update public.custom_proposals set accepted_at=coalesce(accepted_at,now()) where id=q.id;
  update public.custom_requests set status='accepted',accepted_version=latest where id=r.id;
 elsif p_action='cancel' then
  update public.custom_requests set status='cancelled' where id=r.id;
 elsif p_action='convert' then
  perform roomlet_private.require_permission('orders');
  if r.status<>'accepted' or r.accepted_version is distinct from latest then raise exception 'Accept latest proposal first' using errcode='23514';end if;
  select * into strict q from public.custom_proposals where request_id=r.id and version=latest;
  if q.ready_date<(now() at time zone zone)::date then raise exception 'Proposal expired' using errcode='23514';end if;
  target:=public.roomlet_manual_order(r.id,jsonb_build_object('customer_id',r.customer_id,'currency',q.currency,'contact',r.contact,'delivery',p_data->'delivery','items',jsonb_build_array(jsonb_build_object('title',left(r.brief,200),'kind','custom','quantity',1,'unit_price_minor',q.price_minor))));
  update public.order_items set details_snapshot=details_snapshot||jsonb_build_object('custom_request_id',r.id,'proposal_version',latest,'planned_minutes',q.planned_minutes,'sketches',q.sketch_urls,'agreement',q.note) where order_id=target;
  update public.orders set desired_date=q.ready_date where id=target;
  update public.custom_requests set order_id=target where id=r.id;
 end if;
 insert into roomlet_private.calendar_receipts values(auth.uid(),p_key,'custom-action',payload,target,now());return target;
end $$;
revoke all on function roomlet_private.check_reference_urls(jsonb),public.roomlet_custom_config(),public.roomlet_submit_custom(uuid,jsonb),public.roomlet_custom_action(uuid,text,integer,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.roomlet_custom_config() to anon,authenticated;
grant execute on function public.roomlet_submit_custom(uuid,jsonb),public.roomlet_custom_action(uuid,text,integer,jsonb,uuid) to authenticated;
commit;
