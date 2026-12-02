begin;
-- Manual appointments have no customer account. SQL NULL must not bypass ownership checks.
do $$declare body text;fn text;needle text;begin
 foreach fn in array array['public.roomlet_move_slots(uuid,date)','public.roomlet_appointment_action(uuid,text,jsonb,uuid)'] loop
  body:=pg_get_functiondef(fn::regprocedure);needle:='a.customer_id<>auth.uid()';
  if position(needle in body)=0 then raise exception 'Unexpected appointment ownership guard';end if;
  execute replace(body,needle,'a.customer_id is distinct from auth.uid()');
 end loop;
 body:=pg_get_functiondef('roomlet_private.booking_slots(date,text,uuid,uuid)'::regprocedure);
 needle:='and not exists(select 1 from public.workshop_appointments where maker_id=person';
 if position(needle in body)=0 then raise exception 'Unexpected appointment slot guard';end if;
 body:=replace(body,needle,$guard$and (not exists(select 1 from public.working_hours where weekday=extract(isodow from p_day) and windows is not null) or roomlet_private.work_ranges(p_day) @> tstzrange(at_time,at_time+make_interval(mins=>duration),'[)'))
   and not exists(select 1 from public.blocked_periods b where b.cancelled_at is null and (b.maker_id is null or b.maker_id=person) and coalesce(b.starts_at,b.start_date::timestamp at time zone zone)<at_time+make_interval(mins=>duration) and coalesce(b.ends_at,(b.end_date+1)::timestamp at time zone zone)>at_time)
   and not exists(select 1 from public.workshop_appointments where maker_id=person$guard$);execute body;
 body:=pg_get_functiondef('public.roomlet_calendar(date,date,uuid)'::regprocedure);
 body:=replace(body,'at time zone a.timezone','at time zone (select timezone from public.workshop_settings where id=1)');
 body:=replace(body,$find$a.status<>'cancelled';$find$,$replace$a.status<>'cancelled' and not exists(select 1 from public.orders o where o.id=a.order_id and o.is_test);$replace$);execute body;
end $$;
notify pgrst,'reload schema';
commit;
