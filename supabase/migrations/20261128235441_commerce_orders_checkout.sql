begin;
-- Release gate is deliberately false. Business switches remain in Studio; release needs owner acceptance.
alter table public.workshop_settings add column commerce_released boolean not null default false;
-- Unset business values resolve to the approved defaults in order_snapshot.
-- Do not touch workshop timestamps: they also identify first-time timezone setup.
do $$ declare d text; begin
 d:=pg_get_functiondef('public.save_workshop_section(text,jsonb,timestamptz)'::regprocedure);
 d:=replace(d,$find$p_section='orders' and p_value->'enabled'<>'false'::jsonb$find$, $replace$p_section='orders' and p_value->'enabled'<>'false'::jsonb and not (select commerce_released from public.workshop_settings where id=1)$replace$);
 execute d;
end $$;

create sequence public.roomlet_order_number;
alter table public.orders
 add column number bigint not null default nextval('public.roomlet_order_number'),
 add column order_origin text not null default 'store' check(order_origin in ('store','manual')),
 add column assigned_to uuid references public.profiles(id) on delete set null,
 add column contact jsonb not null default '{}' check(jsonb_typeof(contact)='object'),
 add column delivery jsonb not null default '{}' check(jsonb_typeof(delivery)='object'),
 add column terms jsonb not null default '{}' check(jsonb_typeof(terms)='object'),
 add column terms_version integer not null default 1,
 add column desired_date date,
 add column ready_date date,
 add column handover_date date,
 add column production_status text not null default 'none' check(production_status in ('none','pending','active','ready')),
 add column payment_status text not null default 'unpaid' check(payment_status in ('unpaid','partial','paid','refunded')),
 add column delivery_status text not null default 'unagreed' check(delivery_status in ('unagreed','arranged','handed','received')),
 add column deposit_minor bigint not null default 0 check(deposit_minor>=0),
 add column paid_minor bigint not null default 0,
 add column delivery_paid_minor bigint not null default 0,
 add column payment_due_at timestamptz,
 add column needs_review boolean not null default false,
 add column created_by uuid references public.profiles(id) on delete set null;
