begin;
-- Preserve the first release's unscoped history, but never route it again.
alter table public.conversations drop constraint conversations_telegram_chat_id_key;
alter table public.conversations alter column telegram_chat_id drop not null;
alter table public.conversations add column customer_id uuid references public.profiles,
 add column order_id uuid unique references public.orders,
 add column project_id uuid unique references public.custom_requests,
 add column context_title text not null default 'Переписка без заказа (архив)';
alter table public.conversation_messages add column attachment jsonb,
 add column source_thread_id bigint;
alter table roomlet_private.chat_config add column topics_enabled boolean not null default false;
create table roomlet_private.telegram_topics (
 id uuid primary key default gen_random_uuid(), conversation_id uuid references public.conversations,
 group_id bigint not null check(group_id<0), thread_id bigint check(thread_id>1),
 title text not null, state text not null default 'queued' check(state in ('queued','creating','ready','failed','uncertain')),
 unique(group_id,conversation_id),unique(group_id,thread_id)
);
create unique index telegram_notifications_topic on roomlet_private.telegram_topics(group_id) where conversation_id is null;
create table roomlet_private.chat_contexts (
 telegram_id bigint primary key, conversation_id uuid references public.conversations,
 selected_update bigint not null, expires_at timestamptz not null
);
create table roomlet_private.chat_notices (
 id uuid primary key default gen_random_uuid(), event_key text unique not null, order_id uuid references public.orders,
 project_id uuid references public.custom_requests, body text not null,
 state text not null default 'queued' check(state in ('queued','sending','sent','failed','uncertain')),
 created_at timestamptz not null default now()
);
alter table roomlet_private.telegram_topics enable row level security;
alter table roomlet_private.chat_contexts enable row level security;
alter table roomlet_private.chat_notices enable row level security;
revoke all on roomlet_private.telegram_topics,roomlet_private.chat_contexts,roomlet_private.chat_notices from public,anon,authenticated;

create function roomlet_private.telegram_identity(p_sender bigint) returns uuid language sql stable security definer set search_path='' as $$
 select i.user_id from auth.identities i join auth.users u on u.id=i.user_id
 where i.provider='custom:roomlet-telegram' and i.provider_id='tg:'||p_sender and (u.banned_until is null or u.banned_until<now())
$$;
create function roomlet_private.context_owner(p_conversation uuid,p_customer uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.conversations c where c.id=p_conversation and c.customer_id=p_customer
 and ((c.order_id is not null and exists(select 1 from public.orders o where o.id=c.order_id and o.customer_id=p_customer))
 or (c.order_id is null and exists(select 1 from public.custom_requests r where r.id=c.project_id and r.customer_id=p_customer))))
$$;
create function roomlet_private.ensure_conversation(p_order uuid,p_project uuid default null) returns uuid language plpgsql security definer set search_path='' as $$
declare cid uuid; customer uuid; project uuid:=p_project; title text; who text;
begin
 perform pg_advisory_xact_lock(6141043);
 if p_order is not null then select id into project from public.custom_requests where order_id=p_order;end if;
 if project is not null then
  select customer_id,'Проект · '||left(brief,65) into customer,title from public.custom_requests where id=project;
  select id into cid from public.conversations where project_id=project;
 else
  select customer_id,'Заказ № '||number into customer,title from public.orders where id=p_order;
 end if;
 if customer is null then return null;end if;
 select coalesce(nullif(display_name,''),'Покупатель') into who from public.profiles where id=customer;
 if p_order is not null then select 'Заказ № '||number into title from public.orders where id=p_order;end if;
 if cid is null then
  insert into public.conversations(customer_id,order_id,project_id,display_name,context_title,needs_reply)
  values(customer,p_order,project,who,title,false) on conflict(order_id) do update set context_title=excluded.context_title returning id into cid;
 elsif p_order is not null then
  update public.conversations set order_id=p_order,context_title=title where id=cid;
 end if;
 return cid;
end $$;
create function roomlet_private.chat_entity_event() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='orders' then
  perform roomlet_private.ensure_conversation(new.id);
 else
  perform roomlet_private.ensure_conversation(new.order_id,new.id);
  if tg_op='INSERT' then
   insert into roomlet_private.chat_notices(event_key,project_id,body) values('project:'||new.id,new.id,'Новая индивидуальная заявка') on conflict do nothing;
  elsif new is distinct from old then
   insert into roomlet_private.chat_notices(event_key,project_id,body) values('project-change:'||new.id||':'||new.updated_at::text||':'||new.status||':'||coalesce(new.order_id::text,''),new.id,
    case when new.order_id is not null then 'Проект преобразован в заказ' when new.status='accepted' then 'Условия проекта согласованы' when new.status='review' then 'Новое предложение по проекту' else 'Состояние проекта изменилось' end) on conflict do nothing;
  end if;
 end if;
 return new;
