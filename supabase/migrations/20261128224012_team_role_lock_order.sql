begin;
-- Legacy email grants follow the same advisory-before-profile lock order as card changes.
create or replace function roomlet_private.grant_maker_access(p_email text) returns void
language plpgsql security definer set search_path='' as $$
declare target uuid; begin
  perform pg_advisory_xact_lock(6141041);
  perform roomlet_private.require_manager();
  select id into strict target from auth.users where lower(email)=lower(btrim(p_email)) and email_confirmed_at is not null;
  perform roomlet_private.grant_maker_by_id(target);
end $$;
commit;
