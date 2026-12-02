begin;
create table roomlet_private.chat_config(
 id int primary key check(id=1), enabled boolean not null default false,
 group_id bigint check(group_id<0), group_name text not null default '', bot_username text not null default '',
 verified_at timestamptz, updated_by uuid references auth.users(id)
);
insert into roomlet_private.chat_config(id) values(1);
alter table roomlet_private.chat_config enable row level security;
revoke all on roomlet_private.chat_config from public,anon,authenticated;

create table public.conversations(
 id uuid primary key default gen_random_uuid(), telegram_chat_id bigint not null unique check(telegram_chat_id>0),
 display_name text not null check(length(display_name)<=100), last_text text not null default '',
 updated_at timestamptz not null default now(), needs_reply boolean not null default true
);
create table public.conversation_messages(
 id uuid primary key default gen_random_uuid(), conversation_id uuid not null references public.conversations(id),
 direction text not null check(direction in ('incoming','outgoing')), body text not null check(length(body) between 1 and 3500),
 created_at timestamptz not null default now(), actor_id uuid references auth.users(id),
 update_id bigint unique, client_key uuid unique, source_chat_id bigint, source_message_id bigint,
 target_chat_id bigint not null, delivered_message_id bigint,
 delivery text not null default 'queued' check(delivery in ('queued','sending','sent','failed','uncertain')),
 unique(source_chat_id,source_message_id)
);
create index conversation_message_history on public.conversation_messages(conversation_id,created_at,id);
create index conversation_list on public.conversations(updated_at desc);
alter table public.conversations enable row level security;
alter table public.conversation_messages enable row level security;
revoke all on public.conversations,public.conversation_messages from public,anon,authenticated;
grant select on public.conversations,public.conversation_messages to authenticated;
create policy conversations_staff on public.conversations for select to authenticated using(roomlet_private.has_permission('customers'));
create policy conversation_messages_staff on public.conversation_messages for select to authenticated using(roomlet_private.has_permission('customers'));

create function roomlet_private.chat_status() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('enabled',enabled,'bot_username',case when enabled then bot_username else '' end) from roomlet_private.chat_config where id=1
$$;
create function roomlet_private.chat_settings() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform roomlet_private.require_permission('customers');
 return (select jsonb_build_object('enabled',enabled,'group_name',group_name,'group_id',case when roomlet_private.has_permission('settings') then group_id::text end,'verified_at',verified_at) from roomlet_private.chat_config where id=1);
