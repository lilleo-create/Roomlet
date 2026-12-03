begin;

-- Keep proposal versions in the existing proposal table. Each proposal belongs to one context.
alter table public.custom_proposals alter column request_id drop not null, alter column planned_minutes drop not null,
 add column order_id uuid references public.orders,
 add column deposit_percent smallint check(deposit_percent between 0 and 100),
 add column change_note text check(length(change_note) between 1 and 2000),
 add constraint proposal_context check(num_nonnulls(request_id,order_id)=1),
 add unique(order_id,version);
alter table public.custom_proposals drop constraint custom_proposals_currency_check,add check ((order_id is not null and currency ~ '^[A-Z]{3}$') or currency='RUB');
alter table public.orders add column workflow_kind text check(workflow_kind in ('ready','made','custom')),
 add column proposal_state text check(proposal_state in ('discussion','offered','changes','accepted')),
 add column proposal_version integer not null default 0,
 add column sandbox_plan_version integer check(sandbox_plan_version is null or (payment_sandbox and is_test and sandbox_plan_version>0)),
 add column wishes text not null default '' check(length(wishes)<=3000);
drop policy proposal_read on public.custom_proposals;
create policy proposal_read on public.custom_proposals for select to authenticated using(
 (order_id is not null and roomlet_private.read_order(order_id)) or
 (request_id is not null and exists(select 1 from public.custom_requests r where r.id=request_id)));

