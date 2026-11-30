begin;
-- PostgREST must allow the row lock used by require_permission.
alter function public.roomlet_calendar_people() volatile;
notify pgrst, 'reload schema';
commit;
