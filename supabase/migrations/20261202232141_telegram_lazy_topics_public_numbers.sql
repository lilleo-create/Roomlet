begin;
-- Numbers are assigned by the existing order sequence and a separate project sequence.
-- UUIDs, relationships, and authorization remain unchanged.
create sequence public.roomlet_project_number;
alter table public.custom_requests add column number bigint not null default nextval('public.roomlet_project_number');
alter sequence public.roomlet_project_number owned by public.custom_requests.number;
create unique index custom_requests_number on public.custom_requests(number);
alter table public.orders add column public_number text generated always as ('RL-'||lpad(number::text,greatest(5,length(number::text)),'0')) stored;
alter table public.custom_requests add column public_number text generated always as ('RP-'||lpad(number::text,greatest(5,length(number::text)),'0')) stored;
create function roomlet_private.keep_public_number() returns trigger language plpgsql set search_path='' as $$begin
 if new.number is distinct from old.number then raise exception 'Public number is immutable' using errcode='23514';end if;return new;
end $$;
create trigger immutable_order_number before update of number on public.orders for each row execute function roomlet_private.keep_public_number();
create trigger immutable_project_number before update of number on public.custom_requests for each row execute function roomlet_private.keep_public_number();
revoke all on function roomlet_private.keep_public_number() from public,anon,authenticated;

alter table public.conversations add column topic_requested boolean not null default false;
update public.conversations c set topic_requested=true where (order_id is not null or project_id is not null) and exists(select 1 from public.conversation_messages m where m.conversation_id=c.id);
alter table public.conversation_messages add column recovery_attempts integer not null default 0;
alter table roomlet_private.telegram_topics add column synced_title text not null default '',add column operation_title text;
alter table roomlet_private.telegram_topics drop constraint telegram_topics_state_check;
alter table roomlet_private.telegram_topics add constraint telegram_topics_state_check check(state in ('queued','creating','ready','failed','uncertain','missing'));
update roomlet_private.telegram_topics set synced_title=title;
update roomlet_private.chat_contexts set expires_at='infinity';

create function roomlet_private.context_title(p_order uuid,p_project uuid) returns text language sql stable security definer set search_path='' as $$
 select case when p_order is not null then (select o.public_number||' · '||coalesce((select string_agg(i.title_snapshot,', ' order by i.created_at,i.id) from public.order_items i where i.order_id=o.id),'Заказ') from public.orders o where o.id=p_order)
 else (select r.public_number||' · '||left(regexp_replace(r.brief,E'[\n\r]+',' ','g'),80) from public.custom_requests r where r.id=p_project) end
$$;
revoke all on function roomlet_private.context_title(uuid,uuid) from public,anon,authenticated;
create or replace function roomlet_private.ensure_conversation(p_order uuid,p_project uuid default null) returns uuid language plpgsql security definer set search_path='' as $$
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
 title:=roomlet_private.context_title(p_order,project);
 if cid is null then
  insert into public.conversations(customer_id,order_id,project_id,display_name,context_title,needs_reply)
  values(customer,p_order,project,who,title,false) on conflict(order_id) do update set context_title=excluded.context_title returning id into cid;
 else
  update public.conversations set order_id=p_order,context_title=title where id=cid;
 end if;
 return cid;
end $$;
update public.conversations set context_title=roomlet_private.context_title(order_id,project_id) where order_id is not null or project_id is not null;
create or replace function roomlet_private.claim_topic() returns jsonb language plpgsql security definer set search_path='' as $$
declare cfg roomlet_private.chat_config;t roomlet_private.telegram_topics;
begin
 select * into cfg from roomlet_private.chat_config where id=1 for share;
 if not cfg.enabled or not cfg.topics_enabled then return null;end if;
 -- Browsing/choosing a context cannot enqueue a topic.
 insert into roomlet_private.telegram_topics(conversation_id,group_id,title)
 select id,cfg.group_id,left(roomlet_private.context_title(order_id,project_id),128) from public.conversations where topic_requested
 on conflict(group_id,conversation_id) do update set title=excluded.title,state=case when telegram_topics.state='missing' then 'queued' else telegram_topics.state end;
 update roomlet_private.telegram_topics tt set title=left(roomlet_private.context_title(c.order_id,c.project_id),128)
 from public.conversations c where tt.conversation_id=c.id and tt.group_id=cfg.group_id and tt.state='ready';
 select * into t from roomlet_private.telegram_topics where group_id=cfg.group_id and
 (state='queued' or state='ready' and conversation_id is not null and title<>synced_title) order by conversation_id nulls first,id for update skip locked limit 1;
 if not found then return null;end if;
 update roomlet_private.telegram_topics set state='creating',operation_title=t.title where id=t.id;
 return jsonb_build_object('id',t.id,'group_id',t.group_id,'title',t.title,'thread_id',t.thread_id,'operation',case when t.thread_id is null then 'create' else 'rename' end);
