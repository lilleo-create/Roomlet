begin;
alter table public.payment_requests add column ux_prepared boolean not null default false;
drop function public.roomlet_payment_prepare(uuid,text,text,integer,text,uuid,boolean);
create function public.roomlet_payment_prepare(p_order uuid,p_purpose text,p_stage text,p_terms integer,p_message text,p_key uuid,p_send boolean,p_expected bigint,p_request uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare q jsonb;choice jsonb;r jsonb;existing public.payment_requests;begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.payment_owner(p_order);
 if p_message is null or length(p_message)>1000 or p_send is null or p_expected is null then raise exception 'Invalid message';end if;
 q:=public.roomlet_payment_quote(p_order);
 select value into choice from jsonb_array_elements(q->'options') where value->>'purpose'=p_purpose and value->>'stage'=p_stage;
 if choice is null or (q->>'terms_version')::integer is distinct from p_terms or (choice->>'amount_minor')::bigint is distinct from p_expected then raise exception 'Payment choice changed';end if;
 if choice->>'request_id' is not null then
  select * into strict existing from public.payment_requests where id=(choice->>'request_id')::uuid;
  if existing.id is distinct from p_request and existing.request_key is distinct from p_key then raise exception 'Payment choice changed';end if;
  if existing.request_note is distinct from btrim(p_message) then raise exception 'Payment choice changed';end if;
 elsif p_request is not null then raise exception 'Payment choice changed';end if;
 r:=public.roomlet_payment_reserve(p_order,'receipt',p_purpose,null,null,p_key);
 if (r->>'request_key')::uuid=p_key and not (r->>'ux_prepared')::boolean and (r->>'attempts')::int=0 then
  update public.payment_requests set request_note=btrim(p_message),notify_request=p_send,ux_prepared=true where id=(r->>'id')::uuid returning to_jsonb(payment_requests) into r;
 end if;
 return r;
end $$;
revoke all on function public.roomlet_payment_prepare(uuid,text,text,integer,text,uuid,boolean,bigint,uuid) from public,anon,authenticated;
grant execute on function public.roomlet_payment_prepare(uuid,text,text,integer,text,uuid,boolean,bigint,uuid) to authenticated;

alter table roomlet_private.chat_notices drop constraint chat_notices_state_check;
alter table roomlet_private.chat_notices add constraint chat_notices_state_check check(state in ('queued','sending','sent','failed','uncertain','superseded'));
create or replace function roomlet_private.claim_notice() returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;n roomlet_private.chat_notices;r public.payment_requests;i int;begin
 for i in 1..20 loop
  result:=roomlet_private.claim_notice_before_payment_ux();if result is null then return null;end if;
  select * into n from roomlet_private.chat_notices where id=(result->>'id')::uuid;
  if n.payment_payload is null then return result;end if;
  select * into r from public.payment_requests where id=n.payment_request_id;
  if n.payment_payload->>'event'='request' and r.state<>'pending' then
   update roomlet_private.chat_notices set state='superseded' where id=n.id;
  else
   return result||jsonb_build_object('payment_payload',n.payment_payload,'payment_audience',case when n.recipient_id is null then 'team' else 'buyer' end,'payment_url',case when r.state='pending' then r.confirmation_url else null end);
  end if;
 end loop;return null;
end $$;
-- Keep plain-text fallback meaningful during the deployment transition; new server uses shared HTML templates.
do $$declare body text;begin
 body:=pg_get_functiondef('roomlet_private.payment_notice(uuid,text)'::regprocedure);
 body:=replace(body,'''Платёжное уведомление''', $replacement$case when p_event='canceled' then 'Платёж отменён' when r.kind='refund' then 'Возврат подтверждён' when p_event='request' then 'Запрос оплаты' else 'Оплата получена' end||E'\n'||o.public_number||' · '||(payload->>'title')||E'\nСумма: '||(r.amount_minor/100.0)::text||E' ₽\nТестовая оплата · реальные деньги не списываются.'$replacement$);execute body;
 body:=pg_get_functiondef('public.roomlet_custom_action(uuid,text,integer,jsonb,uuid)'::regprocedure);
 if position('ceil(q.price_minor/2.0)' in body)=0 then raise exception 'Conversion definition changed';end if;
 body:=replace(body,'ceil(q.price_minor/2.0)', 'ceil(q.price_minor*(snap->>''custom_percent'')::numeric/100)');execute body;
end $$;
-- Sandbox lifecycle events do not become operational tasks/notifications. Conversation linking is unchanged.
create function roomlet_private.filter_sandbox_project_notices() returns trigger language plpgsql security definer set search_path='' as $$begin
 if new.payment_request_id is null and exists(select 1 from public.custom_requests where id=new.project_id and payment_sandbox) then return null;end if;return new;
end $$;
create trigger filter_sandbox_project_notices before insert on roomlet_private.chat_notices for each row execute function roomlet_private.filter_sandbox_project_notices();
revoke all on function roomlet_private.filter_sandbox_project_notices() from public,anon,authenticated;
commit;