end $$;
-- Only the server may record a successful live Bot API verification.
create function roomlet_private.configure_chat(p_actor uuid,p_group bigint,p_name text,p_bot text,p_enabled boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 perform p.id from public.profiles p join auth.users u on u.id=p.id where p.id=p_actor and p.role in ('owner','admin') and (u.banned_until is null or u.banned_until<now()) for share of p;
 if not found then raise exception 'Manager required' using errcode='42501';end if;
 if p_enabled and (p_group is null or p_group>=0 or length(p_name)>100 or p_bot!~'^[A-Za-z0-9_]{5,32}$') then raise exception 'Invalid group';end if;
 update roomlet_private.chat_config set enabled=p_enabled,group_id=case when p_enabled then p_group else group_id end,
 group_name=case when p_enabled then p_name else group_name end,bot_username=case when p_enabled then p_bot else bot_username end,
 verified_at=case when p_enabled then now() else verified_at end,updated_by=p_actor where id=1;
end $$;

create function roomlet_private.ingest_chat(p_update bigint,p_chat bigint,p_sender bigint,p_message bigint,p_reply bigint,p_name text,p_body text) returns uuid language plpgsql security definer set search_path='' as $$
declare cfg roomlet_private.chat_config; conv uuid; actor uuid; mid uuid; target bigint; dir text;
begin
 select * into cfg from roomlet_private.chat_config where id=1 for share;
 if not cfg.enabled then return null;end if;
 if p_update<0 or p_sender<=0 or p_message<=0 or length(btrim(p_body)) not between 1 and 3500 or length(p_name)>100 then raise exception 'Invalid message';end if;
 perform pg_advisory_xact_lock(p_update);
 select id into mid from public.conversation_messages where update_id=p_update or (source_chat_id=p_chat and source_message_id=p_message);
 if found then return (select case when delivery='queued' then id end from public.conversation_messages where id=mid);end if;
 if p_chat>0 and p_chat=p_sender then
   insert into public.conversations(telegram_chat_id,display_name) values(p_chat,p_name) on conflict(telegram_chat_id) do update set display_name=excluded.display_name returning id into conv;
   dir:='incoming';target:=cfg.group_id;
 elsif p_chat=cfg.group_id and p_reply>0 then
   select p.id into actor from auth.identities i join public.profiles p on p.id=i.user_id join auth.users u on u.id=p.id
   where i.provider='custom:roomlet-telegram' and i.provider_id='tg:'||p_sender and (p.role in ('owner','admin') or p.role='maker' and 'customers'=any(p.maker_permissions)) and (u.banned_until is null or u.banned_until<now());
   if actor is null then return null;end if;
   select m.conversation_id,c.telegram_chat_id into conv,target from public.conversation_messages m join public.conversations c on c.id=m.conversation_id
   where m.direction='incoming' and m.target_chat_id=p_chat and m.delivered_message_id=p_reply and m.delivery='sent';
   if conv is null then return null;end if;
   dir:='outgoing';
 else return null;end if;
 insert into public.conversation_messages(conversation_id,direction,body,actor_id,update_id,source_chat_id,source_message_id,target_chat_id)
 values(conv,dir,btrim(p_body),actor,p_update,p_chat,p_message,target) returning id into mid;
 update public.conversations set last_text=btrim(p_body),updated_at=now(),needs_reply=case when dir='incoming' then true else needs_reply end where id=conv;
 return mid;
end $$;

create function roomlet_private.queue_chat_reply(p_conversation uuid,p_body text,p_key uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare c public.conversations; previous public.conversation_messages; mid uuid;
begin
 perform roomlet_private.require_permission('customers');
 if not (select enabled from roomlet_private.chat_config where id=1) then raise exception 'Chat disconnected';end if;
 if p_key is null or length(btrim(p_body)) not between 1 and 3500 then raise exception 'Invalid message';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_key::text,0));
 select * into previous from public.conversation_messages where client_key=p_key;
 if found then
   if previous.actor_id<>auth.uid() or previous.conversation_id<>p_conversation or previous.body<>btrim(p_body) then raise exception 'Idempotency conflict';end if;
   return previous.id;
 end if;
 select * into c from public.conversations where id=p_conversation for update;
 if not found then raise exception 'Conversation unavailable';end if;
 insert into public.conversation_messages(conversation_id,direction,body,actor_id,client_key,target_chat_id) values(c.id,'outgoing',btrim(p_body),auth.uid(),p_key,c.telegram_chat_id) returning id into mid;
 return mid;
end $$;

