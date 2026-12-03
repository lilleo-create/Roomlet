begin;
alter table public.payment_requests add column request_note text not null default '' check(length(request_note)<=1000), add column notify_request boolean not null default true;
alter table roomlet_private.chat_notices add column payment_payload jsonb;
alter table public.custom_requests add column payment_sandbox boolean not null default false;

create function roomlet_private.payment_message_data(p_order uuid,p_stage text,p_amount bigint,p_event text,p_note text default '') returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('event',p_event,'stage',p_stage,'order_id',o.id,'number',o.public_number,
 'title',left(coalesce((select string_agg(regexp_replace(i.title_snapshot,'^Тест ЮKassa\s*[·—-]\s*','','i'),', ' order by i.created_at) from public.order_items i where i.order_id=o.id),'Заказ'),200),
 'buyer',coalesce(o.contact->>'name','Покупатель'),'amount_minor',p_amount,'total_minor',o.total_minor,'deposit_minor',o.deposit_minor,
 'remaining_minor',greatest(0,o.total_minor-o.paid_minor-case when p_event='request' and p_stage<>'delivery' then p_amount else 0 end),
 'late',o.needs_review,'is_test',o.is_test,'message',p_note,'delivery_label',coalesce(nullif(o.delivery->>'service',''),case when o.delivery->>'method'='courier' then 'Курьер' else 'Доставка' end)) from public.orders o where o.id=p_order
