begin;

-- Existing delivery agreements remain accepted. Only a new explicit offer needs confirmation.
alter table public.orders add column delivery_proposal_version integer not null default 0 check(delivery_proposal_version>=0),
 add column delivery_accepted_version integer not null default 0 check(delivery_accepted_version>=0);

create or replace function public.roomlet_payment_delivery(p_order uuid,p_amount bigint) returns void language plpgsql security definer set search_path='' as $$
declare o public.orders;
begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.payment_owner(p_order);
 if p_amount is null or p_amount not between 100 and 9000000000000 then raise exception 'Invalid delivery amount';end if;
 if exists(select 1 from public.payment_requests where order_id=p_order and purpose='delivery' and state not in ('canceled','failed')) then raise exception 'Delivery payment already requested';end if;
 select * into strict o from public.orders where id=p_order for update;
 if o.status in ('cancelled','delivered') then raise exception 'Invalid transition';end if;
 -- Repeating Save with the same pending or accepted amount does not create another version or notice.
 if o.delivery_cost_minor=p_amount then return;end if;
 update roomlet_private.chat_notices set state='superseded' where order_id=o.id and event_key like 'delivery-offer:%' and state='queued';
 update public.orders set delivery_cost_minor=p_amount,delivery_proposal_version=delivery_proposal_version+1 where id=p_order returning * into o;
 insert into roomlet_private.chat_notices(event_key,order_id,recipient_id,body) values('delivery-offer:'||o.id||':'||o.delivery_proposal_version,o.id,o.customer_id,'Мастер предложил стоимость доставки.');
 insert into public.order_events(order_id,actor_id,kind,payload) values(p_order,auth.uid(),'delivery_price_offered',jsonb_build_object('amount_minor',p_amount,'version',o.delivery_proposal_version));
end $$;

create function public.roomlet_delivery_accept(p_order uuid,p_version integer,p_key uuid) returns void language plpgsql security definer set search_path='' as $$
declare o public.orders;prior roomlet_private.commerce_receipts;payload jsonb:=jsonb_build_object('version',p_version);
begin
 perform pg_advisory_xact_lock(6141042);
 if auth.uid() is null or not roomlet_private.active_login_session() then raise exception 'Active session required' using errcode='42501';end if;
 select * into strict o from public.orders where id=p_order for update;
 if o.customer_id is distinct from auth.uid() then raise exception 'Buyer access required' using errcode='42501';end if;
 if o.payment_sandbox then perform roomlet_private.payment_owner(p_order);end if;
 if p_key is null or p_version is null or p_version<1 then raise exception 'Invalid delivery agreement';end if;
 select * into prior from roomlet_private.commerce_receipts where actor_id=auth.uid() and request_id=p_key;
 if found then
  if prior.order_id<>o.id or prior.operation<>'delivery-accept' or prior.payload<>payload then raise exception 'Idempotency conflict';end if;return;
 end if;
 if o.delivery_proposal_version<>p_version or o.status in ('cancelled','delivered') or o.delivery_cost_minor is null then raise exception 'Proposal changed';end if;
 if o.delivery_accepted_version<>p_version then
  update public.orders set delivery_accepted_version=p_version where id=o.id;
  insert into public.order_events(order_id,actor_id,kind,payload) values(o.id,auth.uid(),'delivery_price_agreed',jsonb_build_object('amount_minor',o.delivery_cost_minor,'version',p_version));
 end if;
 insert into roomlet_private.commerce_receipts values(auth.uid(),p_key,'delivery-accept',payload,o.id);
end $$;