create function roomlet_private.claim_chat_delivery(p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.conversation_messages; cfg roomlet_private.chat_config; name text;
begin
 select * into cfg from roomlet_private.chat_config where id=1 for share;
 if not cfg.enabled then return null;end if;
 update public.conversation_messages set delivery='sending' where id=p_id and delivery='queued'
 and (direction='outgoing' or target_chat_id=cfg.group_id) and (actor_id is null or exists(select 1 from public.profiles p join auth.users u on u.id=p.id where p.id=actor_id and (p.role in ('owner','admin') or p.role='maker' and 'customers'=any(p.maker_permissions)) and (u.banned_until is null or u.banned_until<now()))) returning * into m;
 if not found then return null;end if;
 select display_name into name from public.conversations where id=m.conversation_id;
 return jsonb_build_object('chat_id',m.target_chat_id,'text',case when m.direction='incoming' then name||E'\n\n'||m.body||E'\n\nОтветьте на это сообщение, чтобы написать покупателю.' else m.body end);
end $$;
create function roomlet_private.finish_chat_delivery(p_id uuid,p_status text,p_message bigint) returns void language plpgsql security definer set search_path='' as $$
declare m public.conversation_messages;
begin
 if p_status not in ('sent','failed','uncertain') or (p_status='sent' and (p_message is null or p_message<=0)) then raise exception 'Invalid receipt';end if;
 update public.conversation_messages set delivery=p_status,delivered_message_id=p_message where id=p_id and delivery='sending' returning * into m;
 if found and m.direction='outgoing' and p_status='sent' then
   update public.conversations set needs_reply=exists(select 1 from public.conversation_messages where conversation_id=m.conversation_id and direction='incoming' and created_at>m.created_at),
   last_text=case when updated_at<=m.created_at then m.body else last_text end,updated_at=greatest(updated_at,m.created_at) where id=m.conversation_id;
 end if;
end $$;

create function public.roomlet_chat_status() returns jsonb language sql security invoker set search_path='' as $$select roomlet_private.chat_status()$$;
create function public.roomlet_chat_settings() returns jsonb language sql security invoker set search_path='' as $$select roomlet_private.chat_settings()$$;
create function public.roomlet_configure_chat(p_actor uuid,p_group bigint,p_name text,p_bot text,p_enabled boolean) returns void language sql security invoker set search_path='' as $$select roomlet_private.configure_chat(p_actor,p_group,p_name,p_bot,p_enabled)$$;
create function public.roomlet_ingest_chat(p_update bigint,p_chat bigint,p_sender bigint,p_message bigint,p_reply bigint,p_name text,p_body text) returns uuid language sql security invoker set search_path='' as $$select roomlet_private.ingest_chat(p_update,p_chat,p_sender,p_message,p_reply,p_name,p_body)$$;
create function public.roomlet_queue_chat_reply(p_conversation uuid,p_body text,p_key uuid) returns uuid language sql security invoker set search_path='' as $$select roomlet_private.queue_chat_reply(p_conversation,p_body,p_key)$$;
create function public.roomlet_claim_chat_delivery(p_id uuid) returns jsonb language sql security invoker set search_path='' as $$select roomlet_private.claim_chat_delivery(p_id)$$;
create function public.roomlet_finish_chat_delivery(p_id uuid,p_status text,p_message bigint) returns void language sql security invoker set search_path='' as $$select roomlet_private.finish_chat_delivery(p_id,p_status,p_message)$$;

revoke all on function roomlet_private.chat_status() from public,anon,authenticated;
grant execute on function roomlet_private.chat_status() to anon,authenticated,service_role;

revoke all on function public.roomlet_chat_status() from public,anon,authenticated;
grant execute on function public.roomlet_chat_status() to anon,authenticated,service_role;

revoke all on function roomlet_private.chat_settings() from public,anon,authenticated;
grant execute on function roomlet_private.chat_settings() to authenticated;

revoke all on function public.roomlet_chat_settings() from public,anon,authenticated;
grant execute on function public.roomlet_chat_settings() to authenticated;

revoke all on function roomlet_private.configure_chat(uuid,bigint,text,text,boolean) from public,anon,authenticated;
grant execute on function roomlet_private.configure_chat(uuid,bigint,text,text,boolean) to service_role;

revoke all on function public.roomlet_configure_chat(uuid,bigint,text,text,boolean) from public,anon,authenticated;
grant execute on function public.roomlet_configure_chat(uuid,bigint,text,text,boolean) to service_role;

revoke all on function roomlet_private.ingest_chat(bigint,bigint,bigint,bigint,bigint,text,text) from public,anon,authenticated;
grant execute on function roomlet_private.ingest_chat(bigint,bigint,bigint,bigint,bigint,text,text) to service_role;

revoke all on function public.roomlet_ingest_chat(bigint,bigint,bigint,bigint,bigint,text,text) from public,anon,authenticated;
grant execute on function public.roomlet_ingest_chat(bigint,bigint,bigint,bigint,bigint,text,text) to service_role;

revoke all on function roomlet_private.queue_chat_reply(uuid,text,uuid) from public,anon,authenticated;
grant execute on function roomlet_private.queue_chat_reply(uuid,text,uuid) to authenticated;

revoke all on function public.roomlet_queue_chat_reply(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.roomlet_queue_chat_reply(uuid,text,uuid) to authenticated;

revoke all on function roomlet_private.claim_chat_delivery(uuid) from public,anon,authenticated;
grant execute on function roomlet_private.claim_chat_delivery(uuid) to service_role;

revoke all on function public.roomlet_claim_chat_delivery(uuid) from public,anon,authenticated;
grant execute on function public.roomlet_claim_chat_delivery(uuid) to service_role;

revoke all on function roomlet_private.finish_chat_delivery(uuid,text,bigint) from public,anon,authenticated;
grant execute on function roomlet_private.finish_chat_delivery(uuid,text,bigint) to service_role;

revoke all on function public.roomlet_finish_chat_delivery(uuid,text,bigint) from public,anon,authenticated;
grant execute on function public.roomlet_finish_chat_delivery(uuid,text,bigint) to service_role;
grant usage on schema roomlet_private to service_role;
commit;
