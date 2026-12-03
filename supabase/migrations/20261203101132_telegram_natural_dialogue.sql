begin;
-- Its manager guard takes a row lock. PostgREST must not run this RPC in a READ ONLY transaction.
alter function public.roomlet_product_cost(uuid) volatile;
-- Presentation is not the selected sending context. Never rewrite message bodies/history.
alter table roomlet_private.chat_contexts add column displayed_conversation uuid references public.conversations,
 add column displayed_actor uuid references public.profiles, add column displayed_title text,
 add column display_version bigint not null default 0;
alter table public.conversation_messages add column presentation_version bigint, add column delivered_at timestamptz, add column claimed_at timestamptz;
create index chat_delivery_recipient on public.conversation_messages(target_chat_id,created_at,id) where delivery in ('queued','sending');

alter function roomlet_private.claim_chat_delivery(uuid) rename to claim_chat_delivery_base;
create function roomlet_private.claim_chat_delivery(p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.conversation_messages;c public.conversations;x roomlet_private.chat_contexts;payload jsonb;prefix text:='';name text;changed boolean;
begin
 select * into m from public.conversation_messages where id=p_id;
 if not found or m.delivery<>'queued' then return null;end if;
 if m.direction='outgoing' then
  perform pg_advisory_xact_lock(m.target_chat_id);
  -- A crashed worker must not block all later messages. Its delivery is unknown, never retried.
  update public.conversation_messages set delivery='uncertain' where target_chat_id=m.target_chat_id and direction='outgoing' and delivery='sending' and coalesce(claimed_at,created_at)<clock_timestamp()-interval '45 seconds';
  if found then update roomlet_private.chat_contexts set displayed_conversation=null,displayed_actor=null,displayed_title=null,display_version=display_version+1 where telegram_id=m.target_chat_id;end if;
  -- Serialize actual sends across workers/webhooks, not only claims of the same UUID.
  if exists(select 1 from public.conversation_messages where target_chat_id=m.target_chat_id and direction='outgoing' and delivery='sending') then return null;end if;
  if exists(select 1 from public.conversation_messages where target_chat_id=m.target_chat_id and direction='outgoing' and delivery='queued' and (created_at,id)<(m.created_at,m.id)) then return null;end if;
 end if;
 payload:=roomlet_private.claim_chat_delivery_base(p_id);
 if payload is null then return null;end if;
 update public.conversation_messages set claimed_at=clock_timestamp() where id=p_id;
 if m.direction='incoming' then return payload;end if;
 select * into c from public.conversations where id=m.conversation_id;
 insert into roomlet_private.chat_contexts(telegram_id,conversation_id,selected_update,expires_at) values(m.target_chat_id,null,-1,'infinity') on conflict do nothing;
 select * into x from roomlet_private.chat_contexts where telegram_id=m.target_chat_id for update;
 changed:=x.displayed_conversation is distinct from c.id or x.displayed_title is distinct from c.context_title;
 if changed then prefix:=c.context_title||E'\n\n';end if;
 if x.displayed_actor is distinct from m.actor_id then
  select coalesce(nullif(btrim(display_name),''),'Мастер') into name from public.profiles where id=m.actor_id;
  prefix:=prefix||coalesce(name,'Мастер')||E' · Мастер Roomlet\n';
 end if;
 update public.conversation_messages set presentation_version=x.display_version where id=p_id;
 return payload||jsonb_build_object('text',prefix||m.body,'show_context',changed,'order_id',c.order_id);
end $$;

alter function roomlet_private.finish_chat_delivery(uuid,text,bigint) rename to finish_chat_delivery_base;
create function roomlet_private.finish_chat_delivery(p_id uuid,p_status text,p_message bigint) returns void language plpgsql security definer set search_path='' as $$
declare m public.conversation_messages;
begin
 select * into m from public.conversation_messages where id=p_id for update;
 if not found or m.delivery<>'sending' then return;end if;
 perform roomlet_private.finish_chat_delivery_base(p_id,p_status,p_message);
 if p_status='sent' then update public.conversation_messages set delivered_at=clock_timestamp() where id=p_id;end if;
 if m.direction='outgoing' and p_status in ('sent','uncertain') then
  update roomlet_private.chat_contexts set displayed_conversation=case when p_status='sent' then m.conversation_id end,
   displayed_actor=case when p_status='sent' then m.actor_id end,
   displayed_title=case when p_status='sent' then (select context_title from public.conversations where id=m.conversation_id) end,
   display_version=display_version+1
  where telegram_id=m.target_chat_id and display_version=m.presentation_version;
 end if;
end $$;

create function roomlet_private.note_chat_context(p_sender bigint,p_conversation uuid,p_update bigint) returns void language plpgsql security definer set search_path='' as $$
begin
 if p_conversation is not null and not roomlet_private.context_owner(p_conversation,roomlet_private.telegram_identity(p_sender)) then return;end if;
 update roomlet_private.chat_contexts set displayed_conversation=p_conversation,
 displayed_title=(select context_title from public.conversations where id=p_conversation),display_version=display_version+1
 where telegram_id=p_sender and selected_update=p_update;
end $$;

-- One round trip for ingest + ownership checks + delivery claim; the same guarded functions remain authoritative.
create function roomlet_private.receive_chat(p_update bigint,p_chat bigint,p_sender bigint,p_message bigint,p_reply bigint,p_thread bigint,p_body text,p_attachment jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare mid uuid;m public.conversation_messages;payload jsonb;
begin
 mid:=roomlet_private.ingest_context_message(p_update,p_chat,p_sender,p_message,p_reply,p_thread,p_body,p_attachment);
 if mid is null then return jsonb_build_object('needs_identity',p_chat=p_sender and p_reply is null and roomlet_private.inquiry_intent(p_sender,p_update) and roomlet_private.telegram_identity(p_sender) is null);end if;
 select * into m from public.conversation_messages where id=mid;
 payload:=roomlet_private.claim_chat_delivery(mid);
 return jsonb_build_object('id',mid,'payload',payload,'starts_project',m.starts_project,'update_id',m.update_id,'delivery',m.delivery,
 'needs_topic',m.direction='incoming' and m.delivery='queued' and not exists(select 1 from roomlet_private.telegram_topics where conversation_id=m.conversation_id and state='ready'));
end $$;

create function roomlet_private.retry_chat(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 perform roomlet_private.require_permission('customers');
 -- Only a definitive rejection can be retried. Uncertain delivery must be reconciled, never duplicated.
 update public.conversation_messages m set delivery='queued',recovery_attempts=0 where id=p_id and delivery='failed'
 and exists(select 1 from public.conversations c where c.id=m.conversation_id and (c.order_id is not null or c.project_id is not null));
 if not found then raise exception 'Retry unavailable';end if;
end $$;

do $$declare name text;args text;result text;begin
 for name,args,result in select * from (values
 ('note_chat_context','p_sender bigint,p_conversation uuid,p_update bigint','void'),
 ('receive_chat','p_update bigint,p_chat bigint,p_sender bigint,p_message bigint,p_reply bigint,p_thread bigint,p_body text,p_attachment jsonb','jsonb'),
 ('retry_chat','p_id uuid','void')) v loop
 execute format('create function public.roomlet_%s(%s) returns %s language sql security invoker set search_path='''' as $f$select roomlet_private.%s(%s)$f$',name,args,result,name,(select string_agg(split_part(btrim(a),' ',1),',') from unnest(string_to_array(args,',')) a));
 end loop;
end $$;
revoke all on function roomlet_private.claim_chat_delivery(uuid),roomlet_private.finish_chat_delivery(uuid,text,bigint),roomlet_private.note_chat_context(bigint,uuid,bigint),roomlet_private.receive_chat(bigint,bigint,bigint,bigint,bigint,bigint,text,jsonb),roomlet_private.retry_chat(uuid),public.roomlet_note_chat_context(bigint,uuid,bigint),public.roomlet_receive_chat(bigint,bigint,bigint,bigint,bigint,bigint,text,jsonb),public.roomlet_retry_chat(uuid) from public,anon,authenticated;
grant execute on function roomlet_private.claim_chat_delivery(uuid),roomlet_private.finish_chat_delivery(uuid,text,bigint),roomlet_private.note_chat_context(bigint,uuid,bigint),roomlet_private.receive_chat(bigint,bigint,bigint,bigint,bigint,bigint,text,jsonb),public.roomlet_note_chat_context(bigint,uuid,bigint),public.roomlet_receive_chat(bigint,bigint,bigint,bigint,bigint,bigint,text,jsonb) to service_role;
grant execute on function roomlet_private.retry_chat(uuid),public.roomlet_retry_chat(uuid) to authenticated;
create or replace function roomlet_private.pending_chat_messages() returns setof uuid language sql stable security definer set search_path='' as $$
 select m.id from public.conversation_messages m join public.conversations c on c.id=m.conversation_id where m.delivery='queued' and (c.order_id is not null or c.project_id is not null) order by m.created_at,m.id limit 30
$$;
commit;
