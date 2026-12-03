begin;

-- One topic delivery for each confirmed Studio reply. The original conversation
-- message remains the source for text, author identity and the buyer receipt.
create table roomlet_private.chat_mirrors (
  message_id uuid primary key references public.conversation_messages(id) on delete cascade,
  group_id bigint not null check (group_id<0),
  author_name text not null,
  created_at timestamptz not null default clock_timestamp(),
  state text not null check (state in ('waiting','queued','sending','sent','failed','uncertain')),
  claimed_at timestamptz,
  thread_id bigint check (thread_id>1),
  delivered_message_id bigint check (delivered_message_id>0),
  recovery_attempts smallint not null default 0,
  check ((state='sent')=(delivered_message_id is not null)),
  check (state not in ('sending','sent') or thread_id is not null)
);
alter table roomlet_private.chat_mirrors enable row level security;
revoke all on roomlet_private.chat_mirrors from public,anon,authenticated;
create index chat_mirrors_pending on roomlet_private.chat_mirrors(group_id,created_at,message_id) where state in ('queued','sending');
create unique index chat_mirrors_receipt on roomlet_private.chat_mirrors(group_id,delivered_message_id) where state='sent';

create function roomlet_private.enqueue_studio_mirror() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into roomlet_private.chat_mirrors(message_id,group_id,author_name,created_at,state)
  select new.id,cfg.group_id,left(coalesce(nullif(btrim(regexp_replace(p.display_name,'\s+',' ','g')),''),'Мастер'),100),
    new.created_at,'waiting'
  from roomlet_private.chat_config cfg join public.profiles p on p.id=new.actor_id
  where cfg.id=1 and cfg.enabled and cfg.topics_enabled and cfg.group_id<0
  on conflict (message_id) do nothing;
  return new;
end $$;
create trigger queue_studio_mirror after insert on public.conversation_messages
for each row when (new.direction='outgoing' and new.client_key is not null and new.source_chat_id is null
  and new.actor_id is not null and new.target_chat_id>0)
execute function roomlet_private.enqueue_studio_mirror();

create function roomlet_private.release_studio_mirror() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update roomlet_private.chat_mirrors set state='queued' where message_id=new.id and state='waiting';
  return new;
end $$;
create trigger release_studio_mirror after update of delivery on public.conversation_messages
for each row when (old.delivery is distinct from new.delivery and new.delivery='sent' and new.delivered_message_id>0
  and new.direction='outgoing' and new.client_key is not null and new.source_chat_id is null)
execute function roomlet_private.release_studio_mirror();

-- Historical DMs do not identify their original group. Only recover those with an
-- existing ready topic in the currently connected group. Pending ones still
-- require a later buyer receipt, just like new messages.
insert into roomlet_private.chat_mirrors(message_id,group_id,author_name,created_at,state)
select m.id,t.group_id,left(coalesce(nullif(btrim(regexp_replace(p.display_name,'\s+',' ','g')),''),'Мастер'),100),
  m.created_at,case when m.delivery='sent' then 'queued' else 'waiting' end
from public.conversation_messages m
join public.profiles p on p.id=m.actor_id
join roomlet_private.telegram_topics t on t.conversation_id=m.conversation_id and t.state='ready' and t.thread_id>1
join roomlet_private.chat_config cfg on cfg.id=1 and cfg.enabled and cfg.topics_enabled and cfg.group_id=t.group_id
where (m.delivery='sent' and m.delivered_message_id>0 or m.delivery in ('queued','sending','failed'))
  and m.direction='outgoing' and m.client_key is not null and m.source_chat_id is null and m.target_chat_id>0
on conflict (message_id) do nothing;

