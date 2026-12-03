begin;
-- Change presentation only. Claims, ownership checks, original bodies and Reply IDs stay intact.
create or replace function roomlet_private.claim_chat_delivery(p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.conversation_messages;c public.conversations;x roomlet_private.chat_contexts;payload jsonb;changed boolean;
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
 changed:=(x.displayed_conversation is distinct from c.id or x.displayed_title is distinct from c.context_title) and (x.displayed_conversation is not null or x.conversation_id is distinct from c.id);
 update public.conversation_messages set presentation_version=x.display_version where id=p_id;
 return payload||jsonb_build_object('text',case when m.attachment->'has_caption'='false'::jsonb then '' else m.body end,'show_context',changed,'context_title',c.context_title,'order_id',c.order_id);
end $$;

commit;
