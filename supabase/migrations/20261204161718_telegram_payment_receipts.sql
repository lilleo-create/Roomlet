begin;
-- Historical notices have no Telegram message receipt. Never infer their IDs.
-- Store the actual destination returned by Telegram, not a mutable linked identity.
create table roomlet_private.payment_notice_receipts (
 notice_id uuid primary key references roomlet_private.chat_notices(id),
 chat_id bigint not null check(chat_id between 1 and 9007199254740991),
 message_id bigint not null check(message_id between 1 and 9007199254740991),
 state text not null default 'waiting' check(state in ('waiting','editing','retry','done','unavailable')),
 attempts integer not null default 0 check(attempts between 0 and 6),
 lease uuid, next_attempt_at timestamptz not null default now(), created_at timestamptz not null default now(),
 unique(chat_id,message_id)
);
alter table roomlet_private.payment_notice_receipts enable row level security;
revoke all on roomlet_private.payment_notice_receipts from public,anon,authenticated,service_role;
create index payment_notice_edits_pending on roomlet_private.payment_notice_receipts(next_attempt_at)
 where state in ('waiting','editing','retry');

create function roomlet_private.save_payment_notice_receipt(p_id uuid,p_chat bigint,p_message bigint) returns void
language plpgsql security definer set search_path='' as $$
declare n roomlet_private.chat_notices; prior roomlet_private.payment_notice_receipts;
begin
 select * into strict n from roomlet_private.chat_notices where id=p_id for update;
 if n.recipient_id is null or n.payment_request_id is null or coalesce(n.payment_payload->>'event','') not in ('request','reminder')
   or n.state not in ('sending','sent','uncertain') then raise exception 'Payment notice receipt required';end if;
 insert into roomlet_private.payment_notice_receipts(notice_id,chat_id,message_id)
 values(p_id,p_chat,p_message) on conflict(notice_id) do nothing;
 select * into strict prior from roomlet_private.payment_notice_receipts where notice_id=p_id;
 if prior.chat_id is distinct from p_chat or prior.message_id is distinct from p_message then raise exception 'Immutable notice receipt';end if;
end $$;

create function roomlet_private.claim_payment_notice_edit() returns jsonb
language plpgsql security definer set search_path='' as $$
declare receipt roomlet_private.payment_notice_receipts; target_order uuid; claim uuid:=gen_random_uuid();
begin
 -- A crash or timeout can safely repeat the same edit, never the original send.
 update roomlet_private.payment_notice_receipts set state='unavailable',lease=null
 where state='editing' and attempts>=6 and next_attempt_at<=clock_timestamp();
 select e.* into receipt from roomlet_private.payment_notice_receipts e
 join roomlet_private.chat_notices n on n.id=e.notice_id
 join public.payment_requests r on r.id=n.payment_request_id
 where e.state in ('waiting','retry','editing') and e.attempts<6 and e.next_attempt_at<=clock_timestamp()
   and r.kind='receipt' and r.state='succeeded'
 order by e.next_attempt_at,e.notice_id for update of e skip locked limit 1;
 if not found then return null;end if;
 select order_id into target_order from roomlet_private.chat_notices where id=receipt.notice_id;
 update roomlet_private.payment_notice_receipts set state='editing',attempts=attempts+1,
   lease=claim,next_attempt_at=clock_timestamp()+interval '1 minute' where notice_id=receipt.notice_id;
 return jsonb_build_object('id',receipt.notice_id,'chat_id',receipt.chat_id,'message_id',receipt.message_id,
   'order_id',target_order,'lease',claim,'bot_username',(select bot_username from roomlet_private.chat_config where id=1));
end $$;

create function roomlet_private.finish_payment_notice_edit(p_id uuid,p_lease uuid,p_status text,p_retry_after integer) returns void
language plpgsql security definer set search_path='' as $$
begin
 if p_status is null or p_status not in ('done','unavailable','retry') then raise exception 'Invalid edit result';end if;
 update roomlet_private.payment_notice_receipts set
   state=case when p_status='retry' and attempts>=6 then 'unavailable' else p_status end,
   lease=null,next_attempt_at=clock_timestamp()+make_interval(secs=>greatest(30,least(86400,coalesce(p_retry_after,60))))
 where notice_id=p_id and lease=p_lease and state='editing';
end $$;

create function public.roomlet_save_payment_notice_receipt(p_id uuid,p_chat bigint,p_message bigint) returns void
language sql security invoker set search_path='' as $$select roomlet_private.save_payment_notice_receipt(p_id,p_chat,p_message)$$;
create function public.roomlet_claim_payment_notice_edit() returns jsonb
language sql security invoker set search_path='' as $$select roomlet_private.claim_payment_notice_edit()$$;
create function public.roomlet_finish_payment_notice_edit(p_id uuid,p_lease uuid,p_status text,p_retry_after integer) returns void
language sql security invoker set search_path='' as $$select roomlet_private.finish_payment_notice_edit(p_id,p_lease,p_status,p_retry_after)$$;

revoke all on function roomlet_private.save_payment_notice_receipt(uuid,bigint,bigint),roomlet_private.claim_payment_notice_edit(),
 roomlet_private.finish_payment_notice_edit(uuid,uuid,text,integer),public.roomlet_save_payment_notice_receipt(uuid,bigint,bigint),
 public.roomlet_claim_payment_notice_edit(),public.roomlet_finish_payment_notice_edit(uuid,uuid,text,integer) from public,anon,authenticated;
grant execute on function roomlet_private.save_payment_notice_receipt(uuid,bigint,bigint),roomlet_private.claim_payment_notice_edit(),
 roomlet_private.finish_payment_notice_edit(uuid,uuid,text,integer),public.roomlet_save_payment_notice_receipt(uuid,bigint,bigint),
 public.roomlet_claim_payment_notice_edit(),public.roomlet_finish_payment_notice_edit(uuid,uuid,text,integer) to service_role;
notify pgrst,'reload schema';
commit;