create function roomlet_private.claim_chat_mirror() returns jsonb
language plpgsql security definer set search_path='' as $$
declare cfg roomlet_private.chat_config; item record;
begin
  select * into cfg from roomlet_private.chat_config where id=1 for share;
  if not cfg.enabled or not cfg.topics_enabled then return null;end if;

  update roomlet_private.chat_mirrors set state='uncertain'
  where group_id=cfg.group_id and state='sending' and claimed_at<clock_timestamp()-interval '1 minute';

  select mirror.message_id,mirror.author_name,t.thread_id,m.body,m.attachment into item
  from roomlet_private.chat_mirrors mirror
  join public.conversation_messages m on m.id=mirror.message_id
  join public.conversations c on c.id=m.conversation_id
  join public.profiles p on p.id=m.actor_id
  join auth.users u on u.id=p.id
  join roomlet_private.telegram_topics t on t.conversation_id=c.id and t.group_id=mirror.group_id
  where mirror.state='queued' and m.delivery='sent' and mirror.group_id=cfg.group_id and t.state='ready' and t.thread_id>1
    and (p.role in ('owner','admin') or p.role='maker' and 'customers'=any(p.maker_permissions))
    and (u.banned_until is null or u.banned_until<now())
    and c.telegram_chat_id=m.target_chat_id
    and roomlet_private.context_owner(c.id,roomlet_private.telegram_identity(m.target_chat_id))
    and not exists (
      select 1 from roomlet_private.chat_mirrors pending
      join public.conversation_messages original on original.id=pending.message_id
      where pending.group_id=mirror.group_id and pending.state='sending' and original.conversation_id=c.id
    )
  order by mirror.created_at,mirror.message_id limit 1 for update of mirror,t skip locked;
  if not found then return null;end if;

  update roomlet_private.chat_mirrors set state='sending',thread_id=item.thread_id,claimed_at=clock_timestamp()
  where message_id=item.message_id;
  return jsonb_build_object('id',item.message_id,'chat_id',cfg.group_id,'thread_id',item.thread_id,
    'text',item.author_name||' · Studio'||case when item.attachment->>'has_caption'='false' then '' else E'\n\n'||item.body end)
    || case when item.attachment is null then '{}'::jsonb else jsonb_build_object('attachment',item.attachment) end;
end $$;

create function roomlet_private.finish_chat_mirror(p_id uuid,p_status text,p_message bigint) returns void
language plpgsql security definer set search_path='' as $$
declare mirror roomlet_private.chat_mirrors;
begin
  if p_status not in ('sent','failed','uncertain','missing') or p_status is null
    or (p_status='sent' and (p_message is null or p_message<=0))
    or (p_status<>'sent' and p_message is not null) then raise exception 'Invalid mirror receipt';end if;
  select * into mirror from roomlet_private.chat_mirrors where message_id=p_id for update;
  if not found or mirror.state<>'sending' then return;end if;
  if p_status='missing' and mirror.recovery_attempts<3 then
    -- Telegram explicitly rejected this target. Recover only the topic that was used.
    update roomlet_private.telegram_topics t set state='queued',thread_id=null,synced_title=''
    from public.conversation_messages m where m.id=p_id and t.conversation_id=m.conversation_id
      and t.group_id=mirror.group_id and t.thread_id=mirror.thread_id and t.state='ready';
    update roomlet_private.chat_mirrors set state='queued',thread_id=null,claimed_at=null,
      recovery_attempts=recovery_attempts+1 where message_id=p_id;
  else
    update roomlet_private.chat_mirrors set state=case when p_status='missing' then 'failed' else p_status end,
      delivered_message_id=p_message where message_id=p_id;
  end if;
end $$;
create function public.roomlet_claim_chat_mirror() returns jsonb
language sql security invoker set search_path='' as $$select roomlet_private.claim_chat_mirror()$$;
create function public.roomlet_finish_chat_mirror(p_id uuid,p_status text,p_message bigint) returns void
language sql security invoker set search_path='' as $$select roomlet_private.finish_chat_mirror(p_id,p_status,p_message)$$;

-- Accept a proven mirror receipt as an additional Reply anchor, after the same
-- workspace, linked staff and permissions checks. Never match it in buyer DMs.
do $$
declare definition text:=pg_get_functiondef('roomlet_private.ingest_context_message(bigint,bigint,bigint,bigint,bigint,bigint,text,jsonb)'::regprocedure);
  anchor text:=$match$and t.group_id=p_chat and t.thread_id=p_thread and t.state='ready';$match$;