end $$;
create or replace function roomlet_private.finish_topic(p_id uuid,p_status text,p_thread bigint) returns void language plpgsql security definer set search_path='' as $$
begin
 if p_status not in ('ready','failed','uncertain','missing') or p_status='ready' and (p_thread is null or p_thread<=1) then raise exception 'Invalid topic receipt';end if;
 update roomlet_private.telegram_topics t set
 state=case when p_status='missing' and (conversation_id is null or exists(select 1 from public.conversations c where c.id=t.conversation_id and c.topic_requested)) then 'queued' else p_status end,
 thread_id=case when p_status='missing' then null else coalesce(p_thread,t.thread_id) end,
 synced_title=case when p_status='ready' then coalesce(operation_title,title) else synced_title end
 where id=p_id and state='creating';
end $$;
create or replace function roomlet_private.select_context(p_sender bigint,p_conversation uuid,p_update bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=roomlet_private.telegram_identity(p_sender);c public.conversations;
begin
 perform pg_advisory_xact_lock(p_sender);
 if p_conversation is not null then
  if actor is null or not roomlet_private.context_owner(p_conversation,actor) then raise exception 'Context access required' using errcode='42501';end if;
  select * into c from public.conversations where id=p_conversation;
 end if;
 insert into roomlet_private.chat_contexts values(p_sender,p_conversation,p_update,'infinity'::timestamptz) on conflict(telegram_id) do update
 set conversation_id=excluded.conversation_id,selected_update=excluded.selected_update,expires_at=excluded.expires_at where chat_contexts.selected_update<excluded.selected_update;
 if not found then return null;end if;
 if p_conversation is not null then update public.conversations set telegram_chat_id=p_sender where id=p_conversation;end if;
 return jsonb_build_object('title',c.context_title);
end $$;
create or replace function roomlet_private.ingest_context_message(p_update bigint,p_chat bigint,p_sender bigint,p_message bigint,p_reply bigint,p_thread bigint,p_body text,p_attachment jsonb) returns uuid language plpgsql security definer set search_path='' as $$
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
  select conversation_id into conv from roomlet_private.chat_contexts where telegram_id=p_sender and selected_update<p_update;
  if conv is null or not roomlet_private.context_owner(conv,actor) then return null;end if;
  update roomlet_private.chat_contexts set selected_update=p_update,expires_at='infinity'::timestamptz where telegram_id=p_sender;
  update public.conversations set telegram_chat_id=p_sender,topic_requested=true where id=conv;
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
 update public.conversations set topic_requested=true where id=c.id;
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
 return jsonb_build_object('chat_id',m.target_chat_id,'thread_id',tid,'attachment',m.attachment,'conversation_id',c.id,'needs_context',not exists(select 1 from roomlet_private.chat_contexts x where x.telegram_id=c.telegram_chat_id and x.conversation_id=c.id),
 'text',case when m.attachment is not null then m.body when m.direction='incoming' then c.display_name||E'\n\n'||m.body else c.context_title||E'\n\n'||m.body end);
end $$;
create function roomlet_private.begin_discussion(p_conversation uuid) returns void language plpgsql security definer set search_path='' as $$
declare c public.conversations;tg bigint;
begin
 perform roomlet_private.require_permission('customers');
 if not (public.roomlet_chat_status()->>'enabled')::boolean then raise exception 'Chat disconnected';end if;
 select * into c from public.conversations where id=p_conversation for update;
 if c.customer_id is null or not roomlet_private.context_owner(c.id,c.customer_id) then raise exception 'Customer required';end if;
 select substring(i.provider_id from 4)::bigint into tg from auth.identities i where i.user_id=c.customer_id and i.provider='custom:roomlet-telegram' and i.provider_id ~ '^tg:[1-9][0-9]{0,15}$';
 if tg is null or roomlet_private.telegram_identity(tg) is distinct from c.customer_id then raise exception 'Telegram identity required';end if;
 update public.conversations set telegram_chat_id=tg,topic_requested=true where id=c.id;
end $$;
create function roomlet_private.recover_chat_delivery(p_id uuid,p_thread bigint) returns boolean language plpgsql security definer set search_path='' as $$
declare m public.conversation_messages;
begin
 select * into m from public.conversation_messages where id=p_id for update;
 if not found or m.delivery<>'sending' or m.direction<>'incoming' or p_thread<=1 then return false;end if;
 if m.recovery_attempts>=3 then update public.conversation_messages set delivery='failed' where id=m.id;return false;end if;
 update roomlet_private.telegram_topics set state='queued',thread_id=null,synced_title='' where conversation_id=m.conversation_id and group_id=m.target_chat_id and thread_id=p_thread and state='ready';
 update public.conversation_messages set delivery='queued',recovery_attempts=recovery_attempts+1 where id=m.id;
 return true;
end $$;
create function roomlet_private.resolve_chat_context(p_sender bigint,p_kind text,p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=roomlet_private.telegram_identity(p_sender);cid uuid;c public.conversations;
begin
 if actor is null then return null;end if;
 if p_kind='order' and exists(select 1 from public.orders where id=p_id and customer_id=actor) then cid:=roomlet_private.ensure_conversation(p_id);
 elsif p_kind='project' and exists(select 1 from public.custom_requests where id=p_id and customer_id=actor) then select roomlet_private.ensure_conversation(order_id,id) into cid from public.custom_requests where id=p_id;
 elsif p_kind='context' and roomlet_private.context_owner(p_id,actor) then cid:=p_id;
 else return null;end if;
 select * into c from public.conversations where id=cid;
 return jsonb_build_object('id',c.id,'title',roomlet_private.context_title(c.order_id,c.project_id),'order_id',c.order_id,'project_id',c.project_id);
end $$;
create or replace function roomlet_private.chat_choices(p_sender bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=roomlet_private.telegram_identity(p_sender);
begin
 if actor is null then return jsonb_build_object('linked',false,'items','[]'::jsonb);end if;
 return jsonb_build_object('linked',true,'items',coalesce((select jsonb_agg(x) from (
 select o.id,'order' kind,roomlet_private.context_title(o.id,null) title,o.created_at,
 case when o.status in ('cancelled','delivered') then 1 else 0 end closed from public.orders o where o.customer_id=actor
 union all select r.id,'project',roomlet_private.context_title(null,r.id),r.created_at,case when r.status in ('cancelled','declined') then 1 else 0 end from public.custom_requests r where r.customer_id=actor and r.order_id is null
 order by closed,created_at desc limit 3)x),'[]'::jsonb));
end $$;
create or replace function roomlet_private.claim_notice() returns jsonb language plpgsql security definer set search_path='' as $$
declare cfg roomlet_private.chat_config;n roomlet_private.chat_notices;tid bigint;title text;
begin
 select * into cfg from roomlet_private.chat_config where id=1 for share;
 if not cfg.enabled or not cfg.topics_enabled then return null;end if;
 select thread_id into tid from roomlet_private.telegram_topics where group_id=cfg.group_id and conversation_id is null and state='ready';
 if tid is null then return null;end if;
 select * into n from roomlet_private.chat_notices where state='queued' order by created_at,id for update skip locked limit 1;
 if not found then return null;end if;
 title:=roomlet_private.context_title(n.order_id,n.project_id);
 update roomlet_private.chat_notices set state='sending' where id=n.id;
 return jsonb_build_object('id',n.id,'chat_id',cfg.group_id,'thread_id',tid,'text',n.body||E'\n'||title,'order_id',n.order_id,'project_id',n.project_id);
end $$;
create or replace function public.roomlet_search_orders(p_search text default '',p_filter text default '',p_page integer default 1) returns jsonb language plpgsql security definer set search_path='' as $$
declare rows jsonb;total int;today date;page int;
begin
 perform roomlet_private.require_permission('orders');
 if p_search is null or length(p_search)>100 or p_filter is null or p_filter not in ('','active','completed','requested','confirmed','in_progress','ready','delivered','cancelled','review','overdue','payment') or p_page is null or p_page<1 or p_page>100000 then raise exception 'Invalid order search' using errcode='22023';end if;
 select (now() at time zone timezone)::date into today from public.workshop_settings where id=1;
 with matches as (select o.* from public.orders o where roomlet_private.manage_order(o.id)
 and (p_search='' or position(lower(btrim(p_search)) in lower(o.public_number||' '||o.number::text||' '||coalesce(o.contact->>'name','')||' '||coalesce(o.contact->>'phone','')||' '||coalesce(o.contact->>'email','')))>0 or exists(select 1 from public.order_items i where i.order_id=o.id and position(lower(btrim(p_search)) in lower(i.title_snapshot))>0))
 and case p_filter when '' then true when 'active' then o.status not in ('delivered','cancelled') when 'completed' then o.status in ('delivered','cancelled') when 'review' then o.needs_review and o.status not in ('delivered','cancelled') when 'overdue' then o.ready_date<today and o.status in ('confirmed','in_progress','ready') when 'payment' then o.status='confirmed' and o.payment_status in ('unpaid','partial') else o.status=p_filter end)
 select count(*) into total from matches;
 page:=least(p_page,greatest(1,ceil(total/25.0)::int));
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]') into rows from (
 select o.*,(select string_agg(i.title_snapshot,', ' order by i.created_at) from public.order_items i where i.order_id=o.id) as item_titles from public.orders o where roomlet_private.manage_order(o.id)
 and (p_search='' or position(lower(btrim(p_search)) in lower(o.public_number||' '||o.number::text||' '||coalesce(o.contact->>'name','')||' '||coalesce(o.contact->>'phone','')||' '||coalesce(o.contact->>'email','')))>0 or exists(select 1 from public.order_items i where i.order_id=o.id and position(lower(btrim(p_search)) in lower(i.title_snapshot))>0))
 and case p_filter when '' then true when 'active' then o.status not in ('delivered','cancelled') when 'completed' then o.status in ('delivered','cancelled') when 'review' then o.needs_review and o.status not in ('delivered','cancelled') when 'overdue' then o.ready_date<today and o.status in ('confirmed','in_progress','ready') when 'payment' then o.status='confirmed' and o.payment_status in ('unpaid','partial') else o.status=p_filter end
 order by o.created_at desc,o.id limit 25 offset (page-1)*25) x;
 return jsonb_build_object('orders',rows,'total',total,'page',page,'pages',greatest(1,ceil(total/25.0)::int));
end $$;
create function public.roomlet_begin_discussion(p_conversation uuid) returns void language sql security invoker set search_path='' as $$select roomlet_private.begin_discussion(p_conversation)$$;
create function public.roomlet_recover_chat_delivery(p_id uuid,p_thread bigint) returns boolean language sql security invoker set search_path='' as $$select roomlet_private.recover_chat_delivery(p_id,p_thread)$$;
create function public.roomlet_resolve_chat_context(p_sender bigint,p_kind text,p_id uuid) returns jsonb language sql security invoker set search_path='' as $$select roomlet_private.resolve_chat_context(p_sender,p_kind,p_id)$$;
revoke all on function public.roomlet_begin_discussion(uuid),roomlet_private.begin_discussion(uuid),public.roomlet_recover_chat_delivery(uuid,bigint),roomlet_private.recover_chat_delivery(uuid,bigint),public.roomlet_resolve_chat_context(bigint,text,uuid),roomlet_private.resolve_chat_context(bigint,text,uuid) from public,anon,authenticated;
grant execute on function public.roomlet_begin_discussion(uuid),roomlet_private.begin_discussion(uuid) to authenticated;
grant execute on function public.roomlet_recover_chat_delivery(uuid,bigint),roomlet_private.recover_chat_delivery(uuid,bigint),public.roomlet_resolve_chat_context(bigint,text,uuid),roomlet_private.resolve_chat_context(bigint,text,uuid) to service_role;
notify pgrst,'reload schema';
commit;