create or replace function public.roomlet_checkout_settings() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('released',commerce_released,'enabled',commerce_released and coalesce((business_settings#>>'{orders,enabled}')::boolean,false),
  'test_allowed',false,'made_enabled',coalesce((business_settings#>>'{orders,made}')::boolean,false),'ready_enabled',coalesce((business_settings#>>'{orders,ready}')::boolean,false),
  'courier',coalesce((business_settings#>>'{delivery,courier}')::boolean,true),'pickup',coalesce((business_settings#>>'{delivery,pickup}')::boolean,true),
  'zone',coalesce(business_settings#>>'{delivery,zone}','Москва и Московская область'),'timezone',timezone) from public.workshop_settings where id=1
$$;

-- A cart created on a previous release can still submit a made-to-order request.
-- All newly created manufacturing orders follow the same buyer acceptance gate.
alter function public.roomlet_checkout(uuid,jsonb) rename to roomlet_checkout_before_proposals;
revoke all on function public.roomlet_checkout_before_proposals(uuid,jsonb) from public,anon,authenticated;
-- The earlier staff checkout remains closed. The owner may take a catalogue price snapshot
-- explicitly for an isolated manufacturing payment scenario, with no unit or capacity hold.
do $$ declare body text;begin
 body:=pg_get_functiondef('public.roomlet_checkout_before_proposals(uuid,jsonb)'::regprocedure);
 if position('Test checkout is closed' in body)=0 then raise exception 'Unexpected legacy checkout';end if;
 body:=replace(body,'if testing then raise exception','if testing and p_data->''payment_sandbox'' is distinct from ''true''::jsonb then raise exception');
 body:=replace(body,'a.is_demo=testing','(testing or not a.is_demo)');
 body:=replace(body,'created_by,is_test)','created_by,is_test,payment_sandbox)');
 body:=replace(body,'auth.uid(),testing);','auth.uid(),testing,testing);');
 execute body;
end $$;
create function public.roomlet_checkout(p_key uuid,p_data jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare target uuid;repeat_request boolean; sandbox boolean:=coalesce((p_data->>'payment_sandbox')::boolean,false);
begin
 perform pg_advisory_xact_lock(6141042);
 if sandbox then
  perform roomlet_private.require_owner();
  if p_data->'test_order' is distinct from 'true'::jsonb then raise exception 'Sample product required';end if;
 end if;
 if length(coalesce(p_data->>'wishes',''))>3000 then raise exception 'Wishes too long';end if;
 select exists(select 1 from roomlet_private.commerce_receipts where actor_id=auth.uid() and request_id=p_key) into repeat_request;
 target:=public.roomlet_checkout_before_proposals(p_key,p_data);
 if repeat_request then return target;end if;
 if exists(select 1 from public.order_items where order_id=target and kind<>'ready') then
  if exists(select 1 from public.order_items where order_id=target and kind='ready') then raise exception 'Separate manufacturing request';end if;
  update public.orders set workflow_kind='made',proposal_state='discussion',wishes=btrim(coalesce(p_data->>'wishes','')),payment_sandbox=sandbox where id=target;
 else
  if sandbox then raise exception 'Manufacturing sample required';end if;
  update public.orders set workflow_kind='ready' where id=target;
 end if;
 return target;
end $$;

-- Pending provider operations cannot be invalidated locally. All mutation paths share the payment lock.
create function roomlet_private.assert_terms_mutable(p_order uuid) returns void language plpgsql set search_path='' as $$
begin
 if exists(select 1 from public.payment_requests where order_id=p_order and state in ('creating','uncertain','pending')) then
  raise exception 'Payment in progress' using errcode='23514';
 end if;
end $$;

create function roomlet_private.apply_accepted_proposal(p_order uuid, q public.custom_proposals) returns void
language plpgsql set search_path='' as $$
declare o public.orders;deposit bigint; snap jsonb; expiry timestamptz;
begin
 select * into strict o from public.orders where id=p_order for update;
 deposit:=ceil(q.price_minor::numeric*coalesce(q.deposit_percent,50)/100);
 if o.paid_minor<deposit then expiry:=clock_timestamp()+interval '24 hours';end if;
 snap:=o.terms||jsonb_build_object('proposal_version',q.version,'ready_date',q.ready_date,
  'deposit_percent',coalesce(q.deposit_percent,50),'total_minor',q.price_minor,'deposit_minor',deposit,'currency',q.currency,'agreement',q.note,'sketches',q.sketch_urls);
 -- An accepted zero deposit confirms any still-valid held hours before the status sync runs.
 update public.production_allocations a set state='confirmed',expires_at=null from public.production_jobs j,public.order_items i
 where a.job_id=j.id and j.order_item_id=i.id and i.order_id=o.id and a.state='held' and a.expires_at>now() and o.paid_minor>=deposit;
 update public.orders set terms=snap,terms_version=terms_version+1,proposal_state='accepted',proposal_version=q.version,
  total_minor=q.price_minor,deposit_minor=deposit,ready_date=q.ready_date,payment_due_at=expiry,needs_review=false,
  payment_status=case when paid_minor>=q.price_minor then 'paid' when paid_minor>0 then 'partial' when payment_status='refunded' then 'refunded' else 'unpaid' end,
  status=case when status='requested' then 'confirmed' else status end, production_status=case when status in ('requested','confirmed') then 'pending' else production_status end where id=o.id;
 insert into public.order_terms values(o.id,o.terms_version+1,snap,auth.uid(),clock_timestamp());
end $$;

create function roomlet_private.supersede_proposal_notice(p_context uuid, p_version integer) returns void language sql set search_path='' as $$
 update roomlet_private.chat_notices set state='superseded' where event_key='terms-offer:'||p_context||':'||p_version and state='queued'
$$;

create function public.roomlet_order_proposal(p_order uuid,p_action text,p_version integer,p_data jsonb,p_key uuid) returns void
language plpgsql security definer set search_path='' as $$
declare o public.orders;q public.custom_proposals; receipt roomlet_private.commerce_receipts; payload jsonb; today date; amount bigint; pct int; event_kind text;
begin
 perform pg_advisory_xact_lock(6141042);
 if not roomlet_private.active_login_session() or not roomlet_private.read_order(p_order) then raise exception 'Order access required' using errcode='42501';end if;
 select * into strict o from public.orders where id=p_order for update;
 if o.payment_sandbox then perform roomlet_private.payment_owner(p_order);end if;
 if p_action='offer' then
  if not roomlet_private.manage_order(p_order) then raise exception 'Order access required' using errcode='42501';end if;
 elsif o.customer_id is distinct from auth.uid() then raise exception 'Buyer access required' using errcode='42501';end if;
 if p_key is null or p_action is null or p_action not in ('offer','accept','changes') or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid proposal';end if;
 payload:=jsonb_build_object('version',p_version,'data',p_data);
 select * into receipt from roomlet_private.commerce_receipts where actor_id=auth.uid() and request_id=p_key;
 if found then
  if receipt.order_id<>p_order or receipt.operation<>'terms-'||p_action or receipt.payload<>payload then raise exception 'Idempotency conflict';end if;
  return;
 end if;
 if o.workflow_kind is null and not o.payment_sandbox and p_action='offer' and o.customer_id is not null and
   exists(select 1 from public.order_items where order_id=o.id and kind<>'ready') and not exists(select 1 from public.order_items where order_id=o.id and kind='ready') then
  update public.orders set workflow_kind=case when exists(select 1 from public.order_items where order_id=o.id and kind='custom') then 'custom' else 'made' end
   where id=o.id returning * into o;
 end if;
 if o.status in ('cancelled','delivered') or o.customer_id is null or o.workflow_kind is null or o.workflow_kind='ready' then raise exception 'Invalid transition';end if;
 if p_version is distinct from o.proposal_version then raise exception 'Proposal changed' using errcode='40001';end if;
 perform roomlet_private.assert_terms_mutable(o.id);
 perform roomlet_private.supersede_proposal_notice(o.id,p_version);
 today:=(now() at time zone (o.terms->>'timezone'))::date;
 if p_action='offer' then
  perform roomlet_private.check_reference_urls(coalesce(p_data->'sketches','[]'::jsonb));
  amount:=(p_data->>'price_minor')::bigint;pct:=coalesce((p_data->>'deposit_percent')::int,50);
  if amount is null or amount not between 1 and 9000000000000 or pct not between 0 and 100 or
    length(btrim(coalesce(p_data->>'note',''))) not between 1 and 3000 or nullif(p_data->>'ready_date','') is null or (p_data->>'ready_date')::date<today then raise exception 'Invalid proposal';end if;
  insert into public.custom_proposals(order_id,version,price_minor,currency,ready_date,note,sketch_urls,deposit_percent,created_by)
  values(o.id,p_version+1,amount,o.currency,(p_data->>'ready_date')::date,btrim(p_data->>'note'),coalesce(p_data->'sketches','[]'::jsonb),pct,auth.uid()) returning * into q;
  update public.orders set proposal_state='offered',proposal_version=q.version where id=o.id;
  insert into roomlet_private.chat_notices(event_key,order_id,recipient_id,body) values('terms-offer:'||o.id||':'||q.version,o.id,o.customer_id,'Мастер предложил условия заказа '||o.public_number||'. Проверьте стоимость, срок и предоплату.');
  event_kind:='terms_offered';
 else
  if o.proposal_state is distinct from 'offered' then raise exception 'Proposal changed';end if;
  select * into strict q from public.custom_proposals where order_id=o.id and version=p_version for update;
  if p_action='accept' then
   if q.ready_date<today then raise exception 'Proposal expired';end if;
   update public.custom_proposals set accepted_at=clock_timestamp() where id=q.id;
   perform roomlet_private.apply_accepted_proposal(o.id,q);event_kind:='terms_accepted';
  else
   if length(btrim(coalesce(p_data->>'note',''))) not between 1 and 2000 then raise exception 'Invalid proposal';end if;
   update public.custom_proposals set change_note=btrim(p_data->>'note') where id=q.id;
   update public.orders set proposal_state='changes' where id=o.id;event_kind:='terms_changes';
  end if;
 end if;
 insert into public.order_events(order_id,actor_id,kind,payload) values(o.id,auth.uid(),event_kind,jsonb_build_object('version',q.version));
 insert into roomlet_private.commerce_receipts values(auth.uid(),p_key,'terms-'||p_action,payload,o.id);
end $$;

-- A revised deposit may already be partly funded. The deadline covers the missing deposit only.
create function roomlet_private.deposit_overdue(o public.orders) returns boolean language sql volatile set search_path='' as $$
 select coalesce(o.payment_due_at<=clock_timestamp(),false) and
 case when o.workflow_kind in ('made','custom') then o.proposal_state='accepted' and o.paid_minor<o.deposit_minor
 else o.paid_minor=0 end
$$;

-- Simulated progress exists only on an owner's own versioned payment sandbox order. It updates
-- that test order and its history, without invoking inventory, planning, booking or manual-ledger RPCs.
create function public.roomlet_sandbox_manufacture(p_order uuid,p_action text,p_version integer,p_key uuid) returns void
language plpgsql security definer set search_path='' as $$
declare o public.orders;prior roomlet_private.commerce_receipts;payload jsonb:=jsonb_build_object('version',p_version);
begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.payment_owner(p_order);
 select * into strict o from public.orders where id=p_order for update;
 if o.workflow_kind is null or o.workflow_kind not in ('made','custom') or p_key is null or p_version is null or p_action is null or p_action not in ('plan','start','ready','complete') then raise exception 'Invalid test transition';end if;
 select * into prior from roomlet_private.commerce_receipts where actor_id=auth.uid() and request_id=p_key;
 if found then
  if prior.order_id<>o.id or prior.operation<>'sandbox-'||p_action or prior.payload<>payload then raise exception 'Idempotency conflict';end if;return;
 end if;
 if o.proposal_version<>p_version or o.proposal_state is distinct from 'accepted' or o.needs_review or roomlet_private.deposit_overdue(o) then raise exception 'Buyer acceptance required';end if;
 perform roomlet_private.assert_terms_mutable(o.id);
 if o.paid_minor<o.deposit_minor then raise exception 'Prepayment required';end if;
 if p_action='plan' and o.status in ('confirmed','in_progress') and o.sandbox_plan_version is distinct from p_version then
  update public.orders set sandbox_plan_version=p_version where id=o.id;
 elsif p_action='start' and o.status='confirmed' then
  if o.sandbox_plan_version is distinct from p_version then raise exception 'Test plan required';end if;
  update public.orders set status='in_progress',production_status='active' where id=o.id;
 elsif p_action='ready' and o.status='in_progress' then
  if o.sandbox_plan_version is distinct from p_version then raise exception 'Test plan required';end if;
  update public.orders set status='ready',production_status='ready' where id=o.id;
 elsif p_action='complete' and o.status='ready' then
  if o.paid_minor<o.total_minor then raise exception 'Full payment required';end if;
  update public.orders set status='delivered',delivery_status='received' where id=o.id;
 else raise exception 'Invalid test transition';end if;
 insert into public.order_events(order_id,actor_id,kind) values(o.id,auth.uid(),'sandbox_'||p_action);
 insert into roomlet_private.commerce_receipts values(auth.uid(),p_key,'sandbox-'||p_action,payload,o.id);
end $$;

-- Preserve earlier orders, planning concurrency, role checks and calendar history.
create or replace function public.roomlet_order_action(p_order uuid,p_action text,p_data jsonb,p_key uuid) returns void
language plpgsql security definer set search_path='' as $$
declare o public.orders;begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.require_permission('orders');
 if not roomlet_private.manage_order(p_order) then raise exception 'Order access required' using errcode='42501';end if;
 select * into strict o from public.orders where id=p_order for update;
 if o.payment_sandbox then raise exception 'Sandbox uses acceptance actions only';end if;
 if exists(select 1 from roomlet_private.commerce_receipts where actor_id=auth.uid() and request_id=p_key) then
  perform public.roomlet_order_action_base(p_order,p_action,p_data,p_key);return;
 end if;
 if o.workflow_kind in ('made','custom') then
  if p_action='confirm' or (p_action in ('start','ready','complete') or (p_action='payment' and p_data->>'kind'='receipt')) and o.proposal_state is distinct from 'accepted' then raise exception 'Buyer acceptance required';end if;
 end if;
 if p_action='ready' and o.status<>'in_progress' and exists(select 1 from public.order_items i where i.order_id=o.id and i.kind<>'ready') then raise exception 'Start manufacture first';end if;
 if p_action='complete' and p_data ? 'delivery' then
  perform roomlet_private.check_contact(o.contact,p_data->'delivery',exists(select 1 from auth.identities where user_id=o.customer_id and provider='custom:roomlet-telegram'));
  update public.orders set delivery=p_data->'delivery',handover_date=(now() at time zone (o.terms->>'timezone'))::date where id=o.id;
 end if;
 if p_action in ('confirm','cancel') then perform roomlet_private.assert_terms_mutable(p_order);end if;
 perform public.roomlet_order_action_base(p_order,p_action,p_data,p_key);
 if o.workflow_kind in ('made','custom') and p_action='payment' and p_data->>'kind'='receipt' and p_data->>'purpose'='product' and roomlet_private.deposit_overdue(o) then
  update public.orders set needs_review=true,proposal_state='changes' where id=o.id;
 end if;
end $$;

-- The confirmation stage may precede the calendar plan; manufacture itself still needs every item's plan.
create or replace function roomlet_private.require_order_production_plan() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status in ('confirmed','in_progress') and old.status is distinct from new.status
  and not(new.status='confirmed' and coalesce(new.workflow_kind in ('made','custom'),false) and coalesce(new.proposal_state='accepted',false))
  and not(new.payment_sandbox and new.is_test and new.status='in_progress' and coalesce(new.workflow_kind in ('made','custom') and new.proposal_state='accepted' and new.sandbox_plan_version=new.proposal_version,false))
  and exists(select 1 from public.order_items i where i.order_id=new.id and i.kind<>'ready' and not exists(
   select 1 from public.production_jobs j where j.order_item_id=i.id and j.status in ('planned','active') and j.planned_minutes>0 and
    (select coalesce(sum(a.minutes),0) from public.production_allocations a where a.job_id=j.id and
     (a.state in ('confirmed','done') or a.state='held' and a.expires_at>now()))>=j.planned_minutes)) then
  raise exception 'Production plan required before confirmation' using errcode='23514';
 end if;
 return new;
end $$;

-- Existing planning RPC has the authoritative capacity and allocation checks. Confirm a zero-deposit
-- plan at insertion time so it never creates an expiring hold for a payment that is not owed.
create function roomlet_private.proposal_plan_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.order_items i join public.orders o on o.id=i.order_id where i.id=new.order_item_id
   and o.workflow_kind in ('made','custom') and not o.payment_sandbox and (o.proposal_state is distinct from 'accepted' or o.needs_review or o.paid_minor<o.deposit_minor)) then
  raise exception 'Prepayment and confirmed conditions required' using errcode='23514';
 end if;
 return new;
end $$;
create trigger proposal_plan_guard before insert or update of planned_minutes,assigned_to on public.production_jobs for each row execute function roomlet_private.proposal_plan_guard();

create function roomlet_private.zero_deposit_allocation() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.state='held' and exists(select 1 from public.production_jobs j join public.order_items i on i.id=j.order_item_id
  join public.orders o on o.id=i.order_id where j.id=new.job_id and o.proposal_state='accepted' and o.deposit_minor=0 and not o.needs_review) then
  new.state:='confirmed';new.expires_at:=null;
 end if;
 return new;
end $$;
create trigger accepted_allocation before insert on public.production_allocations for each row execute function roomlet_private.zero_deposit_allocation();

-- Project intake uses exactly the same proposal percentages and confirmation rules.
-- Existing saved proposals without a percent retain the historical workshop snapshot on conversion.
alter function public.roomlet_custom_action(uuid,text,integer,jsonb,uuid) rename to roomlet_custom_action_before_order_terms;
revoke all on function public.roomlet_custom_action_before_order_terms(uuid,text,integer,jsonb,uuid) from public,anon,authenticated;
create function public.roomlet_custom_action(p_request uuid,p_action text,p_version integer,p_data jsonb,p_key uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare r public.custom_requests;q public.custom_proposals; prior roomlet_private.calendar_receipts; target uuid;pct int; payload jsonb;
begin
 perform pg_advisory_xact_lock(6141042);
 if not roomlet_private.active_login_session() then raise exception 'Active session required' using errcode='42501';end if;
 select * into strict r from public.custom_requests where id=p_request for update;
 if r.payment_sandbox then perform roomlet_private.require_owner();
  if r.customer_id is distinct from auth.uid() then raise exception 'Test project access required' using errcode='42501';end if;
 end if;
 if p_action in ('offer','convert') then perform roomlet_private.require_permission('customers');
 elsif r.customer_id is distinct from auth.uid() then raise exception 'Request access required' using errcode='42501';end if;
 select * into prior from roomlet_private.calendar_receipts where actor_id=auth.uid() and request_id=p_key;
 if p_action='changes' then
  payload:=jsonb_build_object('id',p_request,'action',p_action,'version',p_version,'data',p_data);
  if prior.request_id is not null then
   if prior.operation<>'custom-action' or prior.payload<>payload then raise exception 'Idempotency conflict';end if;return prior.result_id;
  end if;
  select * into q from public.custom_proposals where request_id=r.id order by version desc limit 1 for update;
  if q.id is null or q.version is distinct from p_version or q.change_note is not null or r.status<>'review' or r.order_id is not null then raise exception 'Proposal changed';end if;
  if length(btrim(coalesce(p_data->>'note',''))) not between 1 and 2000 then raise exception 'Invalid proposal';end if;
  perform roomlet_private.supersede_proposal_notice(r.id,p_version);
  update public.custom_proposals set change_note=btrim(p_data->>'note') where id=q.id;
  insert into roomlet_private.calendar_receipts values(auth.uid(),p_key,'custom-action',payload,r.id,now());return r.id;
 end if;
 if p_action in ('accept','convert') and r.order_id is null and prior.request_id is null and exists(select 1 from public.custom_proposals where request_id=r.id and version=p_version and deposit_percent is null) then raise exception 'Proposal changed';end if;
 if p_action='accept' and prior.request_id is null and exists(select 1 from public.custom_proposals where request_id=r.id and version=p_version and change_note is not null) then raise exception 'Proposal changed';end if;
 target:=public.roomlet_custom_action_before_order_terms(p_request,p_action,p_version,p_data,p_key);
 if prior.request_id is not null then return target;end if;
 perform roomlet_private.supersede_proposal_notice(r.id,p_version);
 if p_action='offer' then
  pct:=coalesce((p_data->>'deposit_percent')::int,50);
  update public.custom_proposals set deposit_percent=pct where request_id=r.id and version=p_version+1;
  insert into roomlet_private.chat_notices(event_key,project_id,recipient_id,body) values('terms-offer:'||r.id||':'||(p_version+1),r.id,r.customer_id,'Мастер предложил условия проекта '||r.public_number||'. Проверьте стоимость, срок и предоплату.');
 elsif p_action='convert' and r.order_id is null then
  select * into strict q from public.custom_proposals where request_id=r.id and version=r.accepted_version;
  if q.deposit_percent is null then q.deposit_percent:=coalesce((select (terms->>'custom_percent')::int from public.orders where id=target),50);end if;
  insert into public.custom_proposals(order_id,version,price_minor,currency,ready_date,planned_minutes,note,sketch_urls,deposit_percent,created_by,accepted_at)
  values(target,q.version,q.price_minor,q.currency,q.ready_date,q.planned_minutes,q.note,q.sketch_urls,q.deposit_percent,q.created_by,q.accepted_at);
  update public.orders set workflow_kind='custom' where id=target;
  perform roomlet_private.apply_accepted_proposal(target,q);
 end if;
 return target;
end $$;

-- A deliberate project offer may notify its own sandbox buyer. Keep operational team events filtered.
create or replace function roomlet_private.filter_sandbox_project_notices() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.payment_request_id is null and exists(select 1 from public.custom_requests r where r.id=new.project_id and r.payment_sandbox
   and not (new.event_key like 'terms-offer:%' and new.recipient_id is not distinct from r.customer_id)) then return null;end if;
 return new;
end $$;

-- Resolve the current money due in exactly one place for quote and direct reserve.
create function roomlet_private.proposal_payment(o public.orders,p_purpose text) returns boolean language sql stable set search_path='' as $$
 select o.proposal_state='accepted' and not o.needs_review and o.status in ('confirmed','in_progress','ready') and
  (p_purpose='delivery' or (o.paid_minor<o.deposit_minor or o.status='ready') and not exists(
    select 1 from public.order_payments p join public.order_terms t on t.order_id=p.order_id and t.version=o.terms_version
    where p.order_id=o.id and p.purpose='product' and p.kind='refund' and p.created_at>=t.created_at))
$$;

-- Reuse the provider engine and snapshot checks. NULL due dates mean no expiring deposit.
do $$ declare body text;begin
 body:=pg_get_functiondef('public.roomlet_payment_quote(uuid)'::regprocedure);
 if position('not(o.paid_minor=0 and o.payment_due_at<=clock_timestamp())' in body)=0 then raise exception 'Unexpected payment quote';end if;
 body:=replace(body,'not(o.paid_minor=0 and o.payment_due_at<=clock_timestamp())','not roomlet_private.deposit_overdue(o)');
 body:=replace(body,'foreach choice_purpose in array', 'if o.workflow_kind in (''made'',''custom'') and roomlet_private.deposit_overdue(o) then return jsonb_build_object(''terms_version'',o.terms_version,''options'',''[]''::jsonb);end if;
 foreach choice_purpose in array');

 body:=replace(body,'elsif o.status in','elsif (o.workflow_kind is null or o.workflow_kind=''ready'' or roomlet_private.proposal_payment(o,choice_purpose)) and o.status in');
 body:=replace(body,'stage:=''balance''','stage:=case when o.deposit_minor=0 and o.paid_minor=0 then ''full'' else ''balance'' end');
 execute body;
 body:=pg_get_functiondef('public.roomlet_payment_reserve(uuid,text,text,uuid,bigint,uuid)'::regprocedure);
 if position('Server amount required' in body)=0 then raise exception 'Unexpected payment reservation';end if;
 -- A retry with an earlier actor key must not hand back a link after the current deposit deadline.
 body:=replace(body,'perform roomlet_private.payment_owner(p_order);','perform roomlet_private.payment_owner(p_order);
 if p_kind=''receipt'' and exists(select 1 from public.orders due where due.id=p_order and due.workflow_kind in (''made'',''custom'') and roomlet_private.deposit_overdue(due)) then raise exception ''Agreed conditions required'';end if;');
 body:=replace(body,'if p_parent is not null or p_amount is not null then', 'if o.workflow_kind in (''made'',''custom'') and not roomlet_private.proposal_payment(o,p_purpose) then raise exception ''Agreed conditions required'';end if;
  if p_parent is not null or p_amount is not null then');
 body:=replace(body,'stage:=''balance''','stage:=case when o.deposit_minor=0 and o.paid_minor=0 then ''full'' else ''balance'' end');
 execute body;
 body:=pg_get_functiondef('public.roomlet_payment_apply(uuid,text,text,text)'::regprocedure);
 body:=replace(body,'o.terms_version<>r.terms_version','(o.terms_version<>r.terms_version or coalesce(o.proposal_state in (''offered'',''changes''),false))');
 body:=replace(body,'needs_review=needs_review or late','needs_review=needs_review or coalesce(late,false),proposal_state=case when late and workflow_kind in (''made'',''custom'') then ''changes'' else proposal_state end');
 body:=replace(body,'(o.paid_minor=0 and o.payment_due_at<=clock_timestamp())','roomlet_private.deposit_overdue(o)');
 execute body;
 body:=pg_get_functiondef('public.roomlet_order_action_base(uuid,text,jsonb,uuid)'::regprocedure);
 body:=replace(body,'or o.production_status=''none'' then','or not exists(select 1 from public.order_items i where i.order_id=o.id and i.kind<>''ready'') then');
 body:=replace(body,'payment_due_at<=clock_timestamp()','coalesce(payment_due_at<=clock_timestamp(),false)');
 execute body;
 body:=pg_get_functiondef('roomlet_private.expire_order_reservations()'::regprocedure);
 if position('where status=''confirmed'' and payment_due_at<=clock_timestamp() and paid_minor=0 and not needs_review' in body)=0 then raise exception 'Unexpected order expiry';end if;
 body:=replace(body,'where status=''confirmed'' and payment_due_at<=clock_timestamp() and paid_minor=0 and not needs_review',
 'where (status=''confirmed'' or (workflow_kind in (''made'',''custom'') and status in (''in_progress'',''ready''))) and payment_due_at<=clock_timestamp() and not needs_review and roomlet_private.deposit_overdue(orders)');
 execute body;
 body:=pg_get_functiondef('public.roomlet_payment_review(uuid)'::regprocedure);
 body:=replace(body,'if not o.needs_review', 'perform roomlet_private.assert_terms_mutable(o.id);
 if o.workflow_kind in (''made'',''custom'') then raise exception ''Buyer acceptance required'';end if;
 if not o.needs_review');
 execute body;
end $$;

revoke all on function roomlet_private.deposit_overdue(public.orders),public.roomlet_sandbox_manufacture(uuid,text,integer,uuid),roomlet_private.supersede_proposal_notice(uuid,integer),roomlet_private.assert_terms_mutable(uuid),roomlet_private.apply_accepted_proposal(uuid,public.custom_proposals),
 roomlet_private.proposal_plan_guard(),roomlet_private.zero_deposit_allocation(),roomlet_private.proposal_payment(public.orders,text),
 public.roomlet_checkout(uuid,jsonb),public.roomlet_order_proposal(uuid,text,integer,jsonb,uuid),public.roomlet_custom_action(uuid,text,integer,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.roomlet_sandbox_manufacture(uuid,text,integer,uuid),public.roomlet_checkout(uuid,jsonb),public.roomlet_order_proposal(uuid,text,integer,jsonb,uuid),public.roomlet_custom_action(uuid,text,integer,jsonb,uuid) to authenticated;
-- Small permission-scoped facts for the list and the detail view. No plan rows or payment identifiers leave the RPC.
create function public.roomlet_order_steps(p_orders uuid[]) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(o.id,jsonb_build_object(
 'has_plan',not exists(select 1 from public.order_items i where i.order_id=o.id and i.kind<>'ready' and not exists(
  select 1 from public.production_jobs j where j.order_item_id=i.id and j.status in ('planned','active') and
  (select coalesce(sum(a.minutes),0) from public.production_allocations a where a.job_id=j.id and (a.state in ('confirmed','done') or a.state='held' and a.expires_at>now()))>=j.planned_minutes)),
 'active_request',exists(select 1 from public.payment_requests r where r.order_id=o.id and r.kind='receipt' and r.purpose='product' and r.state in ('creating','pending','uncertain')),
 'has_refund',exists(select 1 from public.order_payments p where p.order_id=o.id and p.purpose='product' and p.kind='refund' and
   (o.proposal_state is distinct from 'accepted' or p.created_at>=(select created_at from public.order_terms where order_id=o.id and version=o.terms_version)))
 )),'{}'::jsonb) from public.orders o where cardinality(p_orders)<=200 and o.id=any(p_orders) and roomlet_private.read_order(o.id)
$$;
revoke all on function public.roomlet_order_steps(uuid[]) from public,anon,authenticated;
grant execute on function public.roomlet_order_steps(uuid[]) to authenticated;
notify pgrst,'reload schema';
commit;

