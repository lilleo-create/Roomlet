begin;
-- Validate full settings shape, keep writes serial with capacity decisions.
alter function public.roomlet_save_booking_settings(jsonb) rename to roomlet_save_booking_settings_base;
alter function public.roomlet_save_booking_settings_base(jsonb) set schema roomlet_private;
revoke all on function roomlet_private.roomlet_save_booking_settings_base(jsonb) from public,anon,authenticated;
create function public.roomlet_save_booking_settings(p_config jsonb) returns void language plpgsql security definer set search_path='' as $$
declare w jsonb;rows jsonb;
begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.require_manager();
 if p_config is null or jsonb_typeof(p_config)<>'object' or not(p_config ?& array['enabled','maker_id','duration','daily_limit','min_lead_minutes','windows','pickup_windows'])
 or jsonb_typeof(p_config->'enabled')<>'boolean' or jsonb_typeof(p_config->'duration')<>'number'
 or (p_config->>'duration')::int not in (15,30,60) then raise exception 'Invalid booking settings' using errcode='22023';end if;
 foreach rows in array array[p_config->'windows',p_config->'pickup_windows'] loop
  if jsonb_typeof(rows)<>'array' then raise exception 'Invalid windows' using errcode='22023';end if;
  for w in select value from jsonb_array_elements(rows) loop
   if not(w ?& array['weekday','start','end']) or (w->>'weekday') is null or (w->>'start') is null or (w->>'end') is null then raise exception 'Invalid windows' using errcode='22023';end if;
  end loop;
 end loop;
 perform id from public.profiles where id=nullif(p_config->>'maker_id','')::uuid for share;
 perform roomlet_private.roomlet_save_booking_settings_base(p_config);
end $$;
revoke all on function public.roomlet_save_booking_settings(jsonb) from public,anon,authenticated;
grant execute on function public.roomlet_save_booking_settings(jsonb) to authenticated;
create or replace function roomlet_private.calendar_identity() returns void language plpgsql security definer set search_path='' as $$begin
 perform id from public.profiles where id=auth.uid() for share;
 if auth.uid() is null or not exists(select 1 from auth.users u where u.id=auth.uid() and (u.banned_until is null or u.banned_until<now())
 and (u.email_confirmed_at is not null or exists(select 1 from auth.identities i where i.user_id=u.id and i.provider='custom:roomlet-telegram'))) then raise exception 'Verified account required' using errcode='42501';end if;
 perform id from public.profiles where id=nullif(roomlet_private.booking_config()->>'maker_id','')::uuid for share;
end $$;
create unique index one_active_order_appointment on public.workshop_appointments(order_id,kind) where order_id is not null and status='confirmed';
-- Refresh expired production reservations wherever an order is viewed/changed.
alter function public.roomlet_refresh_orders() rename to roomlet_refresh_orders_base;
alter function public.roomlet_refresh_orders_base() set schema roomlet_private;
revoke all on function roomlet_private.roomlet_refresh_orders_base() from public,anon,authenticated;
create function public.roomlet_refresh_orders() returns void language plpgsql security definer set search_path='' as $$begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501';end if;
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.expire_production();perform roomlet_private.roomlet_refresh_orders_base();
end $$;
revoke all on function public.roomlet_refresh_orders() from public,anon,authenticated;
grant execute on function public.roomlet_refresh_orders() to authenticated;
-- Preserve past work separately from future plans; recording an overrun exposes
-- overload, it never silently consumes a neighbour's reservation.
create function public.roomlet_record_production(p_allocation uuid,p_actual integer,p_key uuid) returns void language plpgsql security definer set search_path='' as $$
declare a public.production_allocations;j public.production_jobs;prior roomlet_private.calendar_receipts;payload jsonb;
begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.require_permission('calendar');
 select * into strict a from public.production_allocations where id=p_allocation for update;
 select * into strict j from public.production_jobs where id=a.job_id;
 if not roomlet_private.calendar_staff(a.maker_id) then raise exception 'Calendar access required' using errcode='42501';end if;
 payload:=jsonb_build_object('allocation',p_allocation,'actual',p_actual);
 select * into prior from roomlet_private.calendar_receipts where actor_id=auth.uid() and request_id=p_key;
 if found then if prior.operation<>'actual' or prior.payload<>payload then raise exception 'Idempotency conflict' using errcode='22023';end if;return;end if;
 if p_key is null or p_actual is null or p_actual not between 0 and 1440 or a.state not in ('confirmed','done')
 or a.work_date>(now() at time zone (select timezone from public.workshop_settings where id=1))::date then raise exception 'Invalid actual time' using errcode='23514';end if;
 update public.production_allocations set actual_minutes=p_actual,updated_at=now() where id=p_allocation;
 update public.production_jobs set actual_minutes=(select sum(actual_minutes) from public.production_allocations where job_id=j.id) where id=j.id;
 insert into public.calendar_events(job_id,actor_id,kind,payload) values(j.id,auth.uid(),'actual',payload);
 insert into roomlet_private.calendar_receipts values(auth.uid(),p_key,'actual',payload,a.job_id,now());
end $$;
revoke all on function public.roomlet_record_production(uuid,integer,uuid) from public,anon,authenticated;
grant execute on function public.roomlet_record_production(uuid,integer,uuid) to authenticated;
commit;
