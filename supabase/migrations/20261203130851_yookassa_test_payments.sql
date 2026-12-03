begin;
-- Attempts are provider transport state; order_payments remains the only money ledger.
alter table public.orders add column payment_sandbox boolean not null default false,
 add column delivery_cost_minor bigint check(delivery_cost_minor between 0 and 9000000000000),
 add constraint payment_sandbox_is_test check(not payment_sandbox or is_test);
alter table public.order_payments drop constraint order_payments_method_check;
alter table public.order_payments add constraint order_payments_method_check check(method in ('manual','yookassa'));
alter table public.order_payments add column is_test boolean not null default false;
update public.order_payments p set is_test=o.is_test from public.orders o where o.id=p.order_id;

create table public.payment_requests (
 id uuid primary key default gen_random_uuid(),order_id uuid not null references public.orders,
 actor_id uuid not null references public.profiles,request_key uuid not null,
 kind text not null check(kind in ('receipt','refund')),purpose text not null check(purpose in ('product','delivery')),
 parent_id uuid references public.payment_requests,amount_minor bigint not null check(amount_minor between 1 and 9000000000000),
 currency text not null check(currency='RUB'),is_test boolean not null default true check(is_test),
 terms_version int not null,stage text not null check(stage in ('full','deposit','balance','delivery','refund')),
 state text not null default 'creating' check(state in ('creating','uncertain','pending','succeeded','canceled','failed')),
 provider_id text unique,confirmation_url text,ledger_id uuid unique references public.order_payments,
 request_body jsonb,submitted_at timestamptz,lease_until timestamptz,
 created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp(),
 unique(actor_id,request_key),check((kind='refund')=(parent_id is not null))
);
create index payment_requests_order on public.payment_requests(order_id,created_at);
create index payment_requests_parent on public.payment_requests(parent_id);
create unique index payment_requests_active on public.payment_requests(order_id,purpose) where kind='receipt' and state in ('creating','uncertain','pending');
alter table public.payment_requests enable row level security;
revoke all on public.payment_requests from public,anon,authenticated;
grant select on public.payment_requests to authenticated;
create policy payment_request_read on public.payment_requests for select to authenticated using(roomlet_private.read_order(order_id) and (roomlet_private.has_permission('finances') or exists(select 1 from public.orders o where o.id=order_id and o.customer_id=auth.uid())));

create function roomlet_private.payment_owner(p_order uuid) returns void language plpgsql security definer set search_path='' as $$begin
 perform roomlet_private.require_owner();
 if not exists(select 1 from public.orders where id=p_order and customer_id=auth.uid() and is_test and payment_sandbox) then raise exception 'Test order access required' using errcode='42501';end if;
end $$;