create unique index orders_number on public.orders(number);
create index orders_assignment on public.orders(assigned_to,status,created_at desc);
create index orders_status_date on public.orders(status,created_at desc);
alter table public.order_items add column details_snapshot jsonb not null default '{}';
-- Inventory with reservation history is retained when a maker reduces stock.
alter table public.product_units drop constraint product_units_status_check;
alter table public.product_units add constraint product_units_status_check check(status in ('available','reserved','sold','withdrawn'));
do $$ declare d text; begin
 d:=pg_get_functiondef('roomlet_private.save_product(uuid,jsonb)'::regprocedure);
 if position('delete from public.product_units where id in (' in d)=0 then raise exception 'Inventory writer changed; review withdrawal migration';end if;
 d:=replace(d,'delete from public.product_units where id in (',$replace$update public.product_units set status='withdrawn' where id in ($replace$);
 execute d;
end $$;

create table public.order_terms (
 order_id uuid not null references public.orders(id) on delete restrict,
 version integer not null check(version>0), snapshot jsonb not null,
 author_id uuid references public.profiles(id) on delete set null,
 created_at timestamptz not null default clock_timestamp(), primary key(order_id,version)
);
create table public.order_reservations (
 id uuid primary key default gen_random_uuid(), order_id uuid not null references public.orders(id) on delete restrict,
 item_id uuid not null references public.order_items(id) on delete restrict,
 unit_id uuid not null references public.product_units(id) on delete restrict,
 state text not null check(state in ('held','committed','released','fulfilled')),
 expires_at timestamptz, created_at timestamptz not null default now(), released_at timestamptz,
 check(state<>'held' or expires_at is not null)
);
create unique index order_reservation_one_unit on public.order_reservations(unit_id) where state in ('held','committed');
create index order_reservation_due on public.order_reservations(expires_at) where state='held';
create index order_reservation_order on public.order_reservations(order_id);
create index order_reservation_item on public.order_reservations(item_id);
create table public.order_payments (
 id uuid primary key default gen_random_uuid(),order_id uuid not null references public.orders(id) on delete restrict,
 kind text not null check(kind in ('receipt','refund')),purpose text not null check(purpose in ('product','delivery')),
 amount_minor bigint not null check(amount_minor between 1 and 9000000000000),currency text not null check(currency ~ '^[A-Z]{3}$'),
 note text not null default '' check(length(note)<=1000),method text not null default 'manual' check(method='manual'),
 recorded_by uuid references public.profiles(id) on delete set null,created_at timestamptz not null default clock_timestamp()
);
create index order_payments_order on public.order_payments(order_id,created_at);
create table public.order_events (
 id bigint generated always as identity primary key,order_id uuid not null references public.orders(id) on delete restrict,
 actor_id uuid references public.profiles(id) on delete set null,kind text not null,
 payload jsonb not null default '{}',internal boolean not null default false,
 created_at timestamptz not null default clock_timestamp()
);
create index order_events_order on public.order_events(order_id,id);
-- These receipts are not identities: linked users continue to own orders through orders.customer_id.
create table roomlet_private.commerce_receipts (
 actor_id uuid not null,request_id uuid not null,operation text not null,payload jsonb not null,
 order_id uuid not null references public.orders(id) on delete restrict,primary key(actor_id,request_id)
);
alter table roomlet_private.commerce_receipts enable row level security;
revoke all on roomlet_private.commerce_receipts from public,anon,authenticated;

create function roomlet_private.manage_order(p_order uuid) returns boolean language sql stable security definer set search_path='' as $$
 select roomlet_private.active_login_session() and exists(select 1 from public.profiles p join public.orders o on o.id=p_order
 where p.id=auth.uid() and (p.role in ('owner','admin') or (p.role='maker' and 'orders'=any(p.maker_permissions) and o.assigned_to=p.id)))
$$;
create function roomlet_private.read_order(p_order uuid) returns boolean language sql stable security definer set search_path='' as $$
 select roomlet_private.active_login_session() and (roomlet_private.manage_order(p_order) or exists(select 1 from public.orders where id=p_order and customer_id=auth.uid()))
$$;
revoke all on function roomlet_private.manage_order(uuid),roomlet_private.read_order(uuid) from public,anon,authenticated;
grant execute on function roomlet_private.manage_order(uuid),roomlet_private.read_order(uuid) to authenticated;
drop policy staff_read on public.orders;
create policy order_access on public.orders for select to authenticated using(roomlet_private.read_order(id));
drop policy staff_read on public.order_items;
create policy order_access on public.order_items for select to authenticated using(roomlet_private.read_order(order_id));
do $$ declare t text; begin
 foreach t in array array['order_terms','order_reservations','order_payments','order_events'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 end loop;
end $$;
create policy order_access on public.order_terms for select to authenticated using(roomlet_private.read_order(order_id));
create policy order_access on public.order_reservations for select to authenticated using(roomlet_private.manage_order(order_id));
create policy payment_access on public.order_payments for select to authenticated using(roomlet_private.active_login_session() and
 (roomlet_private.has_permission('finances') or exists(select 1 from public.orders where id=order_id and customer_id=auth.uid())));
create policy event_access on public.order_events for select to authenticated using(roomlet_private.read_order(order_id) and (not internal or roomlet_private.manage_order(order_id)));

create function roomlet_private.check_contact(p_contact jsonb,p_delivery jsonb,p_telegram boolean default false) returns void language plpgsql set search_path='' as $$begin
 if jsonb_typeof(p_contact) is distinct from 'object' or p_contact-array['name','phone','email']<>'{}' or
 not(p_contact ?& array['name','phone','email']) or length(btrim(coalesce(p_contact->>'name',''))) not between 1 and 100 or
 length(coalesce(p_contact->>'phone',''))>40 or length(coalesce(p_contact->>'email',''))>254 or
 exists(select 1 from jsonb_each(p_contact) e where jsonb_typeof(e.value)<>'string') or
 (not p_telegram and btrim(coalesce(p_contact->>'phone',''))='' and btrim(coalesce(p_contact->>'email',''))='') or
 ((p_contact->>'email')<>'' and p_contact->>'email' !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') then
 raise exception 'Invalid contact' using errcode='22023'; end if;
 if jsonb_typeof(p_delivery) is distinct from 'object' or p_delivery-array['method','address','comment']<>'{}' or
 not(p_delivery ?& array['method','address','comment']) or exists(select 1 from jsonb_each(p_delivery) e where jsonb_typeof(e.value)<>'string') or p_delivery->>'method' not in ('pickup','courier') or
 length(coalesce(p_delivery->>'address',''))>1000 or length(coalesce(p_delivery->>'comment',''))>1000 or
 (p_delivery->>'method'='courier' and (length(btrim(coalesce(p_delivery->>'address','')))=0 or length(btrim(p_contact->>'phone'))=0)) then
 raise exception 'Invalid delivery' using errcode='22023';end if;
end $$;
create function roomlet_private.order_snapshot() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('timezone',timezone,'packaging_included',true,
 'reserve_hours',coalesce(nullif(business_settings#>'{orders,reserve_hours}','null'),'24'),
 'payment_hours',coalesce(nullif(business_settings#>'{orders,payment_hours}','null'),'24'),
 'ready_percent',100,'made_percent',50,'custom_percent',coalesce(nullif(business_settings#>'{payment,custom_percent}','null'),'50'),
 'delivery_cost',null,'delivery_cost_note','Стоимость уточняется перед отправкой') from public.workshop_settings where id=1
$$;
create function public.roomlet_checkout_settings() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('released',commerce_released,'enabled',commerce_released and coalesce((business_settings#>>'{orders,enabled}')::boolean,false),
 'courier',coalesce((business_settings#>>'{delivery,courier}')::boolean,true),'pickup',coalesce((business_settings#>>'{delivery,pickup}')::boolean,true),
 'zone',coalesce(business_settings#>>'{delivery,zone}','Москва и Московская область'),'timezone',timezone) from public.workshop_settings where id=1
$$;
revoke all on function public.roomlet_checkout_settings() from public,anon,authenticated;
grant execute on function public.roomlet_checkout_settings() to anon,authenticated;

create function roomlet_private.expire_order_reservations() returns void language plpgsql security definer set search_path='' as $$
declare r record;begin
 perform pg_advisory_xact_lock(6141042);
 for r in select distinct o.id from public.orders o join public.order_reservations reservation on reservation.order_id=o.id
 where reservation.state='held' and reservation.expires_at<=clock_timestamp() and not exists(select 1 from public.order_payments p where p.order_id=o.id and p.purpose='product' and p.kind='receipt') order by o.id loop
  update public.product_units set status='available' where id in(select unit_id from public.order_reservations where order_id=r.id and state='held');
  update public.order_reservations set state='released',released_at=clock_timestamp() where order_id=r.id and state='held';
  update public.orders set needs_review=true where id=r.id;
  insert into public.order_events(order_id,kind) values(r.id,'reservation_expired');
 end loop;
 update public.orders set needs_review=true where status='confirmed' and payment_due_at<=clock_timestamp() and paid_minor=0 and not needs_review;
end $$;
create function public.roomlet_refresh_orders() returns void language plpgsql security definer set search_path='' as $$begin
 if not roomlet_private.active_login_session() or auth.uid() is null then raise exception 'Sign in required' using errcode='42501';end if;
 perform roomlet_private.expire_order_reservations();
end $$;

create function public.roomlet_checkout(p_key uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare cfg public.workshop_settings; prior roomlet_private.commerce_receipts; target uuid:=gen_random_uuid(); line jsonb; p record; qty int; n int; curr text; amount bigint:=0; deposit bigint:=0; mode text; snap jsonb;
begin
 perform pg_advisory_xact_lock(6141042);
 if auth.uid() is null or not roomlet_private.active_login_session() then raise exception 'Sign in required' using errcode='42501';end if;
 if p_key is null or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid request' using errcode='22023';end if;
 select * into prior from roomlet_private.commerce_receipts where actor_id=auth.uid() and request_id=p_key;
 if found then if prior.operation<>'checkout' or prior.payload<>p_data then raise exception 'Idempotency conflict' using errcode='22023';end if;return prior.order_id;end if;
 select * into cfg from public.workshop_settings where id=1 for share;
 if not cfg.commerce_released or not coalesce((cfg.business_settings#>>'{orders,enabled}')::boolean,false) then raise exception 'Sales are closed' using errcode='42501';end if;
 perform roomlet_private.check_contact(p_data->'contact',p_data->'delivery',exists(select 1 from auth.identities where user_id=auth.uid() and provider='custom:roomlet-telegram'));
 if not coalesce((cfg.business_settings#>>array['delivery',p_data#>>'{delivery,method}'])::boolean,true) then raise exception 'Delivery unavailable' using errcode='22023';end if;
 if jsonb_typeof(p_data->'lines') is distinct from 'array' or jsonb_array_length(p_data->'lines') not between 1 and 30 then raise exception 'Invalid cart' using errcode='22023';end if;
 perform roomlet_private.expire_order_reservations();snap:=roomlet_private.order_snapshot();
 insert into public.orders(id,customer_id,currency,total_minor,contact,delivery,terms,desired_date,created_by)
 values(target,auth.uid(),'RUB',0,p_data->'contact',p_data->'delivery',snap,nullif(p_data->>'desired_date','')::date,auth.uid());
 if nullif(p_data->>'desired_date','')::date < (now() at time zone cfg.timezone)::date then raise exception 'Invalid dates' using errcode='22023';end if;
 for line in select x from jsonb_array_elements(p_data->'lines') x order by x->>'slug',x->>'mode' loop
  qty:=(line->>'quantity')::int;mode:=line->>'mode';
  if qty is null or qty not between 1 and 20 or mode is null or mode not in ('ready','made') then raise exception 'Invalid quantity' using errcode='22023';end if;
  if not coalesce((cfg.business_settings#>>array['orders',mode])::boolean,false) then raise exception 'Order type unavailable' using errcode='22023';end if;
  select a.*,o.price_minor,o.currency,o.made_to_order,o.requires_sketch into p from public.products a join public.product_offers o on o.product_id=a.id
  where a.slug=line->>'slug' and a.status='published' and a.catalog_stage='active' and not a.is_demo for share of a,o;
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

create function public.roomlet_manual_order(p_key uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare target uuid:=gen_random_uuid();prior roomlet_private.commerce_receipts; x jsonb; amount bigint:=0; deposit bigint:=0; price bigint;qty int;snap jsonb;curr text; customer uuid; product record; n int;
begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.require_permission('orders');
 if not roomlet_private.has_permission('customers') then raise exception 'Customer permission required' using errcode='42501';end if;
 if not(select commerce_released from public.workshop_settings where id=1) then raise exception 'Sales are closed' using errcode='42501';end if;
 if p_key is null or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid request' using errcode='22023';end if;
 select * into prior from roomlet_private.commerce_receipts where actor_id=auth.uid() and request_id=p_key;
 if found then if prior.operation<>'manual' or prior.payload<>p_data then raise exception 'Idempotency conflict' using errcode='22023';end if;return prior.order_id;end if;
 perform roomlet_private.check_contact(p_data->'contact',p_data->'delivery');
 curr:=p_data->>'currency';customer:=nullif(p_data->>'customer_id','')::uuid;snap:=roomlet_private.order_snapshot();
 if curr is null or curr !~ '^[A-Z]{3}$' or jsonb_typeof(p_data->'items') is distinct from 'array' or jsonb_array_length(p_data->'items') not between 1 and 30 then raise exception 'Invalid items' using errcode='22023';end if;
 insert into public.orders(id,customer_id,order_origin,currency,total_minor,contact,delivery,terms,assigned_to,created_by)
 values(target,customer,'manual',curr,0,p_data->'contact',p_data->'delivery',snap,auth.uid(),auth.uid());
 for x in select * from jsonb_array_elements(p_data->'items') loop
  price:=(x->>'unit_price_minor')::bigint;qty:=(x->>'quantity')::int;
  if price is null or price not between 1 and 9000000000000 or qty is null or qty not between 1 and 20 or length(btrim(coalesce(x->>'title',''))) not between 1 and 200 or x->>'kind' is null or x->>'kind' not in ('ready','custom','made_to_order') then raise exception 'Invalid item' using errcode='22023';end if;
  if x->>'kind'='ready' then
   perform roomlet_private.expire_order_reservations();
   select p.id,p.title,o.currency,o.price_minor into product from public.products p join public.product_offers o on o.product_id=p.id
    where p.id=(x->>'product_id')::uuid and p.status='published' and not p.is_demo for share of p,o;
   if not found then raise exception 'Product unavailable' using errcode='22023';end if;
   if product.price_minor<>price or product.currency<>curr then raise exception 'Price changed' using errcode='40001';end if;
   if (select count(*) from public.product_units where product_id=product.id and status='available') < qty+coalesce((select sum(quantity) from public.order_items where order_id=target and product_id=product.id),0) then raise exception 'Stock unavailable' using errcode='23514';end if;
   for n in 1..qty loop insert into public.order_items(order_id,product_id,title_snapshot,kind,quantity,unit_price_minor) values(target,product.id,product.title,'ready',1,price);end loop;
  else
   insert into public.order_items(order_id,title_snapshot,kind,quantity,unit_price_minor) values(target,x->>'title',x->>'kind',qty,price);
  end if;
  amount:=amount+price*qty;deposit:=deposit+ceil(price*qty*(case when x->>'kind'='custom' then (snap->>'custom_percent')::numeric when x->>'kind'='ready' then 100 else 50 end)/100)::bigint;
 end loop;
 update public.orders set total_minor=amount,deposit_minor=deposit,production_status=case when exists(select 1 from public.order_items where order_id=target and kind<>'ready') then 'pending' else 'none' end where id=target;
 insert into public.order_terms values(target,1,snap,auth.uid(),clock_timestamp());
 insert into public.order_events(order_id,actor_id,kind) values(target,auth.uid(),'manual_created');
 insert into roomlet_private.commerce_receipts values(auth.uid(),p_key,'manual',p_data,target);return target;
end $$;

create function public.roomlet_order_action(p_order uuid,p_action text,p_data jsonb,p_key uuid) returns void language plpgsql security definer set search_path='' as $$
declare o public.orders;prior roomlet_private.commerce_receipts; item record; unit uuid; rdate date; hdate date; money bigint;net bigint; purpose text;kind text;payment uuid;assigned uuid;snap jsonb;expiry timestamptz;
begin
 perform pg_advisory_xact_lock(6141042);perform roomlet_private.require_permission('orders');
 if not roomlet_private.manage_order(p_order) then raise exception 'Order access required' using errcode='42501';end if;
 if p_action in ('payment','assign') then perform roomlet_private.require_manager();end if;
 if p_key is null or p_data is null or jsonb_typeof(p_data)<>'object' then raise exception 'Invalid action' using errcode='22023';end if;
 select * into prior from roomlet_private.commerce_receipts where actor_id=auth.uid() and request_id=p_key;
 if found then if prior.order_id<>p_order or prior.operation<>p_action or prior.payload<>p_data then raise exception 'Idempotency conflict' using errcode='22023';end if;return;end if;
 perform roomlet_private.expire_order_reservations();select * into strict o from public.orders where id=p_order for update;
 if p_action='assign' then
  assigned:=nullif(p_data->>'assigned_to','')::uuid;
  if assigned is not null and not exists(select 1 from public.profiles where id=assigned and role in ('owner','admin','maker')) then raise exception 'Invalid maker' using errcode='22023';end if;
  update public.orders set assigned_to=assigned where id=p_order;
 elsif p_action='confirm' then
  if o.status<>'requested' and not(o.status in ('confirmed','ready') and o.needs_review) then raise exception 'Invalid transition' using errcode='23514';end if;
  rdate:=nullif(p_data->>'ready_date','')::date;hdate:=nullif(p_data->>'handover_date','')::date;
  if rdate is null or hdate is null or hdate<rdate or rdate<(clock_timestamp() at time zone (o.terms->>'timezone'))::date then raise exception 'Invalid dates' using errcode='22023';end if;
  expiry:=now()+make_interval(hours=>coalesce((o.terms->>'reserve_hours')::int,24));
  for item in select * from public.order_items i where order_id=p_order and i.kind='ready'
   and not exists(select 1 from public.order_reservations r where r.item_id=i.id and r.state in ('held','committed')) order by product_id,id loop
   perform id from public.products where id=item.product_id for update;
   select id into unit from public.product_units where product_id=item.product_id and status='available' order by id limit 1 for update;
   if unit is null then raise exception 'Stock unavailable' using errcode='23514';end if;
   update public.product_units set status='reserved' where id=unit;
   update public.order_items set product_unit_id=unit where id=item.id;
   insert into public.order_reservations(order_id,item_id,unit_id,state,expires_at) values(p_order,item.id,unit,case when o.paid_minor>0 then 'committed' else 'held' end,case when o.paid_minor>0 then null else expiry end);
  end loop;
  snap:=o.terms||jsonb_build_object('ready_date',rdate,'handover_date',hdate,'total_minor',o.total_minor,'currency',o.currency,'deposit_minor',o.deposit_minor);
  update public.orders set status='confirmed',ready_date=rdate,handover_date=hdate,needs_review=false,terms=snap,terms_version=terms_version+1,
   payment_due_at=now()+make_interval(hours=>coalesce((o.terms->>'payment_hours')::int,24)) where id=p_order;
  insert into public.order_terms values(p_order,o.terms_version+1,snap,auth.uid(),clock_timestamp());
 elsif p_action='payment' then
  money:=(p_data->>'amount_minor')::bigint;purpose:=p_data->>'purpose';kind:=p_data->>'kind';
  if money is null or money not between 1 and 9000000000000 or purpose is null or purpose not in ('product','delivery') or kind is null or kind not in ('receipt','refund') or length(coalesce(p_data->>'note',''))>1000 then raise exception 'Invalid payment' using errcode='22023';end if;
  if o.status='requested' then raise exception 'Confirm conditions first' using errcode='23514';end if;
  net:=case when purpose='product' then o.paid_minor else o.delivery_paid_minor end;
  if kind='refund' and money>net then raise exception 'Refund exceeds receipts' using errcode='23514';end if;
  insert into public.order_payments(order_id,kind,purpose,amount_minor,currency,note,recorded_by) values(p_order,kind,purpose,money,o.currency,coalesce(p_data->>'note',''),auth.uid()) returning id into payment;
  net:=net+case when kind='receipt' then money else -money end;
  if purpose='product' then
   update public.orders set paid_minor=net,payment_status=case when net>=total_minor then 'paid' when net>0 then 'partial' when kind='refund' then 'refunded' else 'unpaid' end,
    needs_review=needs_review or status='cancelled' or (kind='receipt' and
     ((payment_due_at<=clock_timestamp() and not exists(select 1 from public.order_payments p where p.order_id=p_order and p.kind='receipt' and p.purpose='product' and p.id<>payment))
      or exists(select 1 from public.order_reservations r where r.order_id=p_order and r.state='released'
       and not exists(select 1 from public.order_reservations current_hold where current_hold.item_id=r.item_id and current_hold.state in ('held','committed','fulfilled'))))) where id=p_order;
   if kind='receipt' then update public.order_reservations set state='committed',expires_at=null where order_id=p_order and state='held';end if;
  else update public.orders set delivery_paid_minor=net where id=p_order;end if;
 elsif p_action='start' then
  if o.status<>'confirmed' or o.needs_review or o.paid_minor<o.deposit_minor or o.production_status='none' then raise exception 'Prepayment and confirmed conditions required' using errcode='23514';end if;
  update public.orders set status='in_progress',production_status='active' where id=p_order;
 elsif p_action='ready' then
  if o.status not in ('confirmed','in_progress') or o.needs_review then raise exception 'Invalid transition' using errcode='23514';end if;
  if o.production_status<>'none' and o.paid_minor<o.deposit_minor then raise exception 'Prepayment required' using errcode='23514';end if;
  update public.orders set status='ready',production_status=case when production_status='none' then 'none' else 'ready' end where id=p_order;
 elsif p_action='complete' then
  if o.paid_minor<o.total_minor then raise exception 'Full payment required' using errcode='23514';end if;
  if o.status<>'ready' or o.needs_review then raise exception 'Invalid transition' using errcode='23514';end if;
  update public.product_units set status='sold' where id in(select unit_id from public.order_reservations where order_id=p_order and state in ('held','committed'));
  update public.order_reservations set state='fulfilled' where order_id=p_order and state in ('held','committed');
  update public.orders set status='delivered',delivery_status='received' where id=p_order;
 elsif p_action='cancel' then
  if o.status in ('delivered','cancelled') then raise exception 'Invalid transition' using errcode='23514';end if;
  if o.paid_minor>0 or o.delivery_paid_minor>0 then raise exception 'Resolve payments before cancellation' using errcode='23514';end if;
  update public.product_units set status='available' where id in(select unit_id from public.order_reservations where order_id=p_order and state in ('held','committed'));
  update public.order_reservations set state='released',released_at=clock_timestamp() where order_id=p_order and state in ('held','committed');
  update public.orders set status='cancelled',needs_review=false where id=p_order;
 elsif p_action='note' then
  if length(btrim(coalesce(p_data->>'text',''))) not between 1 and 2000 then raise exception 'Invalid note' using errcode='22023';end if;
 else raise exception 'Unknown action' using errcode='22023';end if;
 insert into public.order_events(order_id,actor_id,kind,payload,internal) values(p_order,auth.uid(),p_action,
  case when p_action='payment' then jsonb_build_object('payment_id',payment) else p_data end,p_action in ('note','assign'));
 insert into roomlet_private.commerce_receipts values(auth.uid(),p_key,p_action,p_data,p_order);
end $$;

revoke all on function roomlet_private.check_contact(jsonb,jsonb,boolean),roomlet_private.order_snapshot(),roomlet_private.expire_order_reservations(),
 public.roomlet_checkout(uuid,jsonb),public.roomlet_manual_order(uuid,jsonb),public.roomlet_order_action(uuid,text,jsonb,uuid),public.roomlet_refresh_orders() from public,anon,authenticated;
grant execute on function public.roomlet_checkout(uuid,jsonb),public.roomlet_manual_order(uuid,jsonb),public.roomlet_order_action(uuid,text,jsonb,uuid),public.roomlet_refresh_orders() to authenticated;

-- Catalog reflects elapsed unpaid holds even before the next staff visit. Writes
-- reclaim the unit under the same transaction lock before choosing inventory.
create or replace function roomlet_private.catalog() returns setof public.roomlet_catalog_item
language sql stable security definer set search_path='' as $$
 select p.id,p.slug,p.title,p.description,c.name,p.dimensions,p.materials,o.price_minor,o.currency,
 (select count(*)::integer from public.product_units u where u.product_id=p.id and
  (u.status='available' or (u.status='reserved' and exists(select 1 from public.order_reservations r
    where r.unit_id=u.id and r.state='held' and r.expires_at<=now()
    and not exists(select 1 from public.order_payments pay where pay.order_id=r.order_id and pay.purpose='product' and pay.kind='receipt'))))),
 o.made_to_order,o.requires_sketch,
 coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'storage_path',m.storage_path,'sort_order',m.sort_order,'alt_text',m.alt_text) order by m.sort_order,m.id)
 from public.product_media m where m.product_id=p.id),'[]'::jsonb),p.catalog_stage,p.is_demo
 from public.products p join public.product_offers o on o.product_id=p.id join public.categories c on c.id=p.category_id
 where p.status='published' order by p.created_at desc,p.id
$$;
commit;