begin
  if position(anchor in definition)=0 then raise exception 'Unexpected group Reply definition';end if;
  execute replace(definition,anchor,anchor||$replace$
  if conv is null then
   select original.conversation_id into conv
   from roomlet_private.chat_mirrors mirror
   join public.conversation_messages original on original.id=mirror.message_id
   join roomlet_private.telegram_topics t on t.conversation_id=original.conversation_id and t.group_id=mirror.group_id
   where mirror.group_id=p_chat and mirror.thread_id=p_thread and mirror.delivered_message_id=p_reply
     and mirror.state='sent' and t.thread_id=p_thread and t.state='ready';
  end if;$replace$);
end $$;

-- A reminder is a new notice for an existing verified payment, with its own
-- delivery state. It cannot reserve an amount or create a provider payment.
alter table roomlet_private.chat_notices
  add column reminder_key uuid, add column reminder_claimed_at timestamptz, add column payment_link text;
create index payment_reminders_recent on roomlet_private.chat_notices(payment_request_id,created_at desc)
where reminder_key is not null;
-- Older delivery receipts did not record the URL. Keep it unknown even when
-- that payment still has a current link. New notices record it at dispatch.

create function roomlet_private.current_payment_link(r public.payment_requests) returns boolean
language sql volatile set search_path='' as $$
  select r.kind='receipt' and r.state='pending' and r.confirmation_url is not null and r.provider_id is not null
    and exists (
      select 1 from public.orders o where o.id=r.order_id and o.is_test and o.payment_sandbox
        and o.terms_version=r.terms_version and o.status in ('confirmed','in_progress','ready') and not o.needs_review
        and not roomlet_private.deposit_overdue(o)
        and (o.workflow_kind is null or o.workflow_kind='ready' or roomlet_private.proposal_payment(o,r.purpose))
    )
$$;

