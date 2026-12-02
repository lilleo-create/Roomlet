-- Keep historical workshop-wide closures workshop-wide when a manager edits them.
do $$ declare body text;old text:=$old$if not coalesce(roomlet_private.calendar_staff(person) and roomlet_private.calendar_maker(person),false) then$old$;begin
 body:=pg_get_functiondef('public.roomlet_personal_time(uuid,jsonb,uuid)'::regprocedure);
 if position(old in body)=0 then raise exception 'Personal-time guard changed';end if;
 body:=replace(body,old,$new$if not coalesce((person is null and p_id is not null and b.maker_id is null and roomlet_private.has_permission('settings')) or (person is not null and roomlet_private.calendar_staff(person) and roomlet_private.calendar_maker(person)),false) then$new$);
 execute body;
end $$;
