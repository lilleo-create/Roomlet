begin;

-- Check the resolved catalogue currency in the transaction which creates the order.
create function roomlet_private.sandbox_currency_guard() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.payment_sandbox and new.currency<>'RUB' then raise exception 'Sandbox requires RUB' using errcode='23514';end if;
 return new;
end $$;
create trigger sandbox_currency_guard before insert or update of currency,payment_sandbox on public.orders
 for each row execute function roomlet_private.sandbox_currency_guard();

-- An offer and its acceptance are both writes to the same versioned proposal table.
-- Project intake sets the chosen percentage immediately after its legacy insert, in this transaction.
create function roomlet_private.sandbox_proposal_guard() returns trigger
language plpgsql set search_path='' as $$
declare sandbox boolean;paid bigint:=0;deposit bigint;
begin
 if new.deposit_percent is null then return new;end if;
 if new.order_id is not null then
  select o.payment_sandbox,o.paid_minor into strict sandbox,paid from public.orders o where o.id=new.order_id;
 else
  select r.payment_sandbox into strict sandbox from public.custom_requests r where r.id=new.request_id;
 end if;
 if sandbox then
  if new.currency<>'RUB' then raise exception 'Sandbox requires RUB' using errcode='23514';end if;
  deposit:=ceil(new.price_minor::numeric*new.deposit_percent/100);
  if deposit-paid between 1 and 99 or new.price_minor-greatest(paid,deposit) between 1 and 99 then
   raise exception 'Minimum test payment' using errcode='23514';
  end if;
 end if;
 return new;
end $$;
create trigger sandbox_proposal_guard before insert or update of deposit_percent,accepted_at on public.custom_proposals
 for each row execute function roomlet_private.sandbox_proposal_guard();

create function roomlet_private.plan_terms_available(o public.orders) returns boolean
language sql stable set search_path='' as $$
 select not o.is_test and o.status in ('requested','confirmed','in_progress') and
  (o.workflow_kind is null or (o.workflow_kind in ('made','custom') and o.proposal_state='accepted'
   and not o.needs_review and o.paid_minor>=o.deposit_minor))
$$;

-- Both the Today counts and their destination use the same search predicates and order access.
create function roomlet_private.order_waits_for_payment(o public.orders) returns boolean
language sql stable set search_path='' as $$
 select not o.is_test and not o.needs_review and o.status in ('confirmed','in_progress','ready')
 and (o.workflow_kind is null or o.workflow_kind='ready' or o.proposal_state='accepted')
 and (o.paid_minor<o.deposit_minor or o.status='ready' and o.paid_minor<o.total_minor)
 and not (public.roomlet_order_steps(array[o.id])->o.id::text->>'has_refund')::boolean
$$;
create function roomlet_private.order_needs_plan(o public.orders) returns boolean
language sql stable set search_path='' as $$
 select roomlet_private.has_permission('calendar') and roomlet_private.plan_terms_available(o)
 and not o.needs_review and (o.status='requested' and o.workflow_kind is null or o.status='confirmed' and o.paid_minor>=o.deposit_minor)
 and not (public.roomlet_order_steps(array[o.id])->o.id::text->>'has_plan')::boolean
$$;
revoke all on function roomlet_private.sandbox_currency_guard(),roomlet_private.sandbox_proposal_guard(),
 roomlet_private.plan_terms_available(public.orders),roomlet_private.order_waits_for_payment(public.orders),
 roomlet_private.order_needs_plan(public.orders) from public,anon,authenticated;

-- Preserve the installed RPC authorisation, idempotency, pagination and historical behaviour.
do $$
declare body text; find text;
begin
 body:=pg_get_functiondef('public.roomlet_payment_reserve(uuid,text,text,uuid,bigint,uuid)'::regprocedure);
 -- Cover an actor-key replay, an active operation and a new reservation. Raising rolls back the transaction.
 find:='return to_jsonb(r);';
 if (length(body)-length(replace(body,find,'')))/length(find)<>3 then raise exception 'Unexpected payment reservation exits';end if;
 execute replace(body,find,$guard$if r.kind='receipt' and r.amount_minor<100 then raise exception 'Minimum test payment' using errcode='23514';end if;
  return to_jsonb(r);$guard$);
 body:=pg_get_functiondef('public.roomlet_payment_quote(uuid)'::regprocedure);
 find:='if amount>0 then options';
 if position(find in body)=0 then raise exception 'Unexpected quote calculation';end if;
 body:=replace(body,find,'if amount>=100 then options');
 find:='if found then';
 if position(find in body)=0 then raise exception 'Unexpected active quote lookup';end if;
 body:=replace(body,find,'if found then if r.amount_minor<100 then continue;end if;');
 find:='foreach choice_purpose in array';
 if position(find in body)=0 then raise exception 'Unexpected quote stages';end if;
 execute replace(body,find,$guard$if o.currency<>'RUB' then return jsonb_build_object('terms_version',o.terms_version,'options','[]'::jsonb);end if;
 foreach choice_purpose in array$guard$);

 body:=pg_get_functiondef('public.roomlet_search_orders(text,text,integer)'::regprocedure);
 find:=$old$'review','overdue','payment')$old$;
 if position(find in body)=0 then raise exception 'Unexpected order filters';end if;
 body:=replace(body,find,$new$'review','overdue','payment','planning')$new$);
 find:=$old$when 'payment' then o.status='confirmed' and o.payment_status in ('unpaid','partial')$old$;
 if (length(body)-length(replace(body,find,'')))/length(find)<>2 then raise exception 'Unexpected order search predicates';end if;
 execute replace(body,find,$new$when 'payment' then roomlet_private.order_waits_for_payment(o)
  when 'planning' then roomlet_private.order_needs_plan(o)$new$);

 body:=pg_get_functiondef('public.roomlet_calendar(date,date,uuid)'::regprocedure);
 find:=$old$'planned_minutes',j.planned_minutes$old$;
 if position(find in body)=0 then raise exception 'Unexpected calendar allocations';end if;
 execute replace(body,find,$new$'can_open_order',roomlet_private.manage_order(o.id),
  'can_edit_plan',a.state in ('held','confirmed') and j.status not in ('done','cancelled')
   and roomlet_private.calendar_staff(j.assigned_to) and roomlet_private.calendar_maker(a.maker_id)
   and (j.order_item_id is null or (roomlet_private.manage_order(o.id) and roomlet_private.plan_terms_available(o) and i.kind<>'ready')),
  'planned_minutes',j.planned_minutes$new$);
end $$;
notify pgrst,'reload schema';
commit;