-- Both quote and direct reservation enforce the same acceptance, independently of the UI.
do $$declare body text;anchor text;begin
 body:=pg_get_functiondef('public.roomlet_payment_quote(uuid)'::regprocedure);
 anchor:='foreach choice_purpose in array array[''product'',''delivery''] loop';
 if position(anchor in body)=0 then raise exception 'Unexpected payment quote';end if;
 execute replace(body,anchor,anchor||E'\n if choice_purpose=''delivery'' and o.delivery_accepted_version<>o.delivery_proposal_version then continue;end if;');
 body:=pg_get_functiondef('public.roomlet_payment_reserve(uuid,text,text,uuid,bigint,uuid)'::regprocedure);
 anchor:='if p_purpose=''delivery'' then amount:=';
 if position(anchor in body)=0 then raise exception 'Unexpected payment reservation';end if;
 execute replace(body,anchor,'if p_purpose=''delivery'' and o.delivery_accepted_version<>o.delivery_proposal_version then raise exception ''Delivery acceptance required'';end if;'||E'\n '||anchor);
end $$;

-- Receipt references are private. They are never accepted from the buyer or derived from a URL.
create table roomlet_private.agreement_notice_receipts(
 notice_id uuid primary key references roomlet_private.chat_notices,
 chat_id bigint not null check(chat_id>0),message_id bigint not null check(message_id>0),
 settled boolean not null default false,next_attempt_at timestamptz not null default now(),attempts integer not null default 0,lease uuid,
 unique(chat_id,message_id)
);
alter table roomlet_private.agreement_notice_receipts enable row level security;
revoke all on roomlet_private.agreement_notice_receipts from public,anon,authenticated;

