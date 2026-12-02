begin;
alter table public.working_hours add column windows jsonb;
alter table public.blocked_periods add column starts_at timestamptz,add column ends_at timestamptz,add column maker_id uuid references public.profiles on delete restrict,add column cancelled_at timestamptz;
alter table public.blocked_periods add constraint personal_interval check ((starts_at is null and ends_at is null) or (starts_at is not null and ends_at is not null and ends_at>starts_at));
alter table public.calendar_events add column block_id uuid references public.blocked_periods on delete restrict;
alter table public.calendar_events drop constraint calendar_events_check;
alter table public.calendar_events add constraint calendar_event_subject check(appointment_id is not null or job_id is not null or block_id is not null);
create policy personal_history_read on public.calendar_events for select to authenticated using(exists(select 1 from public.blocked_periods b where b.id=block_id and (roomlet_private.calendar_staff(b.maker_id) or b.maker_id is null and roomlet_private.has_permission('settings'))));
-- Nullable windows preserve the exact limits saved before interval configuration.
create function roomlet_private.validate_work_windows() returns trigger language plpgsql set search_path='' as $$
declare w jsonb;prior time;total int:=0;
begin
 if new.windows is null then return new;end if;
 if jsonb_typeof(new.windows)<>'array' or jsonb_array_length(new.windows)>8 then raise exception 'Invalid work windows' using errcode='22023';end if;
 for w in select value from jsonb_array_elements(new.windows) order by value->>'start' loop
  if coalesce(w->>'start','')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$' or coalesce(w->>'end','')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$' or (w->>'end')::time<=(w->>'start')::time or prior>(w->>'start')::time then raise exception 'Invalid work windows' using errcode='22023';end if;
  total:=total+extract(epoch from ((w->>'end')::time-(w->>'start')::time))::int/60;prior:=(w->>'end')::time;
 end loop;
 if new.minutes>total then raise exception 'Work windows shorter than daily limit' using errcode='22023';end if;return new;
end $$;
create trigger validate_work_windows before insert or update on public.working_hours for each row execute function roomlet_private.validate_work_windows();
create function roomlet_private.work_ranges(p_day date) returns tstzmultirange language sql stable security definer set search_path='' as $$
 select coalesce(range_agg(tstzrange((p_day+(w->>'start')::time) at time zone s.timezone,(p_day+(w->>'end')::time) at time zone s.timezone,'[)')),'{}'::tstzmultirange)
 from public.working_hours h cross join public.workshop_settings s cross join lateral jsonb_array_elements(h.windows) w where h.weekday=extract(isodow from p_day) and h.minutes>0 and s.id=1