end $$;
-- Deferred until conversion has linked the project: no second order conversation/topic.
create constraint trigger chat_order_created after insert on public.orders deferrable initially deferred for each row execute function roomlet_private.chat_entity_event();
create trigger chat_project_changed after insert or update on public.custom_requests for each row execute function roomlet_private.chat_entity_event();
create function roomlet_private.chat_order_event() returns trigger language plpgsql security definer set search_path='' as $$
declare label text;
begin
 label:=case new.kind when 'requested' then 'Новый заказ' when 'manual_created' then 'Новый заказ' when 'confirm' then 'Условия заказа подтверждены'
 when 'payment' then 'Оплата заказа изменена' when 'start' then 'Изготовление начато' when 'ready' then 'Заказ готов'
 when 'complete' then 'Заказ передан покупателю' when 'cancel' then 'Заказ отменён' when 'reservation_expired' then 'Истёк срок ожидания оплаты' when 'assign' then 'Изменён ответственный' end;
 if label is not null then insert into roomlet_private.chat_notices(event_key,order_id,body) values('order-event:'||new.id,new.order_id,label) on conflict do nothing;end if;
 return new;
end $$;
create trigger chat_order_changed after insert on public.order_events for each row execute function roomlet_private.chat_order_event();

create or replace function roomlet_private.chat_status() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('enabled',enabled and topics_enabled,'bot_username',case when enabled and topics_enabled then bot_username else '' end) from roomlet_private.chat_config where id=1
$$;
create or replace function roomlet_private.chat_settings() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform roomlet_private.require_permission('customers');
 return (select jsonb_build_object('enabled',enabled and topics_enabled,'group_name',group_name,'group_id',case when roomlet_private.has_permission('settings') then group_id::text end,'verified_at',verified_at,
 'notification_thread',(select thread_id::text from roomlet_private.telegram_topics where group_id=c.group_id and conversation_id is null),
 'topic_errors',(select count(*) from roomlet_private.telegram_topics where group_id=c.group_id and state in ('failed','uncertain','creating')))
 from roomlet_private.chat_config c where id=1);
end $$;
create function roomlet_private.configure_topics(p_actor uuid,p_group bigint,p_name text,p_bot text,p_notifications bigint) returns void language plpgsql security definer set search_path='' as $$
begin
 if p_notifications is not null and p_notifications<=1 then raise exception 'General cannot be used';end if;
 perform roomlet_private.configure_chat(p_actor,p_group,p_name,p_bot,true);
 if exists(select 1 from roomlet_private.telegram_topics where group_id=p_group and thread_id=p_notifications and conversation_id is not null) then raise exception 'Discussion topic cannot receive notifications';end if;
 insert into roomlet_private.telegram_topics(group_id,thread_id,title,state) values(p_group,p_notifications,'Уведомления',case when p_notifications is null then 'queued' else 'ready' end)
 on conflict(group_id) where conversation_id is null do update set thread_id=coalesce(excluded.thread_id,telegram_topics.thread_id),state=case when excluded.thread_id is not null then 'ready' else telegram_topics.state end;
 update roomlet_private.chat_config set topics_enabled=true where id=1;
end $$;

-- One atomic claim for each external operation. Unknown outcomes are never retried automatically.
create function roomlet_private.claim_topic() returns jsonb language plpgsql security definer set search_path='' as $$
declare cfg roomlet_private.chat_config;t roomlet_private.telegram_topics;
begin
 select * into cfg from roomlet_private.chat_config where id=1 for share;
 if not cfg.enabled or not cfg.topics_enabled then return null;end if;
 insert into roomlet_private.telegram_topics(conversation_id,group_id,title)
 select id,cfg.group_id,left(context_title||' · '||display_name,128) from public.conversations where order_id is not null or project_id is not null on conflict(group_id,conversation_id) do nothing;
 select * into t from roomlet_private.telegram_topics where group_id=cfg.group_id and state='queued' order by conversation_id nulls first,id for update skip locked limit 1;
 if not found then return null;end if;
 update roomlet_private.telegram_topics set state='creating' where id=t.id;
 return jsonb_build_object('id',t.id,'group_id',t.group_id,'title',t.title);
end $$;
create function roomlet_private.finish_topic(p_id uuid,p_status text,p_thread bigint) returns void language plpgsql security definer set search_path='' as $$
begin
 if p_status not in ('ready','failed','uncertain') or p_status='ready' and (p_thread is null or p_thread<=1) then raise exception 'Invalid topic receipt';end if;
 update roomlet_private.telegram_topics set state=p_status,thread_id=p_thread where id=p_id and state='creating';
