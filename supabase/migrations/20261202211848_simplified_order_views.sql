begin;
create or replace function public.roomlet_search_orders(p_search text default '',p_filter text default '',p_page integer default 1) returns jsonb language plpgsql security definer set search_path='' as $$
declare rows jsonb;total int;today date;page int;
begin
 perform roomlet_private.require_permission('orders');
 if p_search is null or length(p_search)>100 or p_filter is null or p_filter not in ('','active','completed','requested','confirmed','in_progress','ready','delivered','cancelled','review','overdue','payment') or p_page is null or p_page<1 or p_page>100000 then raise exception 'Invalid order search' using errcode='22023';end if;
 select (now() at time zone timezone)::date into today from public.workshop_settings where id=1;
 with matches as (select o.* from public.orders o where roomlet_private.manage_order(o.id)
 and (p_search='' or position(lower(btrim(p_search)) in lower(o.number::text||' '||coalesce(o.contact->>'name','')||' '||coalesce(o.contact->>'phone','')||' '||coalesce(o.contact->>'email','')))>0 or exists(select 1 from public.order_items i where i.order_id=o.id and position(lower(btrim(p_search)) in lower(i.title_snapshot))>0))
 and case p_filter when '' then true when 'active' then o.status not in ('delivered','cancelled') when 'completed' then o.status in ('delivered','cancelled') when 'review' then o.needs_review and o.status not in ('delivered','cancelled') when 'overdue' then o.ready_date<today and o.status in ('confirmed','in_progress','ready') when 'payment' then o.status='confirmed' and o.payment_status in ('unpaid','partial') else o.status=p_filter end)
 select count(*) into total from matches;
 page:=least(p_page,greatest(1,ceil(total/25.0)::int));
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]') into rows from (
 select o.*,(select string_agg(i.title_snapshot,', ' order by i.created_at) from public.order_items i where i.order_id=o.id) as item_titles from public.orders o where roomlet_private.manage_order(o.id)
 and (p_search='' or position(lower(btrim(p_search)) in lower(o.number::text||' '||coalesce(o.contact->>'name','')||' '||coalesce(o.contact->>'phone','')||' '||coalesce(o.contact->>'email','')))>0 or exists(select 1 from public.order_items i where i.order_id=o.id and position(lower(btrim(p_search)) in lower(i.title_snapshot))>0))
 and case p_filter when '' then true when 'active' then o.status not in ('delivered','cancelled') when 'completed' then o.status in ('delivered','cancelled') when 'review' then o.needs_review and o.status not in ('delivered','cancelled') when 'overdue' then o.ready_date<today and o.status in ('confirmed','in_progress','ready') when 'payment' then o.status='confirmed' and o.payment_status in ('unpaid','partial') else o.status=p_filter end
 order by o.created_at desc,o.id limit 25 offset (page-1)*25) x;
 return jsonb_build_object('orders',rows,'total',total,'page',page,'pages',greatest(1,ceil(total/25.0)::int));
end $$;
revoke all on function public.roomlet_search_orders(text,text,integer) from public,anon,authenticated;
grant execute on function public.roomlet_search_orders(text,text,integer) to authenticated;
notify pgrst,'reload schema';
commit;
