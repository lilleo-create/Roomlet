begin;
-- Calendar writes share the commerce transaction lock. Exact appointments and
-- daily production allocations consume the same maker/day capacity.
create table public.production_allocations (
 id uuid primary key default gen_random_uuid(), job_id uuid not null references public.production_jobs on delete restrict,
 maker_id uuid not null references public.profiles on delete restrict, work_date date not null,
 minutes integer not null check(minutes between 1 and 1440), actual_minutes integer not null default 0 check(actual_minutes between 0 and 1440),
 state text not null check(state in ('held','confirmed','released','done')), expires_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(state<>'held' or expires_at is not null)
);
create index production_capacity on public.production_allocations(maker_id,work_date,state);
create index production_allocation_job on public.production_allocations(job_id);
create table public.workshop_appointments (
 id uuid primary key default gen_random_uuid(), customer_id uuid not null references public.profiles on delete restrict,
 maker_id uuid not null references public.profiles on delete restrict, order_id uuid references public.orders on delete restrict,
 kind text not null check(kind in ('consultation','sketch','pickup')), topic text not null check(length(topic) between 1 and 500),
 contact text not null default '' check(length(contact)<=200), starts_at timestamptz not null, ends_at timestamptz not null,
 timezone text not null, status text not null default 'confirmed' check(status in ('confirmed','cancelled','completed','no_show')),
 version integer not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(ends_at>starts_at and ends_at<=starts_at+interval '60 minutes'),check(kind='consultation' or order_id is not null)
);
create index appointment_capacity on public.workshop_appointments(maker_id,starts_at,ends_at) where status<>'cancelled';
create index appointment_customer on public.workshop_appointments(customer_id);
create index appointment_order on public.workshop_appointments(order_id);
create table public.calendar_events (
 id bigint generated always as identity primary key, appointment_id uuid references public.workshop_appointments on delete restrict,
 job_id uuid references public.production_jobs on delete restrict, actor_id uuid references public.profiles on delete set null,
 kind text not null, payload jsonb not null default '{}', created_at timestamptz not null default now(),
 check(appointment_id is not null or job_id is not null)
);
create index calendar_event_appointment on public.calendar_events(appointment_id);
create index calendar_event_job on public.calendar_events(job_id);
create index calendar_event_actor on public.calendar_events(actor_id);
-- Durable domain events are the hand-off to the later communications stage.
-- No claim of Telegram delivery is made by a calendar write.
create table roomlet_private.calendar_receipts (
 actor_id uuid not null references public.profiles on delete cascade, request_id uuid not null,
 operation text not null,payload jsonb not null,result_id uuid not null,created_at timestamptz not null default now(),primary key(actor_id,request_id)
);
alter table roomlet_private.calendar_receipts enable row level security;
alter table public.production_allocations enable row level security;
alter table public.workshop_appointments enable row level security;
alter table public.calendar_events enable row level security;
create function roomlet_private.calendar_staff(p_maker uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=auth.uid() and (role in ('owner','admin') or role='maker' and 'calendar'=any(maker_permissions) and id=p_maker))
$$;
create function roomlet_private.calendar_maker(p_maker uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=p_maker and (role in ('owner','admin') or role='maker' and 'calendar'=any(maker_permissions)))
$$;
create policy allocations_read on public.production_allocations for select to authenticated using(roomlet_private.calendar_staff(maker_id));
create policy appointments_read on public.workshop_appointments for select to authenticated using(customer_id=(select auth.uid()) or roomlet_private.calendar_staff(maker_id));
create policy calendar_events_read on public.calendar_events for select to authenticated using(
 exists(select 1 from public.workshop_appointments a where a.id=appointment_id and (a.customer_id=(select auth.uid()) or roomlet_private.calendar_staff(a.maker_id)))
 or exists(select 1 from public.production_jobs j where j.id=job_id and roomlet_private.calendar_staff(j.assigned_to)));
revoke all on public.production_allocations,public.workshop_appointments,public.calendar_events from anon,authenticated;
grant select on public.production_allocations,public.workshop_appointments,public.calendar_events to authenticated;
create function roomlet_private.booking_config() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('enabled',false,'maker_id',null,'duration',30,'daily_limit',null,'min_lead_minutes',null,'windows','[]'::jsonb,'pickup_windows','[]'::jsonb)
 ||coalesce(business_settings->'booking','{}') from public.workshop_settings where id=1