end $$;
create function roomlet_private.claim_notice() returns jsonb language plpgsql security definer set search_path='' as $$
declare cfg roomlet_private.chat_config;n roomlet_private.chat_notices;tid bigint;title text;
begin
 select * into cfg from roomlet_private.chat_config where id=1 for share;
 if not cfg.enabled or not cfg.topics_enabled then return null;end if;
 select thread_id into tid from roomlet_private.telegram_topics where group_id=cfg.group_id and conversation_id is null and state='ready';
 if tid is null then return null;end if;
 select * into n from roomlet_private.chat_notices where state='queued' order by created_at,id for update skip locked limit 1;
 if not found then return null;end if;
 if n.order_id is not null then select 'Заказ № '||number into title from public.orders where id=n.order_id;else select 'Проект · '||left(brief,120) into title from public.custom_requests where id=n.project_id;end if;
 update roomlet_private.chat_notices set state='sending' where id=n.id;
 return jsonb_build_object('id',n.id,'chat_id',cfg.group_id,'thread_id',tid,'text',n.body||E'\n'||title,'order_id',n.order_id,'project_id',n.project_id);
end $$;
create function roomlet_private.finish_notice(p_id uuid,p_status text) returns void language plpgsql security definer set search_path='' as $$
begin
 if p_status not in ('sent','failed','uncertain') then raise exception 'Invalid receipt';end if;
 update roomlet_private.chat_notices set state=p_status where id=p_id and state='sending';
end $$;