create function roomlet_private.payment_remind(p_actor uuid,p_order uuid,p_id uuid,p_key uuid,p_provider text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.payment_requests; n roomlet_private.chat_notices; event text; payload jsonb;
begin
  -- The server checks the acting session before verifying the payment with the provider.
  perform p.id from public.profiles p join auth.users u on u.id=p.id
  where p.id=p_actor and p.role='owner' and (u.banned_until is null or u.banned_until<now())
    and exists(select from public.orders o where o.id=p_order and o.customer_id=p_actor and o.is_test and o.payment_sandbox)
  for share of p;
  if not found then raise exception 'Test order access required' using errcode='42501';end if;
  if p_key is null then raise exception 'Reminder key required';end if;
  select * into strict r from public.payment_requests where id=p_id and order_id=p_order for update;
  event:='payment:'||p_id||':reminder:'||p_key;

  update roomlet_private.chat_notices set state='uncertain' where payment_request_id=p_id
    and reminder_key is not null and state='sending' and reminder_claimed_at<clock_timestamp()-interval '1 minute';
  select * into n from roomlet_private.chat_notices where event_key=event;
  if found then return jsonb_build_object('id',n.id,'state',n.state);end if;

  if not roomlet_private.current_payment_link(r) or r.provider_id is distinct from p_provider then
    return jsonb_build_object('state','unavailable');
  end if;
  select * into n from roomlet_private.chat_notices
  where event_key='payment:'||p_id||':request:buyer' and state='sent' and recipient_id=p_actor;
  if not found then return jsonb_build_object('state','request_not_sent');end if;
  if n.payment_link is null then return jsonb_build_object('state','original_link_unknown');end if;
  if n.payment_link is distinct from r.confirmation_url then return jsonb_build_object('state','link_changed');end if;

  if exists(select from roomlet_private.chat_notices where payment_request_id=p_id
    and reminder_key is not null and state='uncertain') then return jsonb_build_object('state','previous_uncertain');end if;
  if exists(select from roomlet_private.chat_notices where payment_request_id=p_id and reminder_key is not null
    and (state in ('queued','sending') or greatest(created_at,reminder_claimed_at)>clock_timestamp()-interval '1 hour'))
  then return jsonb_build_object('state','cooldown');end if;
  if not exists(select from roomlet_private.chat_config where id=1 and enabled) then
    return jsonb_build_object('state','telegram_unavailable');
  end if;

  payload:=roomlet_private.payment_message_data(r.order_id,r.stage,r.amount_minor,'request');
  insert into roomlet_private.chat_notices(event_key,order_id,body,recipient_id,payment_request_id,payment_payload,reminder_key,payment_link)
  values(event,r.order_id,'Напоминание об оплате '||(payload->>'number'),n.recipient_id,p_id,
    payload||jsonb_build_object('event','reminder'),p_key,r.confirmation_url) returning * into n;
  return jsonb_build_object('id',n.id,'state',n.state);
end $$;
create function public.roomlet_payment_remind(p_actor uuid,p_order uuid,p_id uuid,p_key uuid,p_provider text) returns jsonb
language sql security invoker set search_path='' as $$select roomlet_private.payment_remind(p_actor,p_order,p_id,p_key,p_provider)$$;

-- Validate copies against the same terms and amount gates without reserving or
-- reconciling an operation. Checking provider status is a separate action.
create function roomlet_private.payment_existing_link(p_order uuid,p_id uuid) returns text
language plpgsql security definer set search_path='' as $$
declare r public.payment_requests;
begin
  perform roomlet_private.payment_owner(p_order);
  select * into r from public.payment_requests where id=p_id and order_id=p_order;
  if not found or not roomlet_private.current_payment_link(r) then return null;end if;
  return r.confirmation_url;
end $$;
create function public.roomlet_payment_existing_link(p_order uuid,p_id uuid) returns text
language sql security invoker set search_path='' as $$select roomlet_private.payment_existing_link(p_order,p_id)$$;

do $$
declare definition text:=pg_get_functiondef('public.roomlet_payment_quote(uuid)'::regprocedure);
  anchor text:=$match$'confirmation_url',r.confirmation_url$match$;
begin
  if position(anchor in definition)=0 then raise exception 'Unexpected payment quote definition';end if;
  execute replace(definition,anchor,$replace$'confirmation_url',case when roomlet_private.current_payment_link(r) then r.confirmation_url end$replace$);
end $$;

create or replace function public.roomlet_payment_dispatch(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.payment_requests;
begin
  select * into strict r from public.payment_requests where id=p_id for update;
  perform roomlet_private.payment_owner(r.order_id);
  if not roomlet_private.current_payment_link(r) then raise exception 'Payment link unavailable';end if;
  update public.payment_requests set notify_request=true where id=p_id and not notify_request;
  perform roomlet_private.payment_notice(p_id,'request');
end $$;

create or replace function public.roomlet_payment_notices(p_order uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform roomlet_private.payment_owner(p_order);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id',n.id,'request_id',n.payment_request_id,'state',n.state,
      'request',n.event_key like '%:request:buyer','reminder',n.reminder_key is not null,
      'cooldown',n.reminder_key is not null and greatest(n.created_at,n.reminder_claimed_at)>clock_timestamp()-interval '1 hour',
      'reminder_link',case when n.event_key='payment:'||r.id||':request:buyer' and n.state='sent' then
        case when n.payment_link is null then 'unknown'
          when n.payment_link=r.confirmation_url then 'current' else 'changed' end end)
      order by n.created_at desc,n.id)
    from roomlet_private.chat_notices n join public.payment_requests r on r.id=n.payment_request_id
    where n.order_id=p_order and n.recipient_id=auth.uid()
  ),'[]');
end $$;