$$;
create function public.roomlet_booking_config() returns jsonb language sql stable security definer set search_path='' as $$
 select (roomlet_private.booking_config()-'maker_id'-'windows'-'pickup_windows')||jsonb_build_object('timezone',timezone) from public.workshop_settings where id=1
$$;
create function public.roomlet_save_booking_settings(p_config jsonb) returns void language plpgsql security definer set search_path='' as $$
declare w jsonb;prev jsonb;person uuid;
begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.require_manager();
 if jsonb_typeof(p_config)<>'object' or jsonb_typeof(p_config->'enabled')<>'boolean' or (p_config->>'duration')::int not in (15,30,60)
 or (p_config->>'daily_limit')::int not between 1 and 100 or (p_config->>'min_lead_minutes')::int not between 0 and 43200 then raise exception 'Invalid booking settings' using errcode='22023';end if;
 person:=nullif(p_config->>'maker_id','')::uuid;
 if (p_config->>'enabled')::boolean and (person is null or not roomlet_private.calendar_maker(person)) then raise exception 'Choose an active maker' using errcode='22023';end if;
 foreach prev in array array[p_config->'windows',p_config->'pickup_windows'] loop
  if jsonb_typeof(prev)<>'array' or jsonb_array_length(prev)>28 then raise exception 'Invalid windows' using errcode='22023';end if;
  for w in select value from jsonb_array_elements(prev) loop
   if (w->>'weekday')::int not between 1 and 7 or coalesce(w->>'start','')!~'^[0-2][0-9]:[0-5][0-9]$' or coalesce(w->>'end','')!~'^[0-2][0-9]:[0-5][0-9]$'
    or (w->>'start')::time>=(w->>'end')::time then raise exception 'Invalid windows' using errcode='22023';end if;
  end loop;
 end loop;
 select roomlet_private.booking_config() into prev;
 if prev is distinct from p_config and exists(select 1 from public.workshop_appointments where status='confirmed' and ends_at>now()) then raise exception 'Review future appointments before changing windows' using errcode='23514';end if;
 update public.workshop_settings set business_settings=jsonb_set(business_settings,'{booking}',p_config),updated_at=now() where id=1;
