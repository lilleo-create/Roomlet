import 'server-only';
import {createRoomletClient} from '@/lib/supabase/server';
import {notFound} from 'next/navigation';
import type {Proposal} from '@/features/projects/model';
import type {CheckoutSettings,Order,OrderItem,Payment,OrderEvent} from './model';
import {createCatalogClient} from '@/lib/supabase/public';
import {toProduct,type CatalogRecord} from '@/features/store/catalog-record';

async function orderPhotos(orders:Order[],items?:{order_id:string;product_id:string|null;kind:string;title_snapshot:string}[]){
 if(!orders.length)return orders;
 const db=await createRoomletClient();
 if(!items){const r=await db.from('order_items').select('order_id,product_id,kind,title_snapshot').in('order_id',orders.map(o=>o.id));if(r.error)throw Error('Не удалось загрузить состав заказов.');items=r.data;}
 const ids=[...new Set(items.flatMap(i=>i.product_id?[i.product_id]:[]))];
 const catalog=ids.length?await (await createCatalogClient()).rpc('roomlet_catalog').in('id',ids):{data:[],error:null};
 // Published photographs retain the catalogue's existing public access policy.
 const photos=new Map(((catalog.data??[]) as CatalogRecord[]).map(r=>[r.id,toProduct(r).media[0]]));
 const facts=await db.rpc("roomlet_order_steps",{p_orders:orders.map(o=>o.id)});
 if(facts.error)throw Error("Не удалось проверить следующий шаг заказов.");
 return orders.map(o=>{const own=items!.filter(i=>i.order_id===o.id);return {...o,...facts.data[o.id],made:own.some(i=>i.kind!=="ready"),item_titles:o.item_titles||own.map(i=>i.title_snapshot).join(', '),photo:own.map(i=>i.product_id?photos.get(i.product_id):undefined).find(Boolean)};});
}

export async function checkoutSettings():Promise<CheckoutSettings>{
 const db=await createRoomletClient();const result=await db.rpc('roomlet_checkout_settings');
 if(result.error)throw Error('Не удалось проверить условия оформления.');
 return result.data;
}
export async function ordersList(customer?:string){
 const db=await createRoomletClient();const refresh=await db.rpc('roomlet_refresh_orders');
 if(refresh.error)throw Error('Не удалось обновить заказы.');
 let query=db.from('orders').select('*').order('created_at',{ascending:false}).limit(200);
 if(customer)query=query.eq('customer_id',customer);
 const result=await query;if(result.error)throw Error('Не удалось загрузить заказы.');return orderPhotos(result.data as Order[]);
}
export async function orderDetail(id:string,customer?:string){
 if(!/^[0-9a-f-]{36}$/i.test(id))notFound();
 const db=await createRoomletClient();const refresh=await db.rpc('roomlet_refresh_orders');
 if(refresh.error)throw Error('Не удалось обновить заказ.');
 let query=db.from('orders').select('*').eq('id',id);if(customer)query=query.eq('customer_id',customer);
 const result=await query.maybeSingle();if(result.error)throw Error('Не удалось загрузить заказ.');if(!result.data)notFound();
 const [items,payments,events,proposals]=await Promise.all([db.from('order_items').select('*').eq('order_id',id).order('created_at'),db.from('order_payments').select('*').eq('order_id',id).order('created_at'),db.from('order_events').select('*').eq('order_id',id).order('id',{ascending:false}).limit(100),db.from('custom_proposals').select('*').eq('order_id',id).order('version',{ascending:false})]);
 if(items.error||payments.error||events.error||proposals.error)throw Error('Не удалось загрузить историю заказа.');
 return {proposals:proposals.data as Proposal[],order:(await orderPhotos([result.data as Order],items.data))[0],items:items.data as OrderItem[],payments:payments.data as Payment[],events:events.data as OrderEvent[]};
}

export async function searchStudioOrders(search:string,filter:string,page:number){
 const db=await createRoomletClient();const refresh=await db.rpc('roomlet_refresh_orders');if(refresh.error)throw Error('Не удалось обновить заказы.');
 const r=await db.rpc('roomlet_search_orders',{p_search:search,p_filter:filter,p_page:page});if(r.error)throw Error('Не удалось загрузить заказы.');const result=r.data as {orders:Order[];total:number;page:number;pages:number};return {...result,orders:await orderPhotos(result.orders)};
}
