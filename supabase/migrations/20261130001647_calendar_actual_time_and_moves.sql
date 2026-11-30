begin;
-- A suggested replacement frees planned minutes, never previously recorded work.
do $$ declare body text;needle text:='free:=(roomlet_private.calendar_capacity(d,p_maker,p_job)->>''free'')::int;';begin
 body:=pg_get_functiondef('public.roomlet_production_proposal(uuid,date,integer,uuid)'::regprocedure);
 if position(needle in body)=0 then raise exception 'Unexpected production proposal definition';end if;
 body:=replace(body,needle,needle||' if p_job is not null then free:=greatest(0,free-(select coalesce(sum(actual_minutes),0)::int from public.production_allocations where job_id=p_job and maker_id=p_maker and work_date=d));end if;');execute body;
 body:=pg_get_functiondef('public.roomlet_calendar(date,date,uuid)'::regprocedure);
 body:=replace(body,'''planned_minutes'',j.planned_minutes','''planned_minutes'',j.planned_minutes,''job_actual_minutes'',coalesce(j.actual_minutes,0)');execute body;
end $$;
create function public.roomlet_move_slots(p_id uuid,p_day date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a public.workshop_appointments;
begin
 select * into a from public.workshop_appointments where id=p_id;
 if a.id is null or auth.uid() is null or (a.customer_id<>auth.uid() and not roomlet_private.calendar_staff(a.maker_id)) then raise exception 'Appointment access required' using errcode='42501';end if;
 if a.status<>'confirmed' then return '[]';end if;
 return roomlet_private.booking_slots(p_day,a.kind,a.order_id,a.id);
end $$;
revoke all on function public.roomlet_move_slots(uuid,date) from public,anon,authenticated;
grant execute on function public.roomlet_move_slots(uuid,date) to authenticated;

do $$ declare body text;begin
 body:=pg_get_functiondef('roomlet_private.roomlet_save_booking_settings_base(jsonb)'::regprocedure);
 body:=replace(body,'prev is distinct from p_config and exists','(prev->''windows'',prev->''pickup_windows'',prev->''maker_id'') is distinct from (p_config->''windows'',p_config->''pickup_windows'',p_config->''maker_id'') and exists');execute body;
 body:=pg_get_functiondef('public.roomlet_appointment_action(uuid,text,jsonb,uuid)'::regprocedure);
 body:=replace(body,'if a.customer_id=auth.uid() and a.ends_at<now() and not roomlet_private.calendar_staff(a.maker_id) then','if a.starts_at<=now() then');execute body;
end $$;

create function roomlet_private.sync_order_appointments() returns trigger language plpgsql security definer set search_path='' as $$
declare a record;
begin
 if new.status is distinct from old.status and new.status in ('cancelled','delivered') then
  for a in select id,starts_at,kind from public.workshop_appointments where order_id=new.id and status='confirmed' and (new.status='cancelled' or kind='pickup') for update loop
   if a.starts_at>now() then
    update public.workshop_appointments set status='cancelled',version=version+1,updated_at=now() where id=a.id;
    insert into public.calendar_events(appointment_id,actor_id,kind,payload) values(a.id,auth.uid(),'order_closed',jsonb_build_object('order_status',new.status));
   elsif new.status='delivered' and a.kind='pickup' then
    update public.workshop_appointments set status='completed',version=version+1,updated_at=now() where id=a.id;
   end if;
  end loop;
 end if;return new;
end $$;
create trigger order_appointments_sync after update of status on public.orders for each row execute function roomlet_private.sync_order_appointments();
revoke all on function roomlet_private.sync_order_appointments() from public,anon,authenticated;
commit;
