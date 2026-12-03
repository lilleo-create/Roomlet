begin;
create table roomlet_private.payment_request_keys(actor_id uuid not null,request_key uuid not null,payment_request_id uuid not null references public.payment_requests,payload jsonb not null,primary key(actor_id,request_key));
alter table roomlet_private.payment_request_keys enable row level security;
revoke all on roomlet_private.payment_request_keys from public,anon,authenticated;
insert into roomlet_private.payment_request_keys select actor_id,request_key,id,jsonb_build_object('order',order_id,'kind',kind,'purpose',purpose,'parent',parent_id,'amount',case when kind='refund' then amount_minor else null end) from public.payment_requests;
drop policy payment_request_read on public.payment_requests;
create policy payment_request_read on public.payment_requests for select to authenticated using(roomlet_private.active_login_session() and exists(select 1 from public.profiles p join public.orders o on o.id=order_id where p.id=auth.uid() and p.role='owner' and o.customer_id=p.id and o.is_test and o.payment_sandbox));
alter table public.payment_requests add column attempts integer not null default 0,add column next_check_at timestamptz not null default now();

create or replace function public.roomlet_payment_reserve(p_order uuid,p_kind text,p_purpose text,p_parent uuid,p_amount bigint,p_key uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.orders;r public.payment_requests;parent public.payment_requests;amount bigint;available bigint;stage text;prior roomlet_private.payment_request_keys;payload jsonb;
begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.payment_owner(p_order);
 if p_key is null or p_kind is null or p_kind not in ('receipt','refund') or p_purpose is null or p_purpose not in ('product','delivery') then raise exception 'Invalid request';end if;
 payload:=jsonb_build_object('order',p_order,'kind',p_kind,'purpose',p_purpose,'parent',p_parent,'amount',p_amount);
 select * into prior from roomlet_private.payment_request_keys where actor_id=auth.uid() and request_key=p_key;
 if found then
  if prior.payload<>payload then raise exception 'Idempotency conflict';end if;
  select * into strict r from public.payment_requests where id=prior.payment_request_id;return to_jsonb(r);
 end if;
 select * into strict o from public.orders where id=p_order for update;
 if p_kind='receipt' then
  if p_parent is not null or p_amount is not null then raise exception 'Server amount required';end if;
  select * into r from public.payment_requests where order_id=p_order and kind='receipt' and purpose=p_purpose and state in ('creating','uncertain','pending');
  if found then insert into roomlet_private.payment_request_keys values(auth.uid(),p_key,r.id,payload);return to_jsonb(r);end if;
  if o.status not in ('confirmed','in_progress','ready') or o.needs_review or (o.paid_minor=0 and o.payment_due_at<=clock_timestamp()) or not exists(select 1 from public.order_terms where order_id=o.id and version=o.terms_version) then raise exception 'Agreed conditions required';end if;
  if p_purpose='delivery' then amount:=o.delivery_cost_minor-o.delivery_paid_minor;stage:='delivery';
  elsif o.paid_minor<o.deposit_minor then amount:=o.deposit_minor-o.paid_minor;stage:=case when o.deposit_minor=o.total_minor then 'full' else 'deposit' end;
  else amount:=o.total_minor-o.paid_minor;stage:='balance';end if;
  if amount is null or amount<=0 then raise exception 'Nothing to pay';end if;
 else
  if exists(select 1 from public.payment_requests where parent_id=p_parent and state in ('creating','uncertain','pending')) then raise exception 'Refund already processing';end if;
  select * into parent from public.payment_requests where id=p_parent and order_id=p_order and purpose=p_purpose and kind='receipt' and state='succeeded' for update;
  if not found then raise exception 'Successful payment required';end if;
  select parent.amount_minor-coalesce(sum(amount_minor),0) into available from public.payment_requests where parent_id=p_parent and state not in ('canceled','failed');
  if p_amount is null or p_amount<100 or p_amount>available or (available-p_amount>0 and available-p_amount<100) then raise exception 'Refund exceeds receipts or invalid remainder';end if;
  amount:=p_amount;stage:='refund';
 end if;
 insert into public.payment_requests(order_id,actor_id,request_key,kind,purpose,parent_id,amount_minor,currency,terms_version,stage)
 values(p_order,auth.uid(),p_key,p_kind,p_purpose,p_parent,amount,o.currency,o.terms_version,stage) returning * into r;
 insert into public.order_events(order_id,actor_id,kind,payload) values(p_order,auth.uid(),'payment_requested',jsonb_build_object('request_id',r.id,'kind',r.kind,'amount_minor',amount));
 insert into roomlet_private.payment_request_keys values(auth.uid(),p_key,r.id,payload);
 return to_jsonb(r);
end $$;

create or replace function public.roomlet_payment_claim(p_id uuid,p_body jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.payment_requests;begin
 select * into strict r from public.payment_requests where id=p_id for update;
 if r.provider_id is not null or r.state in ('failed','canceled','succeeded') or r.lease_until>clock_timestamp() then return null;end if;
 if r.submitted_at<clock_timestamp()-interval '23 hours' then return null;end if;
 if r.request_body is null and (p_body is null or jsonb_typeof(p_body)<>'object') then raise exception 'Missing body';end if;
 update public.payment_requests set request_body=coalesce(request_body,p_body||jsonb_build_object('description',left('Тест Roomlet · '||roomlet_private.context_title(r.order_id,null),128))),submitted_at=coalesce(submitted_at,clock_timestamp()),attempts=attempts+1,lease_until=clock_timestamp()+interval '30 seconds',updated_at=clock_timestamp() where id=p_id returning * into r;
 return to_jsonb(r);
end $$;
create or replace function public.roomlet_payment_failure(p_id uuid,p_uncertain boolean) returns void language plpgsql security definer set search_path='' as $$begin
 update public.payment_requests set state=case when p_uncertain or attempts>1 then 'uncertain' else 'failed' end,lease_until=null,updated_at=clock_timestamp() where id=p_id and provider_id is null and state in ('creating','uncertain');
end $$;
create function public.roomlet_payment_bind(p_id uuid,p_provider text) returns void language plpgsql security definer set search_path='' as $$begin
 if p_provider is null or length(p_provider) not between 1 and 100 then raise exception 'Invalid provider';end if;
 perform id from public.payment_requests where id=p_id for update;
 if exists(select 1 from public.payment_requests where id=p_id and provider_id is not null and provider_id<>p_provider) then raise exception 'Provider binding mismatch';end if;
 update public.payment_requests set provider_id=p_provider,updated_at=clock_timestamp() where id=p_id;
end $$;
create function public.roomlet_payment_due() returns setof uuid language plpgsql security definer set search_path='' as $$begin
 return query update public.payment_requests set next_check_at=clock_timestamp()+interval '1 minute' where id in (
 select id from public.payment_requests where state in ('creating','uncertain','pending') and next_check_at<=clock_timestamp() and (provider_id is not null or submitted_at is null or submitted_at>clock_timestamp()-interval '23 hours') order by next_check_at,id for update skip locked limit 10) returning id;
end $$;
create function public.roomlet_payment_review(p_order uuid) returns void language plpgsql security definer set search_path='' as $$
declare o public.orders;begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.payment_owner(p_order);
 select * into strict o from public.orders where id=p_order for update;
 if not o.needs_review or o.status not in ('confirmed','in_progress','ready') then raise exception 'Review not required';end if;
 update public.orders set needs_review=false,payment_due_at=clock_timestamp()+interval '24 hours',terms_version=terms_version+1 where id=p_order;
 insert into public.order_terms values(o.id,o.terms_version+1,o.terms,auth.uid(),clock_timestamp());
 insert into public.order_events(order_id,actor_id,kind) values(o.id,auth.uid(),'payment_test_reviewed');
end $$;
create or replace function roomlet_private.payment_notice_event() returns trigger language plpgsql security definer set search_path='' as $$begin
 if new.state='succeeded' and old.state<>'succeeded' then perform roomlet_private.payment_notice(new.id,'confirmed');end if;
 if new.kind='receipt' and new.state='pending' and new.confirmation_url is not null and (old.state<>'pending' or old.confirmation_url is null) then perform roomlet_private.payment_notice(new.id,'request');end if;
 return new;
end $$;
-- Sandbox mutations are limited to the explicit owner acceptance functions.
alter function public.roomlet_order_action(uuid,text,jsonb,uuid) rename to roomlet_order_action_base;
revoke all on function public.roomlet_order_action_base(uuid,text,jsonb,uuid) from public,anon,authenticated;
create function public.roomlet_order_action(p_order uuid,p_action text,p_data jsonb,p_key uuid) returns void language plpgsql security definer set search_path='' as $$begin
 perform roomlet_private.require_permission('orders');
 if exists(select 1 from public.orders where id=p_order and payment_sandbox) then raise exception 'Sandbox uses acceptance actions only';end if;
 perform public.roomlet_order_action_base(p_order,p_action,p_data,p_key);
end $$;
revoke all on function public.roomlet_payment_bind(uuid,text),public.roomlet_payment_due(),public.roomlet_payment_review(uuid),public.roomlet_order_action(uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.roomlet_payment_bind(uuid,text),public.roomlet_payment_due() to service_role;
grant execute on function public.roomlet_payment_review(uuid),public.roomlet_order_action(uuid,text,jsonb,uuid) to authenticated;
commit;