end $$;
create function roomlet_private.calendar_capacity(p_day date,p_maker uuid,p_skip_job uuid default null,p_skip_appointment uuid default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare work int;buf int;held int;confirmed int;appointments int;zone text;blocked boolean;
begin
 select timezone,buffer_minutes into zone,buf from public.workshop_settings where id=1;
 select coalesce(minutes,0) into work from public.working_hours where weekday=extract(isodow from p_day);
 blocked:=exists(select 1 from public.blocked_periods where start_date<=p_day and end_date>=p_day);
 work:=coalesce(work,0);if blocked then work:=0;end if;buf:=least(buf,work);
 select coalesce(sum(minutes) filter(where state='held' and expires_at>now()),0)::int,coalesce(sum(case when state='released' then actual_minutes else greatest(minutes,actual_minutes) end) filter(where state in ('confirmed','done') or actual_minutes>0),0)::int into held,confirmed
 from public.production_allocations where maker_id=p_maker and work_date=p_day and (p_skip_job is null or job_id<>p_skip_job);
 select coalesce(sum(extract(epoch from (least(ends_at,(p_day+1)::timestamp at time zone zone)-greatest(starts_at,p_day::timestamp at time zone zone)))/60),0)::int into appointments
 from public.workshop_appointments where maker_id=p_maker and status<>'cancelled' and starts_at<((p_day+1)::timestamp at time zone zone) and ends_at>(p_day::timestamp at time zone zone) and (p_skip_appointment is null or id<>p_skip_appointment);
 return jsonb_build_object('day',p_day,'work',work,'buffer',buf,'held',held,'confirmed',confirmed,'appointments',appointments,
  'free',greatest(0,work-buf-held-confirmed-appointments),'overload',greatest(0,buf+held+confirmed+appointments-work),'blocked',blocked);
end $$;
create function public.roomlet_calendar_day(p_day date,p_maker uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$begin
 if not roomlet_private.calendar_staff(p_maker) then raise exception 'Calendar access required' using errcode='42501';end if;
 return roomlet_private.calendar_capacity(p_day,p_maker);
end $$;
create function roomlet_private.booking_slots(p_day date,p_kind text,p_order uuid,p_skip uuid default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c jsonb:=roomlet_private.booking_config();zone text;person uuid;duration int;w jsonb;at_time timestamptz;until_time timestamptz;items jsonb:='[]';n int;cap jsonb;
begin
 if p_day is null or p_day<current_date-2 or p_day>current_date+366 or p_kind not in ('consultation','sketch','pickup') then return '[]';end if;
 if not coalesce((c->>'enabled')::boolean,false) then return '[]';end if;
 person:=nullif(c->>'maker_id','')::uuid;if not roomlet_private.calendar_maker(person) then return '[]';end if;
 if p_kind<>'consultation' and not exists(select 1 from public.orders where id=p_order and (customer_id=auth.uid() or roomlet_private.manage_order(id)) and status in ('confirmed','in_progress','ready') and (p_kind<>'pickup' or delivery->>'method'='pickup')) then return '[]';end if;
 select timezone into zone from public.workshop_settings where id=1;
 duration:=case when p_kind='pickup' then 15 else (c->>'duration')::int end;
 cap:=roomlet_private.calendar_capacity(p_day,person,null,p_skip);
 if (cap->>'free')::int<duration then return '[]';end if;
 select count(*) into n from public.workshop_appointments where maker_id=person and status<>'cancelled' and (starts_at at time zone zone)::date=p_day and kind<>'pickup' and (p_skip is null or id<>p_skip);
 if p_kind<>'pickup' and (c->>'daily_limit')::int is not null and n>=(c->>'daily_limit')::int then return '[]';end if;
 for w in select value from jsonb_array_elements(c->case when p_kind='pickup' then 'pickup_windows' else 'windows' end) where (value->>'weekday')::int=extract(isodow from p_day) loop
  at_time:=(p_day+(w->>'start')::time) at time zone zone;until_time:=(p_day+(w->>'end')::time) at time zone zone;
  while at_time+make_interval(mins=>duration)<=until_time loop
   if at_time>now()+make_interval(mins=>coalesce((c->>'min_lead_minutes')::int,0))
   and (at_time at time zone zone)::date=p_day and ((at_time+make_interval(mins=>duration)) at time zone zone)::date=p_day
   and not exists(select 1 from public.workshop_appointments where maker_id=person and status<>'cancelled' and starts_at<at_time+make_interval(mins=>duration) and ends_at>at_time and (p_skip is null or id<>p_skip)) then
    items:=items||jsonb_build_array(jsonb_build_object('starts_at',at_time,'ends_at',at_time+make_interval(mins=>duration)));
   end if;at_time:=at_time+interval '15 minutes';
  end loop;
 end loop;
 return (select coalesce(jsonb_agg(x order by x->>'starts_at'),'[]') from (select distinct value x from jsonb_array_elements(items)) q);
end $$;
create function public.roomlet_booking_slots(p_day date,p_kind text default 'consultation',p_order uuid default null) returns jsonb language sql stable security definer set search_path='' as $$ select roomlet_private.booking_slots(p_day,p_kind,p_order) $$;
create function roomlet_private.calendar_identity() returns void language plpgsql security definer set search_path='' as $$begin
 if auth.uid() is null or not exists(select 1 from auth.users u where u.id=auth.uid() and (u.email_confirmed_at is not null or exists(select 1 from auth.identities i where i.user_id=u.id and i.provider like '%telegram%'))) then raise exception 'Verified account required' using errcode='42501';end if;
end $$;
create function public.roomlet_book_appointment(p_key uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare c jsonb;zone text;slot jsonb;result uuid;prior roomlet_private.calendar_receipts;ts timestamptz;kind text;oid uuid;
begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.calendar_identity();
 select * into prior from roomlet_private.calendar_receipts where actor_id=auth.uid() and request_id=p_key;
 if found then if prior.operation<>'book' or prior.payload<>p_data then raise exception 'Idempotency conflict' using errcode='22023';end if;return prior.result_id;end if;
 if p_key is null or coalesce(length(btrim(p_data->>'topic')),0) not between 1 and 500 or coalesce(length(p_data->>'contact'),0) not between 1 and 200 then raise exception 'Topic and contact required' using errcode='22023';end if;
 -- Bound abuse independently of the configurable workshop/day limit.
 if (select count(*) from roomlet_private.calendar_receipts where actor_id=auth.uid() and created_at>now()-interval '1 hour')>=12 then raise exception 'Too many booking attempts' using errcode='54000';end if;
 if exists(select 1 from public.workshop_appointments a where a.customer_id=auth.uid() and a.status='confirmed' and a.starts_at>now() and a.kind='consultation') and p_data->>'kind'='consultation' then raise exception 'An upcoming consultation already exists' using errcode='23514';end if;
 ts:=(p_data->>'starts_at')::timestamptz;kind:=p_data->>'kind';oid:=nullif(p_data->>'order_id','')::uuid;
 c:=roomlet_private.booking_config();select timezone into zone from public.workshop_settings where id=1;
 select value into slot from jsonb_array_elements(roomlet_private.booking_slots((ts at time zone zone)::date,kind,oid)) where (value->>'starts_at')::timestamptz=ts limit 1;
 if slot is null then raise exception 'Slot unavailable' using errcode='23514';end if;
 if kind<>'consultation' and not exists(select 1 from public.orders where id=oid and customer_id=auth.uid()) then raise exception 'Own order required' using errcode='42501';end if;
 insert into public.workshop_appointments(customer_id,maker_id,order_id,kind,topic,contact,starts_at,ends_at,timezone)
 values(auth.uid(),(c->>'maker_id')::uuid,oid,kind,btrim(p_data->>'topic'),btrim(p_data->>'contact'),ts,(slot->>'ends_at')::timestamptz,zone) returning id into result;
 insert into public.calendar_events(appointment_id,actor_id,kind,payload) values(result,auth.uid(),'booked',jsonb_build_object('starts_at',ts));
 insert into roomlet_private.calendar_receipts values(auth.uid(),p_key,'book',p_data,result,now());return result;
end $$;
create function public.roomlet_appointment_action(p_id uuid,p_action text,p_data jsonb,p_key uuid) returns void language plpgsql security definer set search_path='' as $$
declare a public.workshop_appointments;slot jsonb;ts timestamptz;prior roomlet_private.calendar_receipts;
begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.calendar_identity();
 select * into strict a from public.workshop_appointments where id=p_id for update;
 if a.customer_id<>auth.uid() and not roomlet_private.calendar_staff(a.maker_id) then raise exception 'Appointment access required' using errcode='42501';end if;
 select * into prior from roomlet_private.calendar_receipts where actor_id=auth.uid() and request_id=p_key;
 if found then if prior.operation<>p_action or prior.payload<>(p_data||jsonb_build_object('id',p_id)) then raise exception 'Idempotency conflict' using errcode='22023';end if;return;end if;
 if p_key is null or a.status<>'confirmed' then raise exception 'Invalid appointment transition' using errcode='23514';end if;
 if p_action='move' then
  ts:=(p_data->>'starts_at')::timestamptz;
  select value into slot from jsonb_array_elements(roomlet_private.booking_slots((ts at time zone a.timezone)::date,a.kind,a.order_id,a.id)) where (value->>'starts_at')::timestamptz=ts limit 1;
  if slot is null then raise exception 'Slot unavailable' using errcode='23514';end if;
  update public.workshop_appointments set starts_at=ts,ends_at=(slot->>'ends_at')::timestamptz,version=version+1,updated_at=now() where id=p_id;
 elsif p_action='cancel' then
  if a.customer_id=auth.uid() and a.ends_at<now() and not roomlet_private.calendar_staff(a.maker_id) then raise exception 'Appointment has ended' using errcode='23514';end if;
  update public.workshop_appointments set status='cancelled',version=version+1,updated_at=now() where id=p_id;
 elsif p_action in ('completed','no_show') then
  if not roomlet_private.calendar_staff(a.maker_id) then raise exception 'Calendar access required' using errcode='42501';end if;
  if a.starts_at>now() then raise exception 'Appointment has not started' using errcode='23514';end if;
  update public.workshop_appointments set status=p_action,version=version+1,updated_at=now() where id=p_id;
 else raise exception 'Unknown appointment action' using errcode='22023';end if;
 insert into public.calendar_events(appointment_id,actor_id,kind,payload) values(p_id,auth.uid(),p_action,p_data||jsonb_build_object('previous_start',a.starts_at));
 insert into roomlet_private.calendar_receipts values(auth.uid(),p_key,p_action,p_data||jsonb_build_object('id',p_id),p_id,now());
end $$;
-- Explicit API grants; private helpers are only callable by their definer wrappers.
revoke all on function roomlet_private.calendar_staff(uuid),roomlet_private.calendar_maker(uuid),roomlet_private.booking_config(),roomlet_private.calendar_capacity(date,uuid,uuid,uuid),roomlet_private.booking_slots(date,text,uuid,uuid),roomlet_private.calendar_identity() from public,anon,authenticated;
grant execute on function roomlet_private.calendar_staff(uuid) to authenticated;
revoke all on function public.roomlet_booking_config(),public.roomlet_save_booking_settings(jsonb),public.roomlet_calendar_day(date,uuid),public.roomlet_booking_slots(date,text,uuid),public.roomlet_book_appointment(uuid,jsonb),public.roomlet_appointment_action(uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.roomlet_booking_config(),public.roomlet_booking_slots(date,text,uuid) to anon,authenticated;
grant execute on function public.roomlet_save_booking_settings(jsonb),public.roomlet_calendar_day(date,uuid),public.roomlet_book_appointment(uuid,jsonb),public.roomlet_appointment_action(uuid,text,jsonb,uuid) to authenticated;

create function roomlet_private.expire_production() returns void language plpgsql security definer set search_path='' as $$begin
 update public.production_allocations a set state='released',updated_at=now() from public.production_jobs j,public.order_items i,public.orders o
 where a.job_id=j.id and j.order_item_id=i.id and i.order_id=o.id and a.state='held' and a.expires_at<=now() and o.paid_minor=0;
 update public.orders o set needs_review=true where o.status in ('confirmed','in_progress') and exists(
 select 1 from public.order_items i join public.production_jobs j on j.order_item_id=i.id join public.production_allocations a on a.job_id=j.id
 where i.order_id=o.id and a.state='released' and not exists(select 1 from public.production_allocations current_plan where current_plan.job_id=j.id and current_plan.state in ('held','confirmed','done')));
end $$;
create function public.roomlet_refresh_calendar() returns void language plpgsql security definer set search_path='' as $$begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501';end if;
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.expire_production();
end $$;
create function public.roomlet_production_proposal(p_maker uuid,p_start date,p_minutes integer,p_job uuid default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare d date;remaining integer:=p_minutes;free integer;result jsonb:='[]';zone text;
begin
 if not roomlet_private.calendar_staff(p_maker) or not roomlet_private.calendar_maker(p_maker) then raise exception 'Calendar access required' using errcode='42501';end if;
 select timezone into zone from public.workshop_settings where id=1;
 if p_minutes not between 1 and 100000 or p_start is null or p_start<(now() at time zone zone)::date or p_start>(now() at time zone zone)::date+366 then raise exception 'Invalid production plan' using errcode='22023';end if;
 if p_job is not null and not exists(select 1 from public.production_jobs where id=p_job and roomlet_private.calendar_staff(assigned_to)) then raise exception 'Job access required' using errcode='42501';end if;
 for offset_days in 0..365 loop
  d:=p_start+offset_days;free:=(roomlet_private.calendar_capacity(d,p_maker,p_job)->>'free')::int;
  if free>0 then result:=result||jsonb_build_array(jsonb_build_object('day',d,'minutes',least(free,remaining)));remaining:=remaining-least(free,remaining);end if;
  exit when remaining=0;
 end loop;
 if remaining>0 then raise exception 'Insufficient capacity in planning horizon' using errcode='23514';end if;return result;
end $$;
create function public.roomlet_plan_production(p_item uuid,p_maker uuid,p_minutes integer,p_allocations jsonb,p_key uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare i public.order_items;o public.orders;j public.production_jobs;part jsonb;d date;amount int;total int:=0;expiry timestamptz;zone text;prior roomlet_private.calendar_receipts;payload jsonb;result uuid;actual int;
begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.require_permission('calendar');perform roomlet_private.expire_production();
 select * into strict i from public.order_items where id=p_item;
 select * into strict o from public.orders where id=i.order_id for update;
 if not roomlet_private.manage_order(o.id) or not roomlet_private.calendar_staff(p_maker) or not roomlet_private.calendar_maker(p_maker) then raise exception 'Order and calendar access required' using errcode='42501';end if;
 payload:=jsonb_build_object('item',p_item,'maker',p_maker,'minutes',p_minutes,'allocations',p_allocations);
 select * into prior from roomlet_private.calendar_receipts where actor_id=auth.uid() and request_id=p_key;
 if found then if prior.operation<>'plan' or prior.payload<>payload then raise exception 'Idempotency conflict' using errcode='22023';end if;return prior.result_id;end if;
 if o.status in ('delivered','cancelled','ready') or i.kind='ready' or p_key is null or p_minutes not between 1 and 100000 or jsonb_typeof(p_allocations)<>'array' or jsonb_array_length(p_allocations) not between 1 and 366 then raise exception 'Invalid production plan' using errcode='22023';end if;
 select * into j from public.production_jobs where order_item_id=p_item and stage='assembly' and status<>'cancelled' order by created_at limit 1 for update;
 if j.id is not null and not roomlet_private.calendar_staff(j.assigned_to) then raise exception 'Job access required' using errcode='42501';end if;
 select timezone into zone from public.workshop_settings where id=1;
 if (select count(distinct value->>'day') from jsonb_array_elements(p_allocations))<>jsonb_array_length(p_allocations) then raise exception 'Duplicate allocation date' using errcode='22023';end if;
 select coalesce(sum(actual_minutes),0) into actual from public.production_allocations where job_id=j.id;
 for part in select value from jsonb_array_elements(p_allocations) loop
  d:=(part->>'day')::date;amount:=(part->>'minutes')::int;
  if d is null or d<(now() at time zone zone)::date or d>(now() at time zone zone)::date+730 or amount is null or amount not between 1 and 1440 then raise exception 'Invalid allocation' using errcode='22023';end if;
  total:=total+amount;
 end loop;
 if total+actual<>p_minutes then raise exception 'Allocation total must equal remaining planned minutes' using errcode='22023';end if;
 if j.id is null then insert into public.production_jobs(order_item_id,product_id,assigned_to,stage,planned_minutes) values(p_item,i.product_id,p_maker,'assembly',p_minutes) returning id into result;
 else result:=j.id;end if;
 -- Retain every superseded plan and all actual minutes. A failed replacement rolls back in full.
 update public.production_allocations set state=case when actual_minutes>0 then 'done' else 'released' end,minutes=case when actual_minutes>0 then actual_minutes else minutes end,updated_at=now() where job_id=result and state in ('held','confirmed');
 for part in select value from jsonb_array_elements(p_allocations) loop
  d:=(part->>'day')::date;amount:=(part->>'minutes')::int;
  if amount>(roomlet_private.calendar_capacity(d,p_maker)->>'free')::int then raise exception 'Insufficient capacity' using errcode='23514';end if;
  expiry:=case when o.paid_minor>0 then 'infinity'::timestamptz else now()+interval '24 hours' end;
  insert into public.production_allocations(job_id,maker_id,work_date,minutes,state,expires_at) values(result,p_maker,d,amount,case when o.paid_minor>=o.deposit_minor and o.paid_minor>0 then 'confirmed' else 'held' end,expiry);
 end loop;
 update public.production_jobs set assigned_to=p_maker,planned_minutes=p_minutes,updated_at=now() where id=result;
 insert into public.calendar_events(job_id,actor_id,kind,payload) values(result,auth.uid(),'plan',jsonb_build_object('allocations',p_allocations,'maker_id',p_maker));
 insert into public.order_events(order_id,actor_id,kind,payload,internal) values(o.id,auth.uid(),'production_plan',jsonb_build_object('job_id',result),true);
 insert into roomlet_private.calendar_receipts values(auth.uid(),p_key,'plan',payload,result,now());return result;
end $$;
create function roomlet_private.sync_order_production() returns trigger language plpgsql security definer set search_path='' as $$begin
 -- The parent order write already owns the commerce/calendar lock.
 if new.status='cancelled' and old.status<>'cancelled' then
  update public.production_allocations a set state=case when a.actual_minutes>0 then 'done' else 'released' end,minutes=case when a.actual_minutes>0 then a.actual_minutes else a.minutes end,updated_at=now()
  from public.production_jobs j,public.order_items i where a.job_id=j.id and j.order_item_id=i.id and i.order_id=new.id and a.state in ('held','confirmed');
  update public.production_jobs j set status='cancelled' from public.order_items i where j.order_item_id=i.id and i.order_id=new.id and j.status<>'done';
 elsif new.paid_minor>0 and new.paid_minor is distinct from old.paid_minor then
  update public.production_allocations a set state=case when new.paid_minor>=new.deposit_minor then 'confirmed' else 'held' end,expires_at=case when new.paid_minor>=new.deposit_minor then null else 'infinity'::timestamptz end,updated_at=now()
  from public.production_jobs j,public.order_items i where a.job_id=j.id and j.order_item_id=i.id and i.order_id=new.id and a.state='held' and a.expires_at>now();
 end if;
 if new.status='confirmed' and old.status is distinct from new.status then
  update public.production_allocations a set expires_at=new.payment_due_at from public.production_jobs j,public.order_items i
  where a.job_id=j.id and j.order_item_id=i.id and i.order_id=new.id and a.state='held' and new.paid_minor=0 and a.expires_at>now();
 end if;
 if new.status='in_progress' and old.status<>'in_progress' then
  update public.production_jobs j set status='active' from public.order_items i where j.order_item_id=i.id and i.order_id=new.id and j.status='planned';
 end if;
 if new.status in ('ready','delivered') and old.status is distinct from new.status then
  update public.production_allocations a set state='done',updated_at=now() from public.production_jobs j,public.order_items i where a.job_id=j.id and j.order_item_id=i.id and i.order_id=new.id and a.state='confirmed';
  update public.production_jobs j set status='done' from public.order_items i where j.order_item_id=i.id and i.order_id=new.id and j.status in ('planned','active');
 end if;return new;
end $$;
create trigger order_production_sync after update of status,paid_minor on public.orders for each row execute function roomlet_private.sync_order_production();
-- Add conflict detection to existing settings guards; never silently move an appointment.
create function roomlet_private.calendar_change_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare zone text;conflict boolean:=false;changed boolean:=false;
begin
 perform pg_advisory_xact_lock(6141042);
 select timezone into zone from public.workshop_settings where id=1;
 if tg_table_name='blocked_periods' then
  conflict:=exists(select 1 from public.production_allocations where work_date between new.start_date and new.end_date and (state='confirmed' or state='held' and expires_at>now()))
   or exists(select 1 from public.workshop_appointments where status='confirmed' and starts_at<((new.end_date+1)::timestamp at time zone zone) and ends_at>(new.start_date::timestamp at time zone zone));
 elsif tg_table_name='working_hours' then changed:=tg_op='INSERT' or new.minutes is distinct from old.minutes;
 else changed:=new.timezone is distinct from old.timezone or new.buffer_minutes is distinct from old.buffer_minutes;end if;
 if changed then conflict:=exists(select 1 from public.production_allocations where work_date>=(now() at time zone zone)::date and (state='confirmed' or state='held' and expires_at>now()))
  or exists(select 1 from public.workshop_appointments where status='confirmed' and ends_at>now());end if;
 if conflict then raise exception 'Review scheduled calendar events before changing capacity' using errcode='23514';end if;return new;
end $$;
create trigger calendar_block_guard before insert or update on public.blocked_periods for each row execute function roomlet_private.calendar_change_guard();
create trigger calendar_hours_guard before insert or update on public.working_hours for each row execute function roomlet_private.calendar_change_guard();
create trigger calendar_settings_guard before update on public.workshop_settings for each row execute function roomlet_private.calendar_change_guard();
revoke all on function roomlet_private.expire_production(),roomlet_private.sync_order_production(),roomlet_private.calendar_change_guard(),public.roomlet_refresh_calendar(),public.roomlet_production_proposal(uuid,date,integer,uuid),public.roomlet_plan_production(uuid,uuid,integer,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.roomlet_refresh_calendar(),public.roomlet_production_proposal(uuid,date,integer,uuid),public.roomlet_plan_production(uuid,uuid,integer,jsonb,uuid) to authenticated;

-- Only transactional RPCs may change planned capacity.
revoke insert,update,delete on public.production_jobs,public.production_updates from authenticated;
drop policy staff_read on public.production_jobs;
create policy staff_read on public.production_jobs for select to authenticated using(roomlet_private.calendar_staff(assigned_to));
drop policy staff_read on public.production_updates;
create policy staff_read on public.production_updates for select to authenticated using(exists(select 1 from public.production_jobs where id=job_id and roomlet_private.calendar_staff(assigned_to)));
create function public.roomlet_calendar_people() returns table(id uuid,name text) language plpgsql stable security definer set search_path='' as $$begin
 perform roomlet_private.require_permission('calendar');
 return query select p.id,coalesce(nullif(p.display_name,''),'Участник мастерской') from public.profiles p where roomlet_private.calendar_maker(p.id) and roomlet_private.calendar_staff(p.id) order by p.display_name;
end $$;
create function public.roomlet_calendar(p_from date,p_to date,p_maker uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare days jsonb;allocations jsonb;appointments jsonb;
begin
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>62 then raise exception 'Invalid calendar range' using errcode='22023';end if;
 if not roomlet_private.calendar_staff(p_maker) then raise exception 'Calendar access required' using errcode='42501';end if;
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.expire_production();
 select jsonb_agg(roomlet_private.calendar_capacity(p_from+n,p_maker) order by n) into days from generate_series(0,p_to-p_from) n;
 select coalesce(jsonb_agg(to_jsonb(a)||jsonb_build_object('title',i.title_snapshot,'order_id',i.order_id,'number',o.number,'item_id',i.id,'planned_minutes',j.planned_minutes,'ready_date',o.ready_date) order by a.work_date),'[]') into allocations
 from public.production_allocations a join public.production_jobs j on j.id=a.job_id join public.order_items i on i.id=j.order_item_id join public.orders o on o.id=i.order_id
 where a.maker_id=p_maker and a.work_date between p_from and p_to and (a.state in ('confirmed','done') or a.state='held' and a.expires_at>now() or a.actual_minutes>0);
 select coalesce(jsonb_agg(to_jsonb(a) order by a.starts_at),'[]') into appointments from public.workshop_appointments a
 where a.maker_id=p_maker and (a.starts_at at time zone a.timezone)::date between p_from and p_to and a.status<>'cancelled';
 return jsonb_build_object('days',days,'allocations',allocations,'appointments',appointments);
end $$;
revoke all on function public.roomlet_calendar_people(),public.roomlet_calendar(date,date,uuid) from public,anon,authenticated;
grant execute on function public.roomlet_calendar_people(),public.roomlet_calendar(date,date,uuid) to authenticated;

create function roomlet_private.require_order_production_plan() returns trigger language plpgsql security definer set search_path='' as $$begin
 if new.status in ('confirmed','in_progress') and old.status is distinct from new.status and exists(
  select 1 from public.order_items i where i.order_id=new.id and i.kind<>'ready' and not exists(
   select 1 from public.production_jobs j where j.order_item_id=i.id and j.status in ('planned','active') and j.planned_minutes>0 and
   (select coalesce(sum(a.minutes),0) from public.production_allocations a where a.job_id=j.id and (a.state in ('confirmed','done') or a.state='held' and a.expires_at>now()))>=j.planned_minutes)) then
  raise exception 'Production plan required before confirmation' using errcode='23514';end if;return new;
end $$;
create trigger require_order_production before update of status on public.orders for each row execute function roomlet_private.require_order_production_plan();
create function roomlet_private.transfer_calendar_records() returns trigger language plpgsql security definer set search_path='' as $$begin
 perform pg_advisory_xact_lock(6141042);
 update public.workshop_appointments set customer_id=new.target_id where customer_id=new.source_id;
 return new;
end $$;
create trigger transfer_calendar_records after insert on roomlet_private.telegram_account_transfers for each row execute function roomlet_private.transfer_calendar_records();
revoke all on function roomlet_private.require_order_production_plan(),roomlet_private.transfer_calendar_records() from public,anon,authenticated;
commit;
