begin;
create or replace function public.roomlet_team_member(p_user_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$begin
  perform roomlet_private.require_manager();
  return (select jsonb_build_object('user_id',p.id,'display_name',coalesce(nullif(p.display_name,''),(select i.identity_data->>'name' from auth.identities i where i.user_id=p.id and i.provider='custom:roomlet-telegram' limit 1),''),'member_role',p.role,'permissions',p.maker_permissions,'updated_at',p.updated_at)
    from public.profiles p where p.id=p_user_id);
end $$;
commit;
