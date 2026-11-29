begin;
-- Staff QA uses only marked sample products. Commercial gates and workshop settings remain untouched.
alter table public.orders add column is_test boolean not null default false;
create or replace function public.roomlet_checkout(p_key uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare cfg public.workshop_settings; prior roomlet_private.commerce_receipts; target uuid:=gen_random_uuid(); line jsonb; p record; qty int; n int; curr text; amount bigint:=0; deposit bigint:=0; mode text; snap jsonb; testing boolean:=coalesce(p_data->'test_order'='true'::jsonb,false);
begin
 perform pg_advisory_xact_lock(6141042);
 if auth.uid() is null or not roomlet_private.active_login_session() then raise exception 'Sign in required' using errcode='42501';end if;
 if p_key is null or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid request' using errcode='22023';end if;
 if testing then perform roomlet_private.require_manager();end if;
 select * into prior from roomlet_private.commerce_receipts where actor_id=auth.uid() and request_id=p_key;
 if found then if prior.operation<>'checkout' or prior.payload<>p_data then raise exception 'Idempotency conflict' using errcode='22023';end if;return prior.order_id;end if;
 select * into cfg from public.workshop_settings where id=1 for share;
 if not testing and (not cfg.commerce_released or not coalesce((cfg.business_settings#>>'{orders,enabled}')::boolean,false)) then raise exception 'Sales are closed' using errcode='42501';end if;
 perform roomlet_private.check_contact(p_data->'contact',p_data->'delivery',exists(select 1 from auth.identities where user_id=auth.uid() and provider='custom:roomlet-telegram'));
 if not coalesce((cfg.business_settings#>>array['delivery',p_data#>>'{delivery,method}'])::boolean,true) then raise exception 'Delivery unavailable' using errcode='22023';end if;
 if jsonb_typeof(p_data->'lines') is distinct from 'array' or jsonb_array_length(p_data->'lines') not between 1 and 30 then raise exception 'Invalid cart' using errcode='22023';end if;
 perform roomlet_private.expire_order_reservations();snap:=roomlet_private.order_snapshot();
 insert into public.orders(id,customer_id,currency,total_minor,contact,delivery,terms,desired_date,created_by,is_test)
 values(target,auth.uid(),'RUB',0,p_data->'contact',p_data->'delivery',snap,nullif(p_data->>'desired_date','')::date,auth.uid(),testing);
 if nullif(p_data->>'desired_date','')::date < (now() at time zone cfg.timezone)::date then raise exception 'Invalid dates' using errcode='22023';end if;
 for line in select x from jsonb_array_elements(p_data->'lines') x order by x->>'slug',x->>'mode' loop
  qty:=(line->>'quantity')::int;mode:=line->>'mode';
  if qty is null or qty not between 1 and 20 or mode is null or mode not in ('ready','made') then raise exception 'Invalid quantity' using errcode='22023';end if;
  if not testing and not coalesce((cfg.business_settings#>>array['orders',mode])::boolean,false) then raise exception 'Order type unavailable' using errcode='22023';end if;
  select a.*,o.price_minor,o.currency,o.made_to_order,o.requires_sketch into p from public.products a join public.product_offers o on o.product_id=a.id
  where a.slug=line->>'slug' and a.status='published' and a.catalog_stage='active' and a.is_demo=testing for share of a,o;
  if not found then raise exception 'Product unavailable' using errcode='22023';end if;
  if (line->>'expected_price')::bigint is distinct from p.price_minor then raise exception 'Price changed' using errcode='40001';end if;
  if curr is not null and curr<>p.currency then raise exception 'Mixed currencies' using errcode='22023';end if;curr:=p.currency;
  if mode='made' and not p.made_to_order then raise exception 'Product unavailable' using errcode='22023';end if;
  if mode='ready' and (select count(*) from public.product_units where product_id=p.id and status='available') < qty+coalesce((select sum(quantity) from public.order_items where order_id=target and product_id=p.id and kind='ready'),0) then raise exception 'Stock unavailable' using errcode='23514';end if;
  for n in 1..qty loop
   insert into public.order_items(order_id,product_id,title_snapshot,kind,quantity,unit_price_minor,details_snapshot)
   values(target,p.id,p.title,case when mode='made' then 'made_to_order' else 'ready' end,1,p.price_minor,jsonb_build_object('description',p.description,'dimensions',p.dimensions,'materials',p.materials,'requires_sketch',p.requires_sketch));
  end loop;
  amount:=amount+p.price_minor*qty;deposit:=deposit+case when mode='ready' then p.price_minor*qty else ceil(p.price_minor*qty/2.0)::bigint end;
 end loop;
 update public.orders set currency=curr,total_minor=amount,deposit_minor=deposit,production_status=case when exists(select 1 from public.order_items where order_id=target and kind<>'ready') then 'pending' else 'none' end where id=target;
 insert into public.order_terms values(target,1,snap,auth.uid(),clock_timestamp());
 insert into public.order_events(order_id,actor_id,kind) values(target,auth.uid(),'requested');
 insert into roomlet_private.commerce_receipts values(auth.uid(),p_key,'checkout',p_data,target);return target;
end $$;


create or replace function public.roomlet_checkout_settings() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('released',commerce_released,'enabled',commerce_released and coalesce((business_settings#>>'{orders,enabled}')::boolean,false),
 'test_allowed',coalesce(roomlet_private.has_permission('finances'),false),
 'courier',coalesce((business_settings#>>'{delivery,courier}')::boolean,true),'pickup',coalesce((business_settings#>>'{delivery,pickup}')::boolean,true),
 'zone',coalesce(business_settings#>>'{delivery,zone}','Москва и Московская область'),'timezone',timezone) from public.workshop_settings where id=1
$$;
-- A completed staff test releases the sample unit; real orders still mark it sold.
do $$ declare d text; begin
 d:=pg_get_functiondef('public.roomlet_order_action(uuid,text,jsonb,uuid)'::regprocedure);
 if position('update public.product_units set status=''sold'' where id in' in d)=0 then raise exception 'Order completion changed; review test inventory migration';end if;
 d:=replace(d,'update public.product_units set status=''sold'' where id in','update public.product_units set status=case when o.is_test then ''available'' else ''sold'' end where id in');
 execute d;
end $$;
revoke all on function public.roomlet_checkout(uuid,jsonb) from public,anon;
grant execute on function public.roomlet_checkout(uuid,jsonb) to authenticated;
commit;
