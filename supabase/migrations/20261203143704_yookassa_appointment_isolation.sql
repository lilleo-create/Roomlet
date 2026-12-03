begin;
create function roomlet_private.payment_appointment_guard() returns trigger language plpgsql security definer set search_path='' as $$begin
 if exists(select 1 from public.orders where id=new.order_id and payment_sandbox) then raise exception 'Sandbox cannot reserve appointments';end if;
 return new;
end $$;
revoke all on function roomlet_private.payment_appointment_guard() from public,anon,authenticated;
create trigger payment_appointment_guard before insert or update on public.workshop_appointments for each row execute function roomlet_private.payment_appointment_guard();
commit;