create function roomlet_private.chat_choices(p_sender bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=roomlet_private.telegram_identity(p_sender);
begin
 if actor is null then return jsonb_build_object('linked',false,'items','[]'::jsonb);end if;
 -- Backfill existing orders only when their authenticated buyer explicitly requests their list.
 perform roomlet_private.ensure_conversation(o.id) from public.orders o where o.customer_id=actor;
 perform roomlet_private.ensure_conversation(r.order_id,r.id) from public.custom_requests r where r.customer_id=actor;
 return jsonb_build_object('linked',true,'items',coalesce((select jsonb_agg(x) from (select id,context_title title,order_id,project_id from public.conversations where customer_id=actor and (order_id is not null or project_id is not null) order by updated_at desc limit 50)x),'[]'::jsonb));
end $$;
create function roomlet_private.select_context(p_sender bigint,p_conversation uuid,p_update bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=roomlet_private.telegram_identity(p_sender);c public.conversations;
begin
 perform pg_advisory_xact_lock(p_sender);
 if p_conversation is not null then
  if actor is null or not roomlet_private.context_owner(p_conversation,actor) then raise exception 'Context access required' using errcode='42501';end if;
  select * into c from public.conversations where id=p_conversation;
 end if;
 insert into roomlet_private.chat_contexts values(p_sender,p_conversation,p_update,now()+interval '2 hours') on conflict(telegram_id) do update
 set conversation_id=excluded.conversation_id,selected_update=excluded.selected_update,expires_at=excluded.expires_at where chat_contexts.selected_update<excluded.selected_update;
 if not found then return null;end if;
 if p_conversation is not null then update public.conversations set telegram_chat_id=p_sender where id=p_conversation;end if;
 return jsonb_build_object('title',c.context_title);
end $$;
create function roomlet_private.chat_link(p_order uuid,p_project uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare customer uuid;cid uuid;
begin
 if not roomlet_private.active_login_session() then raise exception 'Active session required';end if;
 if p_order is not null then select customer_id into customer from public.orders where id=p_order;else select customer_id into customer from public.custom_requests where id=p_project;end if;
 if customer is null or customer<>auth.uid() and not roomlet_private.has_permission('customers') then raise exception 'Context access required' using errcode='42501';end if;
 cid:=roomlet_private.ensure_conversation(p_order,p_project);return cid;
end $$;
-- Old callers cannot send unscoped messages during a rolling deployment.
create or replace function roomlet_private.ingest_chat(p_update bigint,p_chat bigint,p_sender bigint,p_message bigint,p_reply bigint,p_name text,p_body text) returns uuid language sql security definer set search_path='' as $$select null::uuid$$;
create function roomlet_private.ingest_context_message(p_update bigint,p_chat bigint,p_sender bigint,p_message bigint,p_reply bigint,p_thread bigint,p_body text,p_attachment jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare cfg roomlet_private.chat_config;actor uuid;conv uuid;mid uuid;target bigint;dir text;c public.conversations;
begin
 select * into cfg from roomlet_private.chat_config where id=1 for share;
 if not cfg.enabled or not cfg.topics_enabled then return null;end if;
 if p_update is null or p_update<0 or p_sender is null or p_sender<=0 or p_message is null or p_message<=0 or length(btrim(p_body)) not between 1 and 3500 then raise exception 'Invalid message';end if;
 if p_attachment is not null and (jsonb_typeof(p_attachment)<>'object' or p_attachment->>'kind' not in ('photo','document','video','audio','voice','animation') or length(p_attachment->>'file_id') not between 1 and 512) then raise exception 'Invalid attachment';end if;
 perform pg_advisory_xact_lock(p_sender);perform pg_advisory_xact_lock(p_update);
 select id into mid from public.conversation_messages where update_id=p_update or (source_chat_id=p_chat and source_message_id=p_message);
 if found then return mid;end if;
 actor:=roomlet_private.telegram_identity(p_sender);
 if actor is null then return null;end if;
 if p_chat>0 and p_chat=p_sender then
  select conversation_id into conv from roomlet_private.chat_contexts where telegram_id=p_sender and expires_at>now() and selected_update<p_update;
  if conv is null or not roomlet_private.context_owner(conv,actor) then return null;end if;
  update roomlet_private.chat_contexts set selected_update=p_update,expires_at=now()+interval '2 hours' where telegram_id=p_sender;
  update public.conversations set telegram_chat_id=p_sender where id=conv;
  dir:='incoming';target:=cfg.group_id;actor:=null;
 elsif p_chat=cfg.group_id and p_thread>1 and p_reply>0 then
  if not exists(select 1 from public.profiles where id=actor and (role in ('owner','admin') or role='maker' and 'customers'=any(maker_permissions))) then return null;end if;
  select m.conversation_id into conv from public.conversation_messages m join roomlet_private.telegram_topics t on t.conversation_id=m.conversation_id
  where m.direction='incoming' and m.target_chat_id=p_chat and m.delivered_message_id=p_reply and m.delivery='sent' and t.group_id=p_chat and t.thread_id=p_thread and t.state='ready';
  if conv is null then return null;end if;
  select * into c from public.conversations where id=conv;
  if c.telegram_chat_id is null or not roomlet_private.context_owner(conv,roomlet_private.telegram_identity(c.telegram_chat_id)) then return null;end if;
  target:=c.telegram_chat_id;dir:='outgoing';
 else return null;end if;
 insert into public.conversation_messages(conversation_id,direction,body,attachment,actor_id,update_id,source_chat_id,source_message_id,source_thread_id,target_chat_id)
 values(conv,dir,btrim(p_body),p_attachment,actor,p_update,p_chat,p_message,p_thread,target) returning id into mid;
 update public.conversations set last_text=btrim(p_body),updated_at=now(),needs_reply=case when dir='incoming' then true else needs_reply end where id=conv;
 return mid;
end $$;
create or replace function roomlet_private.queue_chat_reply(p_conversation uuid,p_body text,p_key uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare c public.conversations;previous public.conversation_messages;mid uuid;
begin
 perform roomlet_private.require_permission('customers');
 if not (public.roomlet_chat_status()->>'enabled')::boolean then raise exception 'Chat disconnected';end if;
 if p_key is null or length(btrim(p_body)) not between 1 and 3500 then raise exception 'Invalid message';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_key::text,0));
 select * into previous from public.conversation_messages where client_key=p_key;
 if found then if previous.actor_id<>auth.uid() or previous.conversation_id<>p_conversation or previous.body<>btrim(p_body) then raise exception 'Idempotency conflict';end if;return previous.id;end if;
 select * into c from public.conversations where id=p_conversation for update;
 if c.telegram_chat_id is null or not roomlet_private.context_owner(c.id,roomlet_private.telegram_identity(c.telegram_chat_id)) then raise exception 'Customer must select this discussion in Telegram';end if;
 insert into public.conversation_messages(conversation_id,direction,body,actor_id,client_key,target_chat_id) values(c.id,'outgoing',btrim(p_body),auth.uid(),p_key,c.telegram_chat_id) returning id into mid;return mid;
end $$;
create or replace function roomlet_private.claim_chat_delivery(p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.conversation_messages;cfg roomlet_private.chat_config;c public.conversations;tid bigint;
begin
 select * into cfg from roomlet_private.chat_config where id=1 for share;
 if not cfg.enabled or not cfg.topics_enabled then return null;end if;
 select * into m from public.conversation_messages where id=p_id for update;
 if not found or m.delivery<>'queued' then return null;end if;
 select * into c from public.conversations where id=m.conversation_id;
 if c.telegram_chat_id is null or not roomlet_private.context_owner(c.id,roomlet_private.telegram_identity(c.telegram_chat_id)) then return null;end if;
 if m.actor_id is not null and not exists(select 1 from public.profiles p join auth.users u on u.id=p.id where p.id=m.actor_id and (p.role in ('owner','admin') or p.role='maker' and 'customers'=any(p.maker_permissions)) and (u.banned_until is null or u.banned_until<now())) then return null;end if;
 if m.direction='incoming' then
  if m.target_chat_id<>cfg.group_id then return null;end if;
  select thread_id into tid from roomlet_private.telegram_topics where conversation_id=c.id and group_id=cfg.group_id and state='ready';
  if tid is null then return null;end if;
 elsif m.target_chat_id<>c.telegram_chat_id then return null;end if;
 update public.conversation_messages set delivery='sending' where id=m.id;
 return jsonb_build_object('chat_id',m.target_chat_id,'thread_id',tid,'attachment',m.attachment,'conversation_id',c.id,
 'text',case when m.attachment is not null then m.body when m.direction='incoming' then c.display_name||E'\n\n'||m.body else c.context_title||E'\n\n'||m.body end);
end $$;
create function roomlet_private.pending_chat_messages() returns setof uuid language sql security definer set search_path='' as $$
 select m.id from public.conversation_messages m join public.conversations c on c.id=m.conversation_id where m.delivery='queued' and (c.order_id is not null or c.project_id is not null) order by m.created_at limit 30
$$;

-- Public wrappers are invokers; all service operations have explicit grants.
do $$declare signature text;name text;args text;result text;begin
 for name,args,result in select * from (values
 ('configure_topics','p_actor uuid,p_group bigint,p_name text,p_bot text,p_notifications bigint','void'),
 ('claim_topic','','jsonb'),('finish_topic','p_id uuid,p_status text,p_thread bigint','void'),
 ('claim_notice','','jsonb'),('finish_notice','p_id uuid,p_status text','void'),
 ('chat_choices','p_sender bigint','jsonb'),('select_context','p_sender bigint,p_conversation uuid,p_update bigint','jsonb'),
 ('ingest_context_message','p_update bigint,p_chat bigint,p_sender bigint,p_message bigint,p_reply bigint,p_thread bigint,p_body text,p_attachment jsonb','uuid'),
 ('pending_chat_messages','','setof uuid')
 ) as f(n,a,r) loop
  execute format('create function public.roomlet_%I(%s) returns %s language sql security invoker set search_path='''' as $fn$select * from roomlet_private.%I(%s)$fn$',name,args,result,name,(select coalesce(string_agg(split_part(btrim(a),' ',1),','),'') from unnest(string_to_array(args,',')) a));
  select p.oid::regprocedure::text into signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='roomlet_'||name;
  execute 'revoke all on function '||signature||' from public,anon,authenticated';execute 'grant execute on function '||signature||' to service_role';
 end loop;
 for signature in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='roomlet_private' and p.proname in ('telegram_identity','context_owner','ensure_conversation','chat_entity_event','chat_order_event','configure_topics','claim_topic','finish_topic','claim_notice','finish_notice','chat_choices','select_context','chat_link','ingest_context_message','pending_chat_messages') loop
  execute 'revoke all on function '||signature||' from public,anon,authenticated';execute 'grant execute on function '||signature||' to service_role';
 end loop;
end $$;
create function public.roomlet_chat_link(p_order uuid,p_project uuid) returns uuid language sql security invoker set search_path='' as $$select roomlet_private.chat_link(p_order,p_project)$$;
revoke all on function public.roomlet_chat_link(uuid,uuid) from public,anon,authenticated;
grant execute on function public.roomlet_chat_link(uuid,uuid),roomlet_private.chat_link(uuid,uuid) to authenticated;
-- Record why a production reservation was released without changing expiry rules.
alter table public.production_allocations add column released_reason text check(released_reason in ('payment_timeout','reservation_timeout'));
do $$declare body text;begin
 body:=pg_get_functiondef('roomlet_private.expire_production()'::regprocedure);
 if position('set state=''released'',updated_at=now()' in body)=0 then raise exception 'Production expiry changed; review migration';end if;
 body:=replace(body,'set state=''released'',updated_at=now()', 'set state=''released'',released_reason=case when o.payment_due_at is not null and a.expires_at=o.payment_due_at and o.payment_due_at<=now() then ''payment_timeout'' else ''reservation_timeout'' end,updated_at=now()');
 execute body;
end $$;
commit;
