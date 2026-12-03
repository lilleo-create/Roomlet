begin;
-- Sending context is separate from the durable conversation and its history.
alter table roomlet_private.chat_contexts add column project_pending boolean not null default false;
alter table public.custom_requests add column origin text not null default 'form' check(origin in ('form','telegram'));
alter table public.conversation_messages add column starts_project boolean not null default false;
create or replace function roomlet_private.context_title(p_order uuid,p_project uuid) returns text language sql stable security definer set search_path='' as $$
 select case when p_order is not null then (select o.public_number||' · '||coalesce((select string_agg(i.title_snapshot,', ' order by i.created_at,i.id) from public.order_items i where i.order_id=o.id),'Заказ') from public.orders o where o.id=p_order)
 else (select r.public_number||' · '||case when r.origin='telegram' then coalesce(nullif(r.contact->>'name',''),'Индивидуальный проект') else left(regexp_replace(r.brief,E'[\n\r]+',' ','g'),80) end from public.custom_requests r where r.id=p_project) end
$$;
create function roomlet_private.prepare_project(p_sender bigint,p_update bigint) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_sender is null or p_sender<=0 or p_update is null or p_update<0 then return false;end if;
 if not coalesce((public.roomlet_chat_status()->>'enabled')::boolean,false) or not coalesce((public.roomlet_custom_config()->>'enabled')::boolean,false) then return false;end if;
 perform pg_advisory_xact_lock(p_sender);
 insert into roomlet_private.chat_contexts(telegram_id,conversation_id,selected_update,expires_at,project_pending)
 values(p_sender,null,p_update,'infinity',true) on conflict(telegram_id) do update set conversation_id=null,selected_update=excluded.selected_update,project_pending=true
 where chat_contexts.selected_update<excluded.selected_update;
 return found;
end $$;
create function roomlet_private.inquiry_intent(p_sender bigint,p_update bigint) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((public.roomlet_chat_status()->>'enabled')::boolean,false) and coalesce((public.roomlet_custom_config()->>'enabled')::boolean,false)
 and exists(select 1 from roomlet_private.chat_contexts where telegram_id=p_sender and project_pending and selected_update<p_update)