$$;
create function roomlet_private.range_minutes(r tstzmultirange) returns int language sql immutable set search_path='' as $$select coalesce(sum(extract(epoch from (upper(x)-lower(x)))/60),0)::int from unnest(r) x$$;
create or replace function roomlet_private.calendar_capacity(p_day date,p_maker uuid,p_skip_job uuid default null,p_skip_appointment uuid default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare work int;buf int;held int;confirmed int;appointments int;personal int:=0;zone text;blocked boolean;windows jsonb;wr tstzmultirange;ar tstzmultirange;br tstzmultirange;
begin
 select timezone,buffer_minutes into zone,buf from public.workshop_settings where id=1;
 select minutes,h.windows into work,windows from public.working_hours h where weekday=extract(isodow from p_day);work:=coalesce(work,0);
 blocked:=exists(select 1 from public.blocked_periods where cancelled_at is null and starts_at is null and (maker_id is null or maker_id=p_maker) and start_date<=p_day and end_date>=p_day);
 buf:=least(buf,work);
 select coalesce(sum(a.minutes) filter(where a.state='held' and a.expires_at>now()),0)::int,coalesce(sum(case when a.state='released' then a.actual_minutes else greatest(a.minutes,a.actual_minutes) end) filter(where a.state in ('confirmed','done') or a.actual_minutes>0),0)::int into held,confirmed
 from public.production_allocations a left join public.production_jobs j on j.id=a.job_id left join public.order_items i on i.id=j.order_item_id left join public.orders o on o.id=i.order_id
 where a.maker_id=p_maker and a.work_date=p_day and (p_skip_job is null or a.job_id<>p_skip_job) and not coalesce(o.is_test,false);
 select coalesce(range_agg(tstzrange(greatest(starts_at,p_day::timestamp at time zone zone),least(ends_at,(p_day+1)::timestamp at time zone zone),'[)')),'{}'::tstzmultirange) into ar
 from public.workshop_appointments where maker_id=p_maker and status<>'cancelled' and starts_at<((p_day+1)::timestamp at time zone zone) and ends_at>(p_day::timestamp at time zone zone) and (p_skip_appointment is null or id<>p_skip_appointment)
 and not exists(select 1 from public.orders o where o.id=order_id and o.is_test);
 select coalesce(range_agg(tstzrange(starts_at,ends_at,'[)')),'{}'::tstzmultirange) into br from public.blocked_periods where cancelled_at is null and starts_at is not null and (maker_id is null or maker_id=p_maker) and start_date<=p_day and end_date>=p_day;
 if windows is not null then wr:=roomlet_private.work_ranges(p_day);ar:=ar*wr;br:=br*wr;end if;
 appointments:=roomlet_private.range_minutes(ar);personal:=roomlet_private.range_minutes(br-ar);
 if blocked then personal:=greatest(0,work-buf-appointments);end if;
 return jsonb_build_object('day',p_day,'work',work,'buffer',buf,'held',held,'confirmed',confirmed,'appointments',appointments,'personal',personal,
 'free',case when blocked then 0 else greatest(0,work-buf-held-confirmed-appointments-personal) end,'overload',greatest(0,buf+held+confirmed+appointments+personal-work),'blocked',blocked);
end $$;
create function roomlet_private.personal_time_history() returns trigger language plpgsql security definer set search_path='' as $$begin
 insert into public.calendar_events(block_id,actor_id,kind,payload) values(new.id,auth.uid(),case when new.cancelled_at is not null then 'personal_cancelled' when tg_op='INSERT' then 'personal_added' else 'personal_changed' end,jsonb_build_object('before',case when tg_op='UPDATE' then to_jsonb(old) else null end,'after',to_jsonb(new)));return new;
end $$;
create trigger personal_time_history after insert or update on public.blocked_periods for each row execute function roomlet_private.personal_time_history();
revoke all on function roomlet_private.personal_time_history() from public,anon,authenticated;
-- Existing writes remain protected; partial blocks use the final transaction state.
drop trigger block_production_conflict on public.blocked_periods;
drop trigger calendar_block_guard on public.blocked_periods;
create function roomlet_private.personal_time_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare zone text;d date;person uuid;s timestamptz;e timestamptz;
begin
 perform pg_advisory_xact_lock(6141042);if new.cancelled_at is not null then return new;end if;
 select timezone into zone from public.workshop_settings where id=1;
 if new.starts_at is not null then
  if (new.starts_at at time zone zone)::date<>new.start_date or (new.ends_at at time zone zone)::date<>new.end_date then raise exception 'Invalid personal interval' using errcode='22023';end if;
  for d in select generate_series(new.start_date,new.end_date,'1 day')::date loop
   if exists(select 1 from public.working_hours where weekday=extract(isodow from d) and minutes>0 and windows is null) then raise exception 'Configure work windows first' using errcode='22023';end if;
  end loop;
 end if;
 s:=coalesce(new.starts_at,new.start_date::timestamp at time zone zone);e:=coalesce(new.ends_at,(new.end_date+1)::timestamp at time zone zone);
 if exists(select 1 from public.workshop_appointments a where (new.maker_id is null or a.maker_id=new.maker_id) and a.status='confirmed' and a.starts_at<e and a.ends_at>s)
 or exists(select 1 from public.production_jobs j where (new.maker_id is null or j.assigned_to=new.maker_id) and j.status in ('planned','active') and j.starts_at<e and j.ends_at>s) then raise exception 'Review scheduled events before personal time' using errcode='23514';end if;
 for person in select p.id from public.profiles p where roomlet_private.calendar_maker(p.id) and (new.maker_id is null or p.id=new.maker_id) loop
  for d in select generate_series(new.start_date,new.end_date,'1 day')::date loop
   if (roomlet_private.calendar_capacity(d,person)->>'overload')::int>0 then raise exception 'Review scheduled capacity before personal time' using errcode='23514';end if;
  end loop;
 end loop;return new;
end $$;
create trigger personal_time_guard after insert or update on public.blocked_periods for each row execute function roomlet_private.personal_time_guard();
-- Keep reasons private. Makers may manage only their own personal events via RPC.
drop policy staff_read on public.blocked_periods;
create policy calendar_blocks_read on public.blocked_periods for select to authenticated using(roomlet_private.calendar_staff(maker_id) or maker_id is null and roomlet_private.has_permission('calendar'));
revoke delete on public.blocked_periods from authenticated;
create function public.roomlet_personal_time(p_id uuid,p_data jsonb,p_key uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare person uuid;result uuid;prior roomlet_private.calendar_receipts;b public.blocked_periods;zone text;d date;last_day date;s timestamptz;e timestamptz;
begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.require_permission('calendar');
 if p_key is null or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid personal time' using errcode='22023';end if;
 select * into prior from roomlet_private.calendar_receipts where actor_id=auth.uid() and request_id=p_key;
 if found then if prior.operation<>'personal' or prior.payload<>jsonb_build_object('id',p_id,'data',p_data) then raise exception 'Request key reused' using errcode='22023';end if;return prior.result_id;end if;
 if p_id is not null then select * into b from public.blocked_periods where id=p_id for update;if not found then raise exception 'Personal time missing' using errcode='22023';end if;
  if not (roomlet_private.calendar_staff(b.maker_id) or b.maker_id is null and roomlet_private.has_permission('settings')) then raise exception 'Calendar access required' using errcode='42501';end if;
 end if;
 if coalesce((p_data->>'cancel')::boolean,false) then
  if p_id is null then raise exception 'Personal time missing' using errcode='22023';end if;
  update public.blocked_periods set cancelled_at=coalesce(cancelled_at,now()) where id=p_id;result:=p_id;
 else
  person:=nullif(p_data->>'maker_id','')::uuid;
  if not coalesce(roomlet_private.calendar_staff(person) and roomlet_private.calendar_maker(person),false) then raise exception 'Calendar access required' using errcode='42501';end if;
  d:=(p_data->>'start_date')::date;last_day:=(p_data->>'end_date')::date;
  if d is null or last_day is null or last_day<d or last_day-d>366 or length(coalesce(p_data->>'reason',''))>200 then raise exception 'Invalid personal dates' using errcode='22023';end if;
  select timezone into zone from public.workshop_settings where id=1;
  if nullif(p_data->>'start','') is not null or nullif(p_data->>'end','') is not null then
   if coalesce(p_data->>'start','')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$' or coalesce(p_data->>'end','')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Invalid personal time' using errcode='22023';end if;
   s:=(d+(p_data->>'start')::time) at time zone zone;e:=(last_day+(p_data->>'end')::time) at time zone zone;
  end if;
  if p_id is null then insert into public.blocked_periods(start_date,end_date,reason,maker_id,starts_at,ends_at) values(d,last_day,coalesce(p_data->>'reason',''),person,s,e) returning id into result;
  else update public.blocked_periods set start_date=d,end_date=last_day,reason=coalesce(p_data->>'reason',''),maker_id=person,starts_at=s,ends_at=e,cancelled_at=null where id=p_id;result:=p_id;end if;
 end if;

 insert into roomlet_private.calendar_receipts values(auth.uid(),p_key,'personal',jsonb_build_object('id',p_id,'data',p_data),result,now());return result;
end $$;
-- Extend existing optimistic settings save, retaining its exact validation and locks.
alter function public.save_workshop_section(text,jsonb,timestamptz) rename to save_workshop_section_base;
alter function public.save_workshop_section_base(text,jsonb,timestamptz) set schema roomlet_private;
create function public.save_workshop_section(p_section text,p_value jsonb,p_version timestamptz) returns timestamptz language plpgsql security definer set search_path='' as $$
declare clean jsonb:=p_value;d jsonb;stamp timestamptz;
begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.require_manager();
 if p_section='schedule' then
  perform 1 from public.workshop_settings where id=1 and updated_at=p_version for update;if not found then raise exception 'Settings changed; reload' using errcode='40001';end if;
  clean:=jsonb_set(p_value,'{days}',(select jsonb_agg(x-'windows') from jsonb_array_elements(p_value->'days') x));
  for d in select value from jsonb_array_elements(p_value->'days') loop
   if d?'windows' then update public.working_hours set minutes=(d->>'minutes')::int,preferred_minutes=(d->>'preferred_minutes')::int,windows=nullif(d->'windows','null'::jsonb) where weekday=(d->>'weekday')::int;end if;
  end loop;
 end if;
 stamp:=roomlet_private.save_workshop_section_base(p_section,clean,p_version);
 if p_section='schedule' then for d in select value from jsonb_array_elements(p_value->'days') loop
  if d?'windows' then update public.working_hours set windows=nullif(d->'windows','null'::jsonb) where weekday=(d->>'weekday')::int;end if;
 end loop;end if;return stamp;
end $$;
do $$declare body text;begin
 body:=pg_get_functiondef('roomlet_private.calendar_change_guard()'::regprocedure);
 body:=replace(body,'new.minutes is distinct from old.minutes','new.minutes is distinct from old.minutes or new.windows is distinct from old.windows');execute body;
 body:=pg_get_functiondef('public.roomlet_calendar(date,date,uuid)'::regprocedure);
 body:=replace(body,'and (a.state in', 'and not o.is_test and (a.state in');
 body:=replace(body,$find$'appointments',appointments)$find$,$replacement$'appointments',appointments,'blocks',(select coalesce(jsonb_agg(to_jsonb(b) order by b.start_date),'[]') from public.blocked_periods b where b.cancelled_at is null and (b.maker_id is null or b.maker_id=p_maker) and b.start_date<=p_to and b.end_date>=p_from))$replacement$);execute body;
end $$;
revoke all on function roomlet_private.validate_work_windows(),roomlet_private.work_ranges(date),roomlet_private.range_minutes(tstzmultirange),roomlet_private.personal_time_guard(),roomlet_private.save_workshop_section_base(text,jsonb,timestamptz),public.roomlet_personal_time(uuid,jsonb,uuid),public.save_workshop_section(text,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.roomlet_personal_time(uuid,jsonb,uuid),public.save_workshop_section(text,jsonb,timestamptz) to authenticated;
notify pgrst,'reload schema';
commit;