$$;
create function public.roomlet_payment_quote(p_order uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.orders;r public.payment_requests;choice_purpose text;stage text;amount bigint;options jsonb:='[]';begin
 perform roomlet_private.payment_owner(p_order);select * into strict o from public.orders where id=p_order;
 foreach choice_purpose in array array['product','delivery'] loop
  select * into r from public.payment_requests where order_id=p_order and kind='receipt' and payment_requests.purpose=choice_purpose and state in ('creating','uncertain','pending');
  if found then
   options:=options||jsonb_build_array(roomlet_private.payment_message_data(o.id,r.stage,r.amount_minor,'request',r.request_note)||jsonb_build_object('purpose',choice_purpose,'request_id',r.id,'state',r.state,'confirmation_url',r.confirmation_url));
  elsif o.status in ('confirmed','in_progress','ready') and not o.needs_review and not(o.paid_minor=0 and o.payment_due_at<=clock_timestamp()) and exists(select 1 from public.order_terms where order_id=o.id and version=o.terms_version) then
   if choice_purpose='delivery' then amount:=o.delivery_cost_minor-o.delivery_paid_minor;stage:='delivery';
   elsif o.paid_minor<o.deposit_minor then amount:=o.deposit_minor-o.paid_minor;stage:=case when o.deposit_minor=o.total_minor then 'full' else 'deposit' end;
   else amount:=o.total_minor-o.paid_minor;stage:='balance';end if;
   if amount>0 then options:=options||jsonb_build_array(roomlet_private.payment_message_data(o.id,stage,amount,'request')||jsonb_build_object('purpose',choice_purpose,'request_id',null));end if;
  end if;
 end loop;
 return jsonb_build_object('terms_version',o.terms_version,'options',options);
end $$;
create function public.roomlet_payment_prepare(p_order uuid,p_purpose text,p_stage text,p_terms integer,p_message text,p_key uuid,p_send boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare q jsonb;choice jsonb;r jsonb;begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.payment_owner(p_order);
 if p_message is null or length(p_message)>1000 or p_send is null then raise exception 'Invalid message';end if;
 q:=public.roomlet_payment_quote(p_order);
 select value into choice from jsonb_array_elements(q->'options') where value->>'purpose'=p_purpose and value->>'stage'=p_stage;
 if choice is null or (q->>'terms_version')::integer is distinct from p_terms then raise exception 'Payment choice changed';end if;
 r:=public.roomlet_payment_reserve(p_order,'receipt',p_purpose,null,null,p_key);
 if (r->>'request_key')::uuid=p_key and (r->>'attempts')::int=0 then
  update public.payment_requests set request_note=btrim(p_message),notify_request=p_send where id=(r->>'id')::uuid returning to_jsonb(payment_requests) into r;
 end if;
 return r;
end $$;
create or replace function roomlet_private.payment_notice(p_id uuid,p_event text) returns void language plpgsql security definer set search_path='' as $$
declare r public.payment_requests;o public.orders;payload jsonb;begin
 select * into strict r from public.payment_requests where id=p_id;select * into strict o from public.orders where id=r.order_id;
 if p_event='request' and not r.notify_request then return;end if;
 payload:=roomlet_private.payment_message_data(o.id,r.stage,r.amount_minor,p_event,r.request_note);
 insert into roomlet_private.chat_notices(event_key,order_id,body,recipient_id,payment_request_id,payment_payload)
 values('payment:'||p_id||':'||p_event||':buyer',o.id,'Платёжное уведомление',o.customer_id,p_id,payload) on conflict do nothing;
 if p_event<>'request' then insert into roomlet_private.chat_notices(event_key,order_id,body,payment_request_id,payment_payload)
 values('payment:'||p_id||':'||p_event||':team',o.id,'Платёжное уведомление',p_id,payload) on conflict do nothing;end if;
end $$;
create or replace function roomlet_private.payment_notice_event() returns trigger language plpgsql security definer set search_path='' as $$begin
 if new.state='succeeded' and old.state<>'succeeded' then perform roomlet_private.payment_notice(new.id,'confirmed');end if;
 if new.state='canceled' and old.state<>'canceled' then perform roomlet_private.payment_notice(new.id,'canceled');end if;
 if new.kind='receipt' and new.state='pending' and new.confirmation_url is not null and (old.state<>'pending' or old.confirmation_url is null) then perform roomlet_private.payment_notice(new.id,'request');end if;return new;
end $$;
create function public.roomlet_payment_dispatch(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare r public.payment_requests;begin
 select * into strict r from public.payment_requests where id=p_id for update;perform roomlet_private.payment_owner(r.order_id);
 if r.kind<>'receipt' or r.state<>'pending' or r.confirmation_url is null then raise exception 'Payment link unavailable';end if;
 update public.payment_requests set notify_request=true where id=p_id;perform roomlet_private.payment_notice(p_id,'request');
end $$;
-- Keep the Stage C routing/identity checks and atomic claim. Enrich payment notices only.
alter function roomlet_private.claim_notice() rename to claim_notice_before_payment_ux;
create function roomlet_private.claim_notice() returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;n roomlet_private.chat_notices;r public.payment_requests;begin
 result:=roomlet_private.claim_notice_before_payment_ux();if result is null then return null;end if;
 select * into n from roomlet_private.chat_notices where id=(result->>'id')::uuid;
 if n.payment_payload is null then return result;end if;
 select * into r from public.payment_requests where id=n.payment_request_id;
 return result||jsonb_build_object('payment_payload',n.payment_payload,'payment_audience',case when n.recipient_id is null then 'team' else 'buyer' end,'payment_url',case when r.state='pending' then r.confirmation_url else null end);
end $$;

-- Owner-only project fixture follows the normal offer/accept workflow while sales stay closed.
create function public.roomlet_payment_project_fixture(p_key uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare prior roomlet_private.calendar_receipts;target uuid:=gen_random_uuid();begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.require_owner();if p_key is null then raise exception 'Invalid fixture';end if;
 select * into prior from roomlet_private.calendar_receipts where actor_id=auth.uid() and request_id=p_key;
 if found then if prior.operation<>'payment-project-fixture' then raise exception 'Idempotency conflict';end if;return prior.result_id;end if;
 insert into public.custom_requests(id,customer_id,brief,contact,payment_sandbox) values(target,auth.uid(),'Токийское кафе',jsonb_build_object('name','Приёмка владельцем','phone','','email',''),true);
 insert into roomlet_private.calendar_receipts values(auth.uid(),p_key,'payment-project-fixture','{}',target,now());return target;
end $$;
alter function public.roomlet_custom_action(uuid,text,integer,jsonb,uuid) rename to roomlet_custom_action_before_payment_ux;
create function public.roomlet_custom_action(p_request uuid,p_action text,p_version integer,p_data jsonb,p_key uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare r public.custom_requests;q public.custom_proposals;latest int;target uuid;snap jsonb;payload jsonb;prior roomlet_private.calendar_receipts;begin
 perform pg_advisory_xact_lock(6141042);
 select * into strict r from public.custom_requests where id=p_request for update;
 if not r.payment_sandbox then return public.roomlet_custom_action_before_payment_ux(p_request,p_action,p_version,p_data,p_key);end if;
 perform roomlet_private.require_owner();if r.customer_id is distinct from auth.uid() then raise exception 'Test project access required' using errcode='42501';end if;
 if p_action is distinct from 'convert' then return public.roomlet_custom_action_before_payment_ux(p_request,p_action,p_version,p_data,p_key);end if;
 if p_key is null or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid conversion';end if;
 payload:=jsonb_build_object('id',p_request,'action',p_action,'version',p_version,'data',p_data);
 select * into prior from roomlet_private.calendar_receipts where actor_id=auth.uid() and request_id=p_key;
 if found then if prior.operation<>'custom-action' or prior.payload<>payload then raise exception 'Idempotency conflict';end if;return prior.result_id;end if;
 if r.order_id is not null then return r.order_id;end if;
 select coalesce(max(version),0) into latest from public.custom_proposals where request_id=r.id;
 if r.status<>'accepted' or r.accepted_version is distinct from latest then raise exception 'Accept latest proposal first';end if;
 if p_version is distinct from latest then raise exception 'Proposal changed';end if;
 select * into strict q from public.custom_proposals where request_id=r.id and version=latest;
 if q.ready_date<(now() at time zone (select timezone from public.workshop_settings where id=1))::date then raise exception 'Proposal expired';end if;
 if p_data#>>'{delivery,method}' is null or p_data#>>'{delivery,method}' not in ('pickup','courier') or (p_data#>>'{delivery,method}'='courier' and length(btrim(coalesce(p_data#>>'{delivery,address}','')))=0) then raise exception 'Invalid delivery';end if;
 snap:=roomlet_private.order_snapshot()||jsonb_build_object('reserve_hours',24,'payment_hours',24,'total_minor',q.price_minor,'currency',q.currency,'sandbox_agreed',true,'custom_request_id',r.id,'proposal_version',latest);
 target:=gen_random_uuid();
 insert into public.orders(id,customer_id,status,currency,total_minor,deposit_minor,terms,terms_version,payment_due_at,is_test,payment_sandbox,created_by,contact,delivery,desired_date)
 values(target,r.customer_id,'confirmed',q.currency,q.price_minor,ceil(q.price_minor/2.0)::bigint,snap,1,now()+interval '24 hours',true,true,auth.uid(),r.contact,p_data->'delivery',q.ready_date);
 insert into public.order_items(order_id,title_snapshot,kind,quantity,unit_price_minor,details_snapshot)
 values(target,left(r.brief,200),'custom',1,q.price_minor,jsonb_build_object('custom_request_id',r.id,'proposal_version',latest,'planned_minutes',q.planned_minutes,'sketches',q.sketch_urls,'agreement',q.note));
 insert into public.order_terms values(target,1,snap,auth.uid(),clock_timestamp());
 insert into public.order_events(order_id,actor_id,kind) values(target,auth.uid(),'payment_test_created');
 update public.custom_requests set order_id=target where id=r.id;
 insert into roomlet_private.calendar_receipts values(auth.uid(),p_key,'custom-action',payload,target,now());return target;
end $$;
-- Remove only the synthetic label, preserving item identity and all money/history.
update public.order_items i set title_snapshot=regexp_replace(i.title_snapshot,'^Тест ЮKassa\s*[·—-]\s*','','i') from public.orders o where o.id=i.order_id and o.payment_sandbox;
do $$declare body text;begin
 body:=pg_get_functiondef('public.roomlet_payment_fixture(text,uuid)'::regprocedure);
 body:=replace(body,'Тест ЮKassa · Токийское кафе','Токийское кафе');execute body;
end $$;
revoke all on function roomlet_private.payment_message_data(uuid,text,bigint,text,text),roomlet_private.claim_notice_before_payment_ux(),roomlet_private.claim_notice(),public.roomlet_payment_quote(uuid),public.roomlet_payment_prepare(uuid,text,text,integer,text,uuid,boolean),public.roomlet_payment_dispatch(uuid),public.roomlet_payment_project_fixture(uuid),public.roomlet_custom_action_before_payment_ux(uuid,text,integer,jsonb,uuid),public.roomlet_custom_action(uuid,text,integer,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.roomlet_payment_quote(uuid),public.roomlet_payment_prepare(uuid,text,text,integer,text,uuid,boolean),public.roomlet_payment_dispatch(uuid),public.roomlet_payment_project_fixture(uuid),public.roomlet_custom_action(uuid,text,integer,jsonb,uuid) to authenticated;
grant execute on function roomlet_private.claim_notice() to service_role;
commit;
