-- The legacy desired-date picker respects only active workshop-wide full-day closures.
-- Individual/time-specific events are handled by the shared capacity/slot APIs.
do $$ declare body text;old text:=$old$from public.blocked_periods b where daterange$old$;begin
 body:=pg_get_functiondef('roomlet_private.availability()'::regprocedure);
 if position(old in body)=0 then raise exception 'Legacy availability changed';end if;
 execute replace(body,old,'from public.blocked_periods b where b.cancelled_at is null and b.starts_at is null and b.maker_id is null and daterange');
end $$;

-- Time outside a non-working day cannot consume its zero capacity.
do $$ declare body text;old text:='if windows is not null then wr:=';begin
 body:=pg_get_functiondef('roomlet_private.calendar_capacity(date,uuid,uuid,uuid)'::regprocedure);
 if position(old in body)=0 then raise exception 'Capacity interval guard changed';end if;
 execute replace(body,old,'if windows is not null or work=0 then wr:=');
end $$;
