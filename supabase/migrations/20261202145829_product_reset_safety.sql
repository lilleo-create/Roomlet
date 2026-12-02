begin;
-- Retain historical test orders, but close the former public-store staff bypass.
do $$ declare definition text; begin
 definition:=pg_get_functiondef('public.roomlet_checkout(uuid,jsonb)'::regprocedure);
 if position('if testing then perform roomlet_private.require_manager();end if;' in definition)=0 then
   raise exception 'Checkout changed; review safety migration';
 end if;
 definition:=replace(definition,'if testing then perform roomlet_private.require_manager();end if;',
   'if testing then raise exception ''Test checkout is closed'' using errcode=''42501'';end if;');
 execute definition;
 definition:=pg_get_functiondef('public.roomlet_checkout_settings()'::regprocedure);
 if position('''test_allowed'',coalesce(roomlet_private.has_permission(''finances''),false)' in definition)=0 then
   raise exception 'Checkout settings changed; review safety migration';
 end if;
 execute replace(definition,'''test_allowed'',coalesce(roomlet_private.has_permission(''finances''),false)', '''test_allowed'',false');
end $$;
notify pgrst,'reload schema';
commit;