create function roomlet_private.agreement_offer(p_notice uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare n roomlet_private.chat_notices;q public.custom_proposals;o public.orders;r public.custom_requests;v integer;
begin
 select * into n from roomlet_private.chat_notices where id=p_notice;
 if n.recipient_id is null or n.event_key!~'^(terms|delivery)-offer:' then return null;end if;
 v:=split_part(n.event_key,':',3)::integer;
 if n.order_id is not null then
  select * into o from public.orders where id=n.order_id;
  if o.customer_id is distinct from n.recipient_id or o.status in ('cancelled','delivered') then return null;end if;
  if n.event_key like 'delivery-offer:%' then
   if o.delivery_proposal_version<>v or o.delivery_accepted_version=v then return null;end if;
   return jsonb_build_object('notice_id',n.id,'kind','delivery','order_id',o.id,'project_id',null,'version',v,'title',roomlet_private.context_title(o.id,null),'price_minor',o.delivery_cost_minor,'currency',o.currency,'is_test',o.payment_sandbox);
  end if;
  if o.proposal_version<>v or o.proposal_state<>'offered' then return null;end if;
  select * into q from public.custom_proposals where order_id=o.id and version=v;
 else
  select * into r from public.custom_requests where id=n.project_id;
  if r.customer_id is distinct from n.recipient_id or r.order_id is not null or r.status<>'review' then return null;end if;
  select * into q from public.custom_proposals where request_id=r.id order by version desc limit 1;
  if q.version<>v then return null;end if;
 end if;
 if q.id is null or q.accepted_at is not null or q.change_note is not null or q.ready_date<(now() at time zone (select timezone from public.workshop_settings where id=1))::date then return null;end if;
 return jsonb_build_object('notice_id',n.id,'kind','terms','order_id',q.order_id,'project_id',q.request_id,'version',q.version,'title',roomlet_private.context_title(q.order_id,q.request_id),'price_minor',q.price_minor,'currency',q.currency,'ready_date',q.ready_date,'deposit_percent',q.deposit_percent,'note',q.note,'sketches',q.sketch_urls,'is_test',coalesce(o.payment_sandbox,r.payment_sandbox,false));
end $$;

-- The existing claim still controls recipient, outbox leases, payment links and topic selection.
alter function roomlet_private.claim_notice() rename to claim_notice_before_native_agreements;
create function roomlet_private.claim_notice() returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;n roomlet_private.chat_notices;offer jsonb;i integer;
begin
 for i in 1..20 loop
  result:=roomlet_private.claim_notice_before_native_agreements();if result is null then return null;end if;
  result:=result||jsonb_build_object('bot_username',(select bot_username from roomlet_private.chat_config where id=1));
  select * into strict n from roomlet_private.chat_notices where id=(result->>'id')::uuid;
  if n.event_key~'^(terms|delivery)-offer:' then
   offer:=roomlet_private.agreement_offer(n.id);
   if offer is null then update roomlet_private.chat_notices set state='superseded' where id=n.id;continue;end if;
   return result||jsonb_build_object('proposal_payload',offer);
  end if;
  return result;
 end loop;return null;
end $$;

create function public.roomlet_save_agreement_receipt(p_notice uuid,p_chat bigint,p_message bigint) returns void language plpgsql security definer set search_path='' as $$
declare n roomlet_private.chat_notices;
begin
 select * into n from roomlet_private.chat_notices where id=p_notice;
 if n.state not in ('sending','sent','uncertain') or n.event_key!~'^(terms|delivery)-offer:' then return;end if;
 if p_chat is null or p_chat<=0 or p_message is null or p_message<=0 or n.recipient_id is distinct from roomlet_private.telegram_identity(p_chat) then raise exception 'Invalid agreement receipt';end if;
 insert into roomlet_private.agreement_notice_receipts(notice_id,chat_id,message_id) values(p_notice,p_chat,p_message) on conflict(notice_id) do nothing;
 if not exists(select from roomlet_private.agreement_notice_receipts where notice_id=p_notice and chat_id=p_chat and message_id=p_message) then raise exception 'Agreement receipt conflict';end if;
end $$;

-- Agreement results notify the master for website, Mini App and Telegram equally.
create function roomlet_private.agreement_accepted_notice() returns trigger language plpgsql security definer set search_path='' as $$
declare oid uuid;pid uuid;v integer;event text;testing boolean;sketches boolean:=false;
begin
 if tg_table_name='custom_proposals' then
  if new.accepted_at is null or old.accepted_at is not null then return new;end if;
  oid:=new.order_id;pid:=new.request_id;v:=new.version;event:='terms';sketches:=jsonb_array_length(new.sketch_urls)>0;
 else
  if new.delivery_accepted_version=old.delivery_accepted_version then return new;end if;
  oid:=new.id;v:=new.delivery_accepted_version;event:='delivery';
 end if;
 testing:=exists(select from public.orders where id=oid and payment_sandbox) or exists(select from public.custom_requests where id=pid and payment_sandbox);
 insert into roomlet_private.chat_notices(event_key,order_id,project_id,body)
 values('agreement-accepted:'||coalesce(oid,pid)||':'||event||':'||v,oid,pid,(case when event='delivery' then 'Покупатель подтвердил стоимость доставки.' when sketches then 'Покупатель подтвердил условия и эскизы этой версии.' else 'Покупатель подтвердил условия.' end)||case when testing then E'\nТестовое согласование · реальные заказы не изменяются.' else '' end)
 on conflict(event_key) do nothing;
 return new;
end $$;

-- The new version-keyed notice replaces only the older project acceptance notice.
-- Conversion, new proposals and all Stage C message/context routing remain intact.
do $$declare body text;begin
 body:=pg_get_functiondef('roomlet_private.chat_entity_event()'::regprocedure);
 if position('elsif new is distinct from old then' in body)=0 then raise exception 'Unexpected project notice trigger';end if;
 execute replace(body,'elsif new is distinct from old then','elsif new is distinct from old and not (new.status=''accepted'' and new.order_id is null) then');
end $$;
create trigger agreement_accepted_notice after update of accepted_at on public.custom_proposals for each row execute function roomlet_private.agreement_accepted_notice();
create trigger delivery_accepted_notice after update of delivery_accepted_version on public.orders for each row execute function roomlet_private.agreement_accepted_notice();
-- Explicit sandbox acceptance notifications remain test-labelled, never become production work.
do $$declare body text;begin
 body:=pg_get_functiondef('roomlet_private.filter_sandbox_project_notices()'::regprocedure);
 execute replace(body,'and not (new.event_key like ''terms-offer:%''','and not (new.event_key like ''agreement-accepted:%'' or new.event_key like ''terms-offer:%''');
end $$;

create function public.roomlet_telegram_agreement(p_sender bigint,p_notice uuid,p_action text,p_update bigint,p_message bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid;n roomlet_private.chat_notices;offer jsonb;context jsonb;prior text;claims text;v integer;accepted boolean;
begin
 perform pg_advisory_xact_lock(6141042);
 if p_action is null or p_action not in ('accept','changes') or p_update is null or p_update<0 then return jsonb_build_object('state','unavailable');end if;
 if not exists(select from roomlet_private.chat_config where id=1 and enabled) then return jsonb_build_object('state','unavailable');end if;
 actor:=roomlet_private.telegram_identity(p_sender);
 if actor is null then return jsonb_build_object('state','unavailable');end if;
 select * into n from roomlet_private.chat_notices where id=p_notice for update;
 if n.recipient_id is distinct from actor or n.state<>'sent' or not exists(select from roomlet_private.agreement_notice_receipts where notice_id=n.id and chat_id=p_sender and message_id=p_message) then return jsonb_build_object('state','unavailable');end if;
 offer:=roomlet_private.agreement_offer(n.id);
 -- A second distinct callback for the same accepted notice is an idempotent read, not another mutation.
 if offer is null then
  v:=split_part(n.event_key,':',3)::integer;
  if n.event_key like 'delivery-offer:%' then
   select delivery_proposal_version=v and delivery_accepted_version=v and customer_id=actor into accepted from public.orders where id=n.order_id;
  else
   select q.accepted_at is not null and (q.order_id is not null and o.proposal_version=v and o.proposal_state='accepted' and o.customer_id=actor or q.request_id is not null and r.accepted_version=v and r.customer_id=actor) into accepted
   from public.custom_proposals q left join public.orders o on o.id=q.order_id left join public.custom_requests r on r.id=q.request_id
   where q.version=v and (q.order_id=n.order_id or q.request_id=n.project_id);
  end if;
  return jsonb_build_object('state',case when accepted and p_action='accept' then 'accepted' else 'stale' end,'order_id',n.order_id,'project_id',n.project_id);
 end if;
 if p_action='changes' then
  context:=roomlet_private.resolve_chat_context(p_sender,case when n.order_id is not null then 'order' else 'project' end,coalesce(n.order_id,n.project_id));
  if context is null or roomlet_private.select_context(p_sender,(context->>'id')::uuid,p_update) is null then return jsonb_build_object('state','unavailable');end if;
  return context||jsonb_build_object('state','changes');
 end if;
 -- The verified service adapter binds only the linked actor, never creates/selects a login session.
 -- The unchanged shared RPCs retain active_login_session, ownership, version, payment and sandbox checks.
 prior:=current_setting('request.jwt.claim.sub',true);claims:=current_setting('request.jwt.claims',true);
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 begin
  if not roomlet_private.active_login_session() then raise exception 'Active session required' using errcode='42501';end if;
  if offer->>'kind'='delivery' then perform public.roomlet_delivery_accept(n.order_id,(offer->>'version')::integer,n.id);
  elsif n.order_id is not null then perform public.roomlet_order_proposal(n.order_id,'accept',(offer->>'version')::integer,'{}'::jsonb,n.id);
  else perform public.roomlet_custom_action(n.project_id,'accept',(offer->>'version')::integer,'{}'::jsonb,n.id);end if;
 exception when others then
  perform set_config('request.jwt.claim.sub',coalesce(prior,''),true);perform set_config('request.jwt.claims',coalesce(claims,''),true);
  return jsonb_build_object('state','unavailable');
 end;
 perform set_config('request.jwt.claim.sub',coalesce(prior,''),true);perform set_config('request.jwt.claims',coalesce(claims,''),true);
 return jsonb_build_object('state','accepted','order_id',n.order_id,'project_id',n.project_id);
end $$;

-- Editing a known message is idempotent. Retry safe keyboard removal after a network failure;
-- never create another message or repeat an uncertain send.
create function public.roomlet_claim_agreement_edit() returns jsonb language plpgsql security definer set search_path='' as $$
declare receipt roomlet_private.agreement_notice_receipts;n roomlet_private.chat_notices;v integer;accepted boolean;token uuid:=gen_random_uuid();label text;
begin
 select r.* into receipt from roomlet_private.agreement_notice_receipts r where not settled and attempts<6 and next_attempt_at<=now()
 and roomlet_private.agreement_offer(r.notice_id) is null order by next_attempt_at for update skip locked limit 1;
 if not found then return null;end if;
 update roomlet_private.agreement_notice_receipts set next_attempt_at=now()+interval '1 minute',attempts=attempts+1,lease=token where notice_id=receipt.notice_id;
 select * into n from roomlet_private.chat_notices where id=receipt.notice_id;
 v:=split_part(n.event_key,':',3)::integer;
 if n.event_key like 'delivery-offer:%' then
  select delivery_proposal_version=v and delivery_accepted_version=v into accepted from public.orders where id=n.order_id;
  label:='Стоимость доставки подтверждена.';
 else
  select q.accepted_at is not null and (q.order_id is not null and o.proposal_version=v and o.proposal_state='accepted' or q.request_id is not null and r.accepted_version=v) into accepted
  from public.custom_proposals q left join public.orders o on o.id=q.order_id left join public.custom_requests r on r.id=q.request_id
  where q.version=v and (q.order_id=n.order_id or q.request_id=n.project_id);
  label:='Условия подтверждены.';
 end if;
 return jsonb_build_object('notice_id',receipt.notice_id,'lease',token,'chat_id',receipt.chat_id,'message_id',receipt.message_id,'order_id',n.order_id,'project_id',n.project_id,
  'text',case when accepted then label else 'Это предложение больше не действует. Откройте актуальные условия.' end||E'\n\n'||roomlet_private.context_title(n.order_id,n.project_id)||case when exists(select from public.orders where id=n.order_id and payment_sandbox) or exists(select from public.custom_requests where id=n.project_id and payment_sandbox) then E'\n\nТестовое согласование · реальные заказы не изменяются.' else '' end);
end $$;
create function public.roomlet_finish_agreement_edit(p_notice uuid,p_lease uuid,p_success boolean,p_terminal boolean,p_retry_after integer) returns void language sql security definer set search_path='' as $$
 update roomlet_private.agreement_notice_receipts set settled=settled or p_success or p_terminal,next_attempt_at=now()+make_interval(secs=>greatest(60,least(coalesce(p_retry_after,300),86400))) where notice_id=p_notice and lease=p_lease
$$;

revoke all on function public.roomlet_delivery_accept(uuid,integer,uuid),roomlet_private.agreement_offer(uuid),roomlet_private.claim_notice(),roomlet_private.claim_notice_before_native_agreements(),roomlet_private.agreement_accepted_notice(),public.roomlet_save_agreement_receipt(uuid,bigint,bigint),public.roomlet_telegram_agreement(bigint,uuid,text,bigint,bigint),public.roomlet_claim_agreement_edit(),public.roomlet_finish_agreement_edit(uuid,uuid,boolean,boolean,integer) from public,anon,authenticated;
grant execute on function public.roomlet_delivery_accept(uuid,integer,uuid) to authenticated;
grant execute on function roomlet_private.claim_notice(),public.roomlet_save_agreement_receipt(uuid,bigint,bigint),public.roomlet_telegram_agreement(bigint,uuid,text,bigint,bigint),public.roomlet_claim_agreement_edit(),public.roomlet_finish_agreement_edit(uuid,uuid,boolean,boolean,integer) to service_role;
notify pgrst,'reload schema';
commit;
