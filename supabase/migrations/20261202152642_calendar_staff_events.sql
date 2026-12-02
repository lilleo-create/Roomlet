begin;
alter table public.production_jobs add column title text check(length(title)<=200);
alter table public.workshop_appointments alter column customer_id drop not null;
alter table public.workshop_appointments add column client_name text not null default '' check(length(client_name)<=120);
create function public.roomlet_internal_plan(p_job uuid,p_title text,p_maker uuid,p_minutes int,p_allocations jsonb,p_key uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare j public.production_jobs;prior roomlet_private.calendar_receipts;payload jsonb;result uuid;part jsonb;d date;amount int;total int:=0;actual int;zone text;
begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.require_permission('calendar');perform roomlet_private.expire_production();
 if not coalesce(roomlet_private.calendar_staff(p_maker) and roomlet_private.calendar_maker(p_maker),false) then raise exception 'Calendar access required' using errcode='42501';end if;
 payload:=jsonb_build_object('job',p_job,'title',p_title,'maker',p_maker,'minutes',p_minutes,'allocations',p_allocations);
 select * into prior from roomlet_private.calendar_receipts where actor_id=auth.uid() and request_id=p_key;
 if found then if prior.operation<>'internal_plan' or prior.payload<>payload then raise exception 'Idempotency conflict' using errcode='22023';end if;return prior.result_id;end if;
 if p_key is null or p_title is null or length(btrim(p_title)) not between 1 and 200 or p_minutes is null or p_minutes not between 1 and 100000 or jsonb_typeof(p_allocations) is distinct from 'array' or jsonb_array_length(p_allocations) not between 1 and 366 then raise exception 'Invalid production plan' using errcode='22023';end if;
 if p_job is not null then select * into j from public.production_jobs where id=p_job for update;if not found or j.order_item_id is not null or j.status in ('cancelled','done') or not roomlet_private.calendar_staff(j.assigned_to) then raise exception 'Job access required' using errcode='42501';end if;end if;
 select timezone into zone from public.workshop_settings where id=1;
 select coalesce(sum(actual_minutes),0) into actual from public.production_allocations where job_id=p_job;
 if (select count(distinct value->>'day') from jsonb_array_elements(p_allocations))<>jsonb_array_length(p_allocations) then raise exception 'Duplicate allocation date' using errcode='22023';end if;
 for part in select value from jsonb_array_elements(p_allocations) loop
  d:=(part->>'day')::date;amount:=(part->>'minutes')::int;
  if d is null or d<(now() at time zone zone)::date or d>(now() at time zone zone)::date+730 or amount is null or amount not between 1 and 1440 then raise exception 'Invalid allocation' using errcode='22023';end if;total:=total+amount;
 end loop;
 if total+actual<>p_minutes then raise exception 'Allocation total must equal remaining planned minutes' using errcode='22023';end if;
 if p_job is null then insert into public.production_jobs(title,assigned_to,stage,planned_minutes) values(btrim(p_title),p_maker,'assembly',p_minutes) returning id into result;else result:=p_job;end if;
 update public.production_allocations set state=case when actual_minutes>0 then 'done' else 'released' end,minutes=case when actual_minutes>0 then actual_minutes else minutes end where job_id=result and state in ('held','confirmed');
 for part in select value from jsonb_array_elements(p_allocations) loop
  d:=(part->>'day')::date;amount:=(part->>'minutes')::int;
  if amount>(roomlet_private.calendar_capacity(d,p_maker)->>'free')::int then raise exception 'Insufficient capacity' using errcode='23514';end if;
  insert into public.production_allocations(job_id,maker_id,work_date,minutes,state) values(result,p_maker,d,amount,'confirmed');
 end loop;
 update public.production_jobs set title=btrim(p_title),assigned_to=p_maker,planned_minutes=p_minutes where id=result;
 insert into public.calendar_events(job_id,actor_id,kind,payload) values(result,auth.uid(),'internal_plan',payload);
 insert into roomlet_private.calendar_receipts values(auth.uid(),p_key,'internal_plan',payload,result,now());return result;
end $$;
create function public.roomlet_staff_appointment(p_id uuid,p_data jsonb,p_key uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare person uuid;oid uuid;customer uuid;v_kind text;zone text;d date;s timestamptz;e timestamptz;duration int;prior roomlet_private.calendar_receipts;payload jsonb;result uuid;a public.workshop_appointments;
begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.require_permission('calendar');perform roomlet_private.expire_production();
 person:=nullif(p_data->>'maker_id','')::uuid;
 if not coalesce(roomlet_private.calendar_staff(person) and roomlet_private.calendar_maker(person),false) then raise exception 'Calendar access required' using errcode='42501';end if;
 payload:=jsonb_build_object('id',p_id,'data',p_data);select * into prior from roomlet_private.calendar_receipts where actor_id=auth.uid() and request_id=p_key;
 if found then if prior.operation<>'staff_appointment' or prior.payload<>payload then raise exception 'Idempotency conflict' using errcode='22023';end if;return prior.result_id;end if;
 if p_id is not null then select * into a from public.workshop_appointments where id=p_id for update;if not found or a.status<>'confirmed' or a.starts_at<=now() or not roomlet_private.calendar_staff(a.maker_id) then raise exception 'Appointment access required' using errcode='42501';end if;
  if (p_data->>'version')::int is distinct from a.version then raise exception 'Appointment changed; reload' using errcode='40001';end if;
 end if;
 v_kind:=p_data->>'kind';oid:=nullif(p_data->>'order_id','')::uuid;duration:=(p_data->>'duration')::int;d:=(p_data->>'day')::date;
 if p_key is null or v_kind is null or v_kind not in ('consultation','sketch','pickup') or duration is null or duration not in (15,30,60) or d is null or coalesce(p_data->>'start','')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$' or length(coalesce(p_data->>'topic','')) not between 1 and 500 or length(coalesce(p_data->>'client_name','')) not between 1 and 120 or length(coalesce(p_data->>'contact',''))>200 then raise exception 'Invalid appointment' using errcode='22023';end if;
 if p_id is not null then if v_kind is distinct from a.kind or oid is distinct from a.order_id then raise exception 'Appointment context changed' using errcode='22023';end if;customer:=a.customer_id;end if;
 if v_kind<>'consultation' and oid is null then raise exception 'Order required' using errcode='22023';end if;
 if oid is not null then
  if not roomlet_private.manage_order(oid) then raise exception 'Order access required' using errcode='42501';end if;
  select customer_id into customer from public.orders where id=oid and not is_test and status not in ('cancelled','delivered') and (v_kind<>'pickup' or delivery->>'method'='pickup' and status='ready');if not found then raise exception 'Order unavailable' using errcode='22023';end if;
 end if;
 select timezone into zone from public.workshop_settings where id=1;s:=(d+(p_data->>'start')::time) at time zone zone;e:=s+make_interval(mins=>duration);
 if s<=now() or s>now()+interval '730 days' or not roomlet_private.work_ranges(d) @> tstzrange(s,e,'[)') then raise exception 'Slot unavailable: configure work windows' using errcode='23514';end if;
 if exists(select 1 from public.blocked_periods b where b.cancelled_at is null and (b.maker_id is null or b.maker_id=person) and coalesce(b.starts_at,b.start_date::timestamp at time zone zone)<e and coalesce(b.ends_at,(b.end_date+1)::timestamp at time zone zone)>s)
 or exists(select 1 from public.workshop_appointments where maker_id=person and status<>'cancelled' and starts_at<e and ends_at>s and (p_id is null or id<>p_id)) then raise exception 'Slot unavailable' using errcode='23514';end if;
 if (roomlet_private.calendar_capacity(d,person,null,p_id)->>'free')::int<duration then raise exception 'Insufficient capacity' using errcode='23514';end if;
 if p_id is null then insert into public.workshop_appointments(customer_id,maker_id,order_id,kind,topic,contact,starts_at,ends_at,timezone,client_name) values(customer,person,oid,v_kind,p_data->>'topic',coalesce(p_data->>'contact',''),s,e,zone,p_data->>'client_name') returning id into result;
 else update public.workshop_appointments set customer_id=customer,maker_id=person,order_id=oid,kind=v_kind,topic=p_data->>'topic',contact=coalesce(p_data->>'contact',''),starts_at=s,ends_at=e,timezone=zone,client_name=p_data->>'client_name',version=version+1 where id=p_id;result:=p_id;end if;
 insert into public.calendar_events(appointment_id,actor_id,kind,payload) values(result,auth.uid(),case when p_id is null then 'staff_booked' else 'staff_moved' end,jsonb_build_object('starts_at',s,'ends_at',e));
 insert into roomlet_private.calendar_receipts values(auth.uid(),p_key,'staff_appointment',payload,result,now());return result;
end $$;
-- Existing ordered work and internal jobs share the same agenda and capacity.
do $$declare body text;begin
 body:=pg_get_functiondef('public.roomlet_calendar(date,date,uuid)'::regprocedure);
 body:=replace(body,'''title'',i.title_snapshot','''title'',coalesce(i.title_snapshot,j.title,''Изготовление'')');
 body:=replace(body,'join public.order_items i on','left join public.order_items i on');body:=replace(body,'join public.orders o on','left join public.orders o on');body:=replace(body,'not o.is_test','not coalesce(o.is_test,false)');execute body;
end $$;
revoke all on function public.roomlet_internal_plan(uuid,text,uuid,int,jsonb,uuid),public.roomlet_staff_appointment(uuid,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.roomlet_internal_plan(uuid,text,uuid,int,jsonb,uuid),public.roomlet_staff_appointment(uuid,jsonb,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
