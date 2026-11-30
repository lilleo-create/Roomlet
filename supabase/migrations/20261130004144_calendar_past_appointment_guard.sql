begin;
-- Past appointments retain their original interval and consumed capacity.
do $$ declare body text;needle text:='if p_action=''move'' then';begin
 body:=pg_get_functiondef('public.roomlet_appointment_action(uuid,text,jsonb,uuid)'::regprocedure);
 if position(needle in body)=0 then raise exception 'Unexpected appointment action definition';end if;
 body:=replace(body,needle,needle||' if a.starts_at<=now() then raise exception ''Appointment has started'' using errcode=''23514'';end if;');execute body;
 body:=pg_get_functiondef('public.roomlet_move_slots(uuid,date)'::regprocedure);
 body:=replace(body,'if a.status<>''confirmed'' then','if a.status<>''confirmed'' or a.starts_at<=now() then');execute body;
end $$;
commit;