$$;
create function roomlet_private.chat_receipt(p_id uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('starts_project',starts_project,'delivery',delivery,'update_id',update_id) from public.conversation_messages where id=p_id
$$;
create or replace function roomlet_private.select_context(p_sender bigint,p_conversation uuid,p_update bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=roomlet_private.telegram_identity(p_sender);c public.conversations;
begin
 perform pg_advisory_xact_lock(p_sender);
 if p_conversation is not null then
  if actor is null or not roomlet_private.context_owner(p_conversation,actor) then raise exception 'Context access required' using errcode='42501';end if;
  select * into c from public.conversations where id=p_conversation;
 end if;
 insert into roomlet_private.chat_contexts(telegram_id,conversation_id,selected_update,expires_at,project_pending) values(p_sender,p_conversation,p_update,'infinity'::timestamptz,false) on conflict(telegram_id) do update
 set project_pending=false,conversation_id=excluded.conversation_id,selected_update=excluded.selected_update,expires_at=excluded.expires_at where chat_contexts.selected_update<excluded.selected_update;
 if not found then return null;end if;
 if p_conversation is not null then update public.conversations set telegram_chat_id=p_sender where id=p_conversation;end if;
 return jsonb_build_object('title',c.context_title);
end $$;
create or replace function roomlet_private.ingest_context_message(p_update bigint,p_chat bigint,p_sender bigint,p_message bigint,p_reply bigint,p_thread bigint,p_body text,p_attachment jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare cfg roomlet_private.chat_config;actor uuid;conv uuid;mid uuid;target bigint;dir text;c public.conversations;ctx roomlet_private.chat_contexts;project uuid;started boolean:=false;matches integer;contact jsonb;
begin
 select * into cfg from roomlet_private.chat_config where id=1 for share;
 if not cfg.enabled or not cfg.topics_enabled then return null;end if;
 if p_update is null or p_update<0 or p_sender is null or p_sender<=0 or p_message is null or p_message<=0 or length(btrim(p_body)) not between 1 and 3500 then raise exception 'Invalid message';end if;
 if p_attachment is not null and (jsonb_typeof(p_attachment)<>'object' or p_attachment->>'kind' not in ('photo','document','video','audio','voice','animation') or length(p_attachment->>'file_id') not between 1 and 512) then raise exception 'Invalid attachment';end if;
 if btrim(p_body) like '/%' then return null;end if;
 perform pg_advisory_xact_lock(p_sender);perform pg_advisory_xact_lock(p_update);
 select id into mid from public.conversation_messages where update_id=p_update or (source_chat_id=p_chat and source_message_id=p_message);
 if found then return mid;end if;
 actor:=roomlet_private.telegram_identity(p_sender);
 if actor is null then return null;end if;
 if p_chat>0 and p_chat=p_sender then
  select * into ctx from roomlet_private.chat_contexts where telegram_id=p_sender;
  if ctx.selected_update>=p_update then return null;end if;
  if p_reply is not null then
   -- Only messages actually sent to/from this Telegram identity can restore context.
   select count(distinct m.conversation_id),(array_agg(distinct m.conversation_id))[1] into matches,conv
   from public.conversation_messages m where roomlet_private.context_owner(m.conversation_id,actor) and
   ((m.direction='outgoing' and m.target_chat_id=p_sender and m.delivered_message_id=p_reply and m.delivery='sent') or
    (m.direction='incoming' and m.source_chat_id=p_sender and m.source_message_id=p_reply));
   if matches<>1 then return null;end if;
  elsif ctx.project_pending then
   if not coalesce((public.roomlet_custom_config()->>'enabled')::boolean,false) then return null;end if;
   if (select count(*) from public.custom_requests where customer_id=actor and created_at>now()-interval '1 hour')>=5 then return null;end if;
   select jsonb_build_object('name',coalesce(nullif(display_name,''),'Покупатель'),'phone',coalesce(contact_phone,''),'email',coalesce(contact_email,'')) into contact from public.profiles where id=actor;
   insert into public.custom_requests(customer_id,brief,contact,origin)
   values(actor,case when p_attachment is not null and p_body='Вложение' then 'Идея по присланному референсу' else left(btrim(p_body),3000) end,contact,'telegram') returning id into project;
   conv:=roomlet_private.ensure_conversation(null,project);started:=true;
  else conv:=ctx.conversation_id;end if;
  if conv is null or not roomlet_private.context_owner(conv,actor) then return null;end if;
  insert into roomlet_private.chat_contexts(telegram_id,conversation_id,selected_update,expires_at,project_pending)
  values(p_sender,conv,p_update,'infinity',false) on conflict(telegram_id) do update set conversation_id=excluded.conversation_id,selected_update=excluded.selected_update,expires_at=excluded.expires_at,project_pending=false;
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
 insert into public.conversation_messages(conversation_id,direction,body,attachment,actor_id,update_id,source_chat_id,source_message_id,source_thread_id,target_chat_id,starts_project)
 values(conv,dir,btrim(p_body),p_attachment,actor,p_update,p_chat,p_message,p_thread,target,started) returning id into mid;
 update public.conversations set last_text=btrim(p_body),updated_at=now(),needs_reply=case when dir='incoming' then true else needs_reply end where id=conv;
 return mid;
end $$;
create or replace function public.roomlet_manual_order(p_key uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare target uuid:=gen_random_uuid();prior roomlet_private.commerce_receipts; x jsonb; amount bigint:=0; deposit bigint:=0; price bigint;qty int;snap jsonb;curr text; customer uuid; product record; n int;
begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.require_permission('orders');
 if not roomlet_private.has_permission('customers') then raise exception 'Customer permission required' using errcode='42501';end if;
 if not(select commerce_released from public.workshop_settings where id=1) then raise exception 'Sales are closed' using errcode='42501';end if;
 if p_key is null or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid request' using errcode='22023';end if;
 select * into prior from roomlet_private.commerce_receipts where actor_id=auth.uid() and request_id=p_key;
 if found then if prior.operation<>'manual' or prior.payload<>p_data then raise exception 'Idempotency conflict' using errcode='22023';end if;return prior.order_id;end if;
 perform roomlet_private.check_contact(p_data->'contact',p_data->'delivery',exists(select 1 from auth.identities i join auth.users u on u.id=i.user_id where i.user_id=nullif(p_data->>'customer_id','')::uuid and i.provider='custom:roomlet-telegram' and (u.banned_until is null or u.banned_until<now())));
 curr:=p_data->>'currency';customer:=nullif(p_data->>'customer_id','')::uuid;snap:=roomlet_private.order_snapshot();
 if curr is null or curr !~ '^[A-Z]{3}$' or jsonb_typeof(p_data->'items') is distinct from 'array' or jsonb_array_length(p_data->'items') not between 1 and 30 then raise exception 'Invalid items' using errcode='22023';end if;
 insert into public.orders(id,customer_id,order_origin,currency,total_minor,contact,delivery,terms,assigned_to,created_by)
 values(target,customer,'manual',curr,0,p_data->'contact',p_data->'delivery',snap,auth.uid(),auth.uid());
 for x in select * from jsonb_array_elements(p_data->'items') loop
  price:=(x->>'unit_price_minor')::bigint;qty:=(x->>'quantity')::int;
  if price is null or price not between 1 and 9000000000000 or qty is null or qty not between 1 and 20 or length(btrim(coalesce(x->>'title',''))) not between 1 and 200 or x->>'kind' is null or x->>'kind' not in ('ready','custom','made_to_order') then raise exception 'Invalid item' using errcode='22023';end if;
  if x->>'kind'='ready' then
   perform roomlet_private.expire_order_reservations();
   select p.id,p.title,o.currency,o.price_minor into product from public.products p join public.product_offers o on o.product_id=p.id
    where p.id=(x->>'product_id')::uuid and p.status='published' and not p.is_demo for share of p,o;
   if not found then raise exception 'Product unavailable' using errcode='22023';end if;
   if product.price_minor<>price or product.currency<>curr then raise exception 'Price changed' using errcode='40001';end if;
   if (select count(*) from public.product_units where product_id=product.id and status='available') < qty+coalesce((select sum(quantity) from public.order_items where order_id=target and product_id=product.id),0) then raise exception 'Stock unavailable' using errcode='23514';end if;
   for n in 1..qty loop insert into public.order_items(order_id,product_id,title_snapshot,kind,quantity,unit_price_minor) values(target,product.id,product.title,'ready',1,price);end loop;
  else
   insert into public.order_items(order_id,title_snapshot,kind,quantity,unit_price_minor) values(target,x->>'title',x->>'kind',qty,price);
  end if;
  amount:=amount+price*qty;deposit:=deposit+ceil(price*qty*(case when x->>'kind'='custom' then (snap->>'custom_percent')::numeric when x->>'kind'='ready' then 100 else 50 end)/100)::bigint;
 end loop;
 update public.orders set total_minor=amount,deposit_minor=deposit,production_status=case when exists(select 1 from public.order_items where order_id=target and kind<>'ready') then 'pending' else 'none' end where id=target;
 insert into public.order_terms values(target,1,snap,auth.uid(),clock_timestamp());
 insert into public.order_events(order_id,actor_id,kind) values(target,auth.uid(),'manual_created');
 insert into roomlet_private.commerce_receipts values(auth.uid(),p_key,'manual',p_data,target);return target;
end $$;
create function public.roomlet_prepare_project(p_sender bigint,p_update bigint) returns boolean language sql security invoker set search_path='' as $$select roomlet_private.prepare_project(p_sender,p_update)$$;
revoke all on function public.roomlet_prepare_project(bigint,bigint),roomlet_private.prepare_project(bigint,bigint) from public,anon,authenticated;
grant execute on function public.roomlet_prepare_project(bigint,bigint),roomlet_private.prepare_project(bigint,bigint) to service_role;
create function public.roomlet_inquiry_intent(p_sender bigint,p_update bigint) returns boolean language sql security invoker set search_path='' as $$select roomlet_private.inquiry_intent(p_sender,p_update)$$;
revoke all on function public.roomlet_inquiry_intent(bigint,bigint),roomlet_private.inquiry_intent(bigint,bigint) from public,anon,authenticated;
grant execute on function public.roomlet_inquiry_intent(bigint,bigint),roomlet_private.inquiry_intent(bigint,bigint) to service_role;
create function public.roomlet_chat_receipt(p_id uuid) returns jsonb language sql security invoker set search_path='' as $$select roomlet_private.chat_receipt(p_id)$$;
revoke all on function public.roomlet_chat_receipt(uuid),roomlet_private.chat_receipt(uuid) from public,anon,authenticated;
grant execute on function public.roomlet_chat_receipt(uuid),roomlet_private.chat_receipt(uuid) to service_role;
notify pgrst,'reload schema';
commit;