create function public.roomlet_payment_fixture(p_kind text,p_key uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare target uuid:=gen_random_uuid();prior roomlet_private.commerce_receipts;snap jsonb;
begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.require_owner();
 if p_kind is null or p_kind not in ('ready','made_to_order','custom') or p_key is null then raise exception 'Invalid fixture';end if;
 select * into prior from roomlet_private.commerce_receipts where actor_id=auth.uid() and request_id=p_key;
 if found then if prior.operation<>'payment_fixture' or prior.payload<>jsonb_build_object('kind',p_kind) then raise exception 'Idempotency conflict';end if;return prior.order_id;end if;
 snap:=roomlet_private.order_snapshot()||jsonb_build_object('reserve_hours',24,'payment_hours',24,'total_minor',590000,'currency','RUB','sandbox_agreed',true);
 insert into public.orders(id,customer_id,status,currency,total_minor,deposit_minor,terms,terms_version,payment_due_at,is_test,payment_sandbox,created_by,contact,delivery)
 values(target,auth.uid(),'confirmed','RUB',590000,case when p_kind='ready' then 590000 else 295000 end,snap,1,now()+interval '24 hours',true,true,auth.uid(),jsonb_build_object('name','Приёмка владельцем','phone','','email',''),jsonb_build_object('method','pickup','address','','comment',''));
 insert into public.order_items(order_id,title_snapshot,kind,quantity,unit_price_minor) values(target,'Тест ЮKassa · Токийское кафе',p_kind,1,590000);
 insert into public.order_terms values(target,1,snap,auth.uid(),clock_timestamp());
 insert into public.order_events(order_id,actor_id,kind) values(target,auth.uid(),'payment_test_created');
 insert into roomlet_private.commerce_receipts values(auth.uid(),p_key,'payment_fixture',jsonb_build_object('kind',p_kind),target);
 return target;
end $$;

create function public.roomlet_payment_delivery(p_order uuid,p_amount bigint) returns void language plpgsql security definer set search_path='' as $$begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.payment_owner(p_order);
 if p_amount is null or p_amount not between 100 and 9000000000000 then raise exception 'Invalid delivery amount';end if;
 if exists(select 1 from public.payment_requests where order_id=p_order and purpose='delivery' and state not in ('canceled','failed')) then raise exception 'Delivery payment already requested';end if;
 update public.orders set delivery_cost_minor=p_amount where id=p_order;
 insert into public.order_events(order_id,actor_id,kind,payload) values(p_order,auth.uid(),'delivery_price_agreed',jsonb_build_object('amount_minor',p_amount));
end $$;

create function public.roomlet_payment_reserve(p_order uuid,p_kind text,p_purpose text,p_parent uuid,p_amount bigint,p_key uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.orders;r public.payment_requests;parent public.payment_requests;amount bigint;available bigint;stage text;
begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.payment_owner(p_order);
 if p_key is null or p_kind is null or p_kind not in ('receipt','refund') or p_purpose is null or p_purpose not in ('product','delivery') then raise exception 'Invalid request';end if;
 select * into r from public.payment_requests where actor_id=auth.uid() and request_key=p_key;
 if found then
  if r.order_id<>p_order or r.kind<>p_kind or r.purpose<>p_purpose or r.parent_id is distinct from p_parent or (p_kind='refund' and r.amount_minor is distinct from p_amount) then raise exception 'Idempotency conflict';end if;
  return to_jsonb(r);
 end if;
 select * into strict o from public.orders where id=p_order for update;
 if p_kind='receipt' then
  if p_parent is not null or p_amount is not null then raise exception 'Server amount required';end if;
  select * into r from public.payment_requests where order_id=p_order and kind='receipt' and purpose=p_purpose and state in ('creating','uncertain','pending');
  if found then return to_jsonb(r);end if;
  if o.status not in ('confirmed','in_progress','ready') or o.needs_review or o.payment_due_at<=clock_timestamp() or not exists(select 1 from public.order_terms where order_id=o.id and version=o.terms_version) then raise exception 'Agreed conditions required';end if;
  if p_purpose='delivery' then amount:=o.delivery_cost_minor-o.delivery_paid_minor;stage:='delivery';
  elsif o.paid_minor<o.deposit_minor then amount:=o.deposit_minor-o.paid_minor;stage:=case when o.deposit_minor=o.total_minor then 'full' else 'deposit' end;
  else amount:=o.total_minor-o.paid_minor;stage:='balance';end if;
  if amount is null or amount<=0 then raise exception 'Nothing to pay';end if;
 else
  select * into parent from public.payment_requests where id=p_parent and order_id=p_order and purpose=p_purpose and kind='receipt' and state='succeeded' for update;
  if not found then raise exception 'Successful payment required';end if;
  select parent.amount_minor-coalesce(sum(amount_minor),0) into available from public.payment_requests where parent_id=p_parent and state not in ('canceled','failed');
  if p_amount is null or p_amount<100 or p_amount>available or (available-p_amount>0 and available-p_amount<100) then raise exception 'Refund exceeds receipts or invalid remainder';end if;
  amount:=p_amount;stage:='refund';
 end if;
 insert into public.payment_requests(order_id,actor_id,request_key,kind,purpose,parent_id,amount_minor,currency,terms_version,stage)
 values(p_order,auth.uid(),p_key,p_kind,p_purpose,p_parent,amount,o.currency,o.terms_version,stage) returning * into r;
 insert into public.order_events(order_id,actor_id,kind,payload) values(p_order,auth.uid(),'payment_requested',jsonb_build_object('request_id',r.id,'kind',r.kind,'amount_minor',amount));
 return to_jsonb(r);
end $$;

-- Only the server can claim/create/reconcile. Body and key remain identical across transport retries.
create function public.roomlet_payment_claim(p_id uuid,p_body jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.payment_requests;begin
 select * into strict r from public.payment_requests where id=p_id for update;
 if r.provider_id is not null or r.state in ('failed','canceled','succeeded') or r.lease_until>clock_timestamp() then return null;end if;
 if r.submitted_at<clock_timestamp()-interval '23 hours' then return null;end if;
 if r.request_body is null and (p_body is null or jsonb_typeof(p_body)<>'object') then raise exception 'Missing body';end if;
 update public.payment_requests set request_body=coalesce(request_body,p_body),submitted_at=coalesce(submitted_at,clock_timestamp()),lease_until=clock_timestamp()+interval '30 seconds',updated_at=clock_timestamp() where id=p_id returning * into r;
 return to_jsonb(r);
end $$;
create function public.roomlet_payment_failure(p_id uuid,p_uncertain boolean) returns void language plpgsql security definer set search_path='' as $$begin
 update public.payment_requests set state=case when p_uncertain then 'uncertain' else 'failed' end,lease_until=null,updated_at=clock_timestamp() where id=p_id and provider_id is null and state in ('creating','uncertain');
end $$;

create function public.roomlet_payment_apply(p_id uuid,p_provider text,p_state text,p_url text) returns void language plpgsql security definer set search_path='' as $$
declare r public.payment_requests;o public.orders;ledger uuid;net bigint;late boolean;begin
 perform pg_advisory_xact_lock(6141042);
 select * into strict r from public.payment_requests where id=p_id for update;
 select * into strict o from public.orders where id=r.order_id for update;
 if not o.is_test or not o.payment_sandbox or not r.is_test or p_provider is null or length(p_provider) not between 1 and 100 or p_state is null or p_state not in ('pending','succeeded','canceled') or (r.provider_id is not null and r.provider_id<>p_provider) then raise exception 'Provider binding mismatch';end if;
 if r.state in ('succeeded','canceled') then
  if r.state<>p_state then raise exception 'Invalid provider transition';end if;return;
 end if;
 if p_url is not null and p_url !~ '^https://([a-z0-9-]+\.)*(yoomoney\.ru|yookassa\.ru)/' then raise exception 'Invalid confirmation URL';end if;
 update public.payment_requests set provider_id=p_provider,state=p_state,confirmation_url=coalesce(p_url,confirmation_url),lease_until=null,updated_at=clock_timestamp() where id=p_id;
 if p_state='succeeded' and r.ledger_id is null then
  net:=case when r.purpose='product' then o.paid_minor else o.delivery_paid_minor end;
  if r.kind='refund' and r.amount_minor>net then raise exception 'Refund exceeds receipts';end if;
  insert into public.order_payments(order_id,kind,purpose,amount_minor,currency,method,is_test,note,recorded_by)
  values(r.order_id,r.kind,r.purpose,r.amount_minor,r.currency,'yookassa',true,'Тест ЮKassa',r.actor_id) returning id into ledger;
  update public.payment_requests set ledger_id=ledger where id=p_id;
  net:=net+case when r.kind='receipt' then r.amount_minor else -r.amount_minor end;
  late:=r.kind='receipt' and (o.status='cancelled' or o.terms_version<>r.terms_version or (o.paid_minor=0 and o.payment_due_at<=clock_timestamp()));
  if r.purpose='product' then
   update public.orders set paid_minor=net,payment_status=case when net>=total_minor then 'paid' when net>0 then 'partial' when r.kind='refund' then 'refunded' else 'unpaid' end,needs_review=needs_review or late where id=o.id;
  else update public.orders set delivery_paid_minor=net,needs_review=needs_review or late where id=o.id;end if;
  insert into public.order_events(order_id,kind,payload) values(o.id,case when r.kind='refund' then 'online_refund' else 'online_payment' end,jsonb_build_object('payment_id',ledger,'amount_minor',r.amount_minor,'late',late));
 end if;
end $$;

-- A sandbox order cannot reserve stock/capacity or accept manual money, even through direct RPC.
create function roomlet_private.payment_ledger_guard() returns trigger language plpgsql security definer set search_path='' as $$begin
 select is_test into new.is_test from public.orders where id=new.order_id;
 if new.method='manual' and exists(select 1 from public.orders where id=new.order_id and payment_sandbox) then raise exception 'Sandbox uses provider payments only';end if;return new;
end $$;
create trigger payment_ledger_guard before insert on public.order_payments for each row execute function roomlet_private.payment_ledger_guard();
create function roomlet_private.payment_capacity_guard() returns trigger language plpgsql security definer set search_path='' as $$begin
 if exists(select 1 from public.order_items i join public.orders o on o.id=i.order_id where i.id=new.order_item_id and o.payment_sandbox) then raise exception 'Sandbox cannot reserve production';end if;return new;
end $$;
create trigger payment_capacity_guard before insert or update on public.production_jobs for each row execute function roomlet_private.payment_capacity_guard();
create function roomlet_private.payment_stock_guard() returns trigger language plpgsql security definer set search_path='' as $$begin
 if exists(select 1 from public.orders where id=new.order_id and payment_sandbox) then raise exception 'Sandbox cannot reserve inventory';end if;return new;
end $$;
create trigger payment_stock_guard before insert or update on public.order_reservations for each row execute function roomlet_private.payment_stock_guard();

revoke all on function roomlet_private.payment_owner(uuid),roomlet_private.payment_ledger_guard(),roomlet_private.payment_capacity_guard(),roomlet_private.payment_stock_guard() from public,anon,authenticated;
revoke all on function public.roomlet_payment_fixture(text,uuid),public.roomlet_payment_delivery(uuid,bigint),public.roomlet_payment_reserve(uuid,text,text,uuid,bigint,uuid),public.roomlet_payment_claim(uuid,jsonb),public.roomlet_payment_failure(uuid,boolean),public.roomlet_payment_apply(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.roomlet_payment_fixture(text,uuid),public.roomlet_payment_delivery(uuid,bigint),public.roomlet_payment_reserve(uuid,text,text,uuid,bigint,uuid) to authenticated;
grant execute on function public.roomlet_payment_claim(uuid,jsonb),public.roomlet_payment_failure(uuid,boolean),public.roomlet_payment_apply(uuid,text,text,text) to service_role;
grant select on public.payment_requests to service_role;

-- Reuse Stage C notice outbox and delivery receipts; ordinary dialogue/Reply is untouched.
alter table roomlet_private.chat_notices add column recipient_id uuid references public.profiles,
 add column payment_request_id uuid references public.payment_requests;
create function roomlet_private.payment_notice(p_id uuid,p_event text) returns void language plpgsql security definer set search_path='' as $$
declare r public.payment_requests;o public.orders;body text;label text;begin
 select * into strict r from public.payment_requests where id=p_id;
 select * into strict o from public.orders where id=r.order_id;
 label:=case when p_event='request' then case r.stage when 'deposit' then 'Предоплата' when 'balance' then 'Остаток' when 'delivery' then 'Доставка' else 'Полная оплата' end
 when r.kind='refund' then 'Возврат подтверждён' else 'Оплата получена' end;
 body:='Тест ЮKassa · реальные деньги не списываются'||E'\n'||roomlet_private.context_title(o.id,null)||E'\n\nСтоимость изделия: '||to_char(o.total_minor/100.0,'FM999999999990.00')||' ₽'||E'\n'||label||': '||to_char(r.amount_minor/100.0,'FM999999999990.00')||' ₽'||E'\nОсталось за изделие: '||to_char(greatest(0,o.total_minor-o.paid_minor-case when p_event='request' and r.purpose='product' then r.amount_minor else 0 end)/100.0,'FM999999999990.00')||' ₽';
 if o.needs_review then body:=body||E'\nСрок резерва истёк. Мастер проверит условия; наличие и срок пока не подтверждены.';end if;
 insert into roomlet_private.chat_notices(event_key,order_id,body,recipient_id,payment_request_id) values('payment:'||p_id||':'||p_event||':buyer',o.id,body,o.customer_id,p_id) on conflict do nothing;
 if p_event<>'request' then insert into roomlet_private.chat_notices(event_key,order_id,body,payment_request_id) values('payment:'||p_id||':'||p_event||':team',o.id,body,p_id) on conflict do nothing;end if;
end $$;
create function roomlet_private.payment_notice_event() returns trigger language plpgsql security definer set search_path='' as $$begin
 if new.state='succeeded' and old.state<>'succeeded' then perform roomlet_private.payment_notice(new.id,'confirmed');end if;return new;
end $$;
-- Ledger/balance are committed before composing a confirmation notice.
create constraint trigger payment_notice_event after update on public.payment_requests deferrable initially deferred for each row execute function roomlet_private.payment_notice_event();
create function public.roomlet_payment_send(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare r public.payment_requests;begin
 select * into strict r from public.payment_requests where id=p_id;perform roomlet_private.payment_owner(r.order_id);
 if r.kind<>'receipt' or r.state<>'pending' or r.confirmation_url is null then raise exception 'Payment link unavailable';end if;
 perform roomlet_private.payment_notice(p_id,'request');
end $$;
create function public.roomlet_payment_notices(p_order uuid) returns jsonb language plpgsql security definer set search_path='' as $$begin
 perform roomlet_private.payment_owner(p_order);
 return coalesce((select jsonb_agg(jsonb_build_object('request_id',payment_request_id,'state',state,'request',event_key like '%:request:buyer')) from roomlet_private.chat_notices where order_id=p_order and recipient_id is not null),'[]');
end $$;

-- Group notices keep their existing topic routing. The added branch is only for payment notices.
alter function roomlet_private.claim_notice() rename to claim_group_notice;
do $$declare body text;begin
 body:=pg_get_functiondef('roomlet_private.claim_group_notice()'::regprocedure);
 if position('where state=''queued'' order by' in body)=0 then raise exception 'Notice query changed';end if;
 body:=replace(body,'where state=''queued'' order by','where state=''queued'' and recipient_id is null order by');execute body;
end $$;
create function roomlet_private.claim_notice() returns jsonb language plpgsql security definer set search_path='' as $$
declare n roomlet_private.chat_notices;target bigint;r public.payment_requests;button jsonb;begin
 if not exists(select 1 from roomlet_private.chat_config where id=1 and enabled) then return null;end if;
 select * into n from roomlet_private.chat_notices where state='queued' and recipient_id is not null order by created_at,id for update skip locked limit 1;
 if not found then return roomlet_private.claim_group_notice();end if;
 select substring(provider_id from 4)::bigint into target from auth.identities where user_id=n.recipient_id and provider='custom:roomlet-telegram' and provider_id ~ '^tg:[0-9]+$';
 if target is null or roomlet_private.telegram_identity(target) is distinct from n.recipient_id then update roomlet_private.chat_notices set state='failed' where id=n.id;return null;end if;
 select * into r from public.payment_requests where id=n.payment_request_id;
 if n.event_key like '%:request:buyer' and r.state='pending' and r.confirmation_url is not null then
  button:=jsonb_build_object('inline_keyboard',jsonb_build_array(jsonb_build_array(jsonb_build_object('text','Оплатить '||to_char(r.amount_minor/100.0,'FM999999999990.00')||' ₽','url',r.confirmation_url))));
 end if;
 update roomlet_private.chat_notices set state='sending' where id=n.id;
 return jsonb_build_object('id',n.id,'chat_id',target,'text',n.body,'reply_markup',button);
end $$;
revoke all on function roomlet_private.payment_notice(uuid,text),roomlet_private.payment_notice_event(),roomlet_private.claim_group_notice(),roomlet_private.claim_notice(),public.roomlet_payment_send(uuid),public.roomlet_payment_notices(uuid) from public,anon,authenticated;
grant execute on function public.roomlet_payment_send(uuid),public.roomlet_payment_notices(uuid) to authenticated;
grant execute on function roomlet_private.claim_notice() to service_role;
commit;