-- Claim still delegates to Stage C routing and its Telegram identity checks.
create or replace function roomlet_private.claim_notice() returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; n roomlet_private.chat_notices; r public.payment_requests; proposal jsonb; i int; payable boolean;
begin
  for i in 1..20 loop
    result:=roomlet_private.claim_notice_before_payment_ux();
    if result is null then return null;end if;
    select * into n from roomlet_private.chat_notices where id=(result->>'id')::uuid;
    if n.payment_payload is not null then
      select * into r from public.payment_requests where id=n.payment_request_id;
      payable:=n.payment_payload->>'event' in ('request','reminder');
      if payable then
        -- Telegram identity alone does not grant access to an owner-only payment.
        perform p.id from public.orders o join public.profiles p on p.id=o.customer_id
        join auth.users u on u.id=p.id
        where o.id=r.order_id and o.id=n.order_id and p.id=n.recipient_id and p.role='owner'
          and (u.banned_until is null or u.banned_until<now())
        for share of o,p;
        if not found or not coalesce(roomlet_private.current_payment_link(r),false) or
          n.reminder_key is not null and n.payment_link is distinct from r.confirmation_url
        then
          update roomlet_private.chat_notices set state='superseded' where id=n.id;
          continue;
        end if;
      end if;
      if n.reminder_key is not null then
        update roomlet_private.chat_notices set reminder_claimed_at=clock_timestamp() where id=n.id;
      elsif n.payment_payload->>'event'='request' then
        update roomlet_private.chat_notices set payment_link=r.confirmation_url where id=n.id;
      end if;
      return result||jsonb_build_object('payment_payload',n.payment_payload,
        'payment_audience',case when n.recipient_id is null then 'team' else 'buyer' end,
        'payment_url',case when payable then r.confirmation_url end);
    end if;

    if n.event_key like 'terms-offer:%' then
      select jsonb_build_object('order_id',q.order_id,'project_id',q.request_id,'price_minor',q.price_minor,
        'currency',q.currency,'ready_date',q.ready_date,'deposit_percent',q.deposit_percent,
        'title',left(roomlet_private.context_title(q.order_id,q.request_id),200))
      into proposal
      from public.custom_proposals q
      left join public.orders o on o.id=q.order_id
      left join public.custom_requests p on p.id=q.request_id
      where q.accepted_at is null and q.change_note is null and q.deposit_percent is not null
        and n.event_key='terms-offer:'||coalesce(q.order_id,q.request_id)||':'||q.version
        and (
          q.order_id=n.order_id and o.customer_id=n.recipient_id and o.proposal_state='offered' and o.proposal_version=q.version
          or q.request_id=n.project_id and p.customer_id=n.recipient_id and p.status='review' and p.order_id is null
            and not exists(select 1 from public.custom_proposals newer where newer.request_id=p.id and newer.version>q.version)
        );
      if proposal is null then
        update roomlet_private.chat_notices set state='superseded' where id=n.id;
        continue;
      end if;
      return result||jsonb_build_object('proposal_payload',proposal);
    end if;
    return result;
  end loop;
  return null;
end $$;

revoke all on function roomlet_private.enqueue_studio_mirror(),roomlet_private.release_studio_mirror(),roomlet_private.claim_chat_mirror(),
  roomlet_private.finish_chat_mirror(uuid,text,bigint),public.roomlet_claim_chat_mirror(),public.roomlet_finish_chat_mirror(uuid,text,bigint),
  roomlet_private.current_payment_link(public.payment_requests),roomlet_private.payment_remind(uuid,uuid,uuid,uuid,text),
  public.roomlet_payment_remind(uuid,uuid,uuid,uuid,text),roomlet_private.payment_existing_link(uuid,uuid),
  public.roomlet_payment_existing_link(uuid,uuid) from public,anon,authenticated;
grant execute on function roomlet_private.claim_chat_mirror(),roomlet_private.finish_chat_mirror(uuid,text,bigint),
  public.roomlet_claim_chat_mirror(),public.roomlet_finish_chat_mirror(uuid,text,bigint),
  roomlet_private.payment_remind(uuid,uuid,uuid,uuid,text),public.roomlet_payment_remind(uuid,uuid,uuid,uuid,text) to service_role;
grant execute on function roomlet_private.payment_existing_link(uuid,uuid),public.roomlet_payment_existing_link(uuid,uuid) to authenticated;

notify pgrst,'reload schema';
commit;
