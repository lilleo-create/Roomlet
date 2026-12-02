import 'server-only';
import {createRoomletClient} from '@/lib/supabase/server';
import {notFound} from 'next/navigation';
import type {CheckoutSettings,Order,OrderItem,Payment,OrderEvent} from './model';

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
 const result=await query;if(result.error)throw Error('Не удалось загрузить заказы.');return result.data as Order[];
}
export async function orderDetail(id:string,customer?:string){
 if(!/^[0-9a-f-]{36}$/i.test(id))notFound();
 const db=await createRoomletClient();const refresh=await db.rpc('roomlet_refresh_orders');
 if(refresh.error)throw Error('Не удалось обновить заказ.');
 let query=db.from('orders').select('*').eq('id',id);if(customer)query=query.eq('customer_id',customer);
 const result=await query.maybeSingle();if(result.error)throw Error('Не удалось загрузить заказ.');if(!result.data)notFound();
 const [items,payments,events]=await Promise.all([db.from('order_items').select('*').eq('order_id',id).order('created_at'),db.from('order_payments').select('*').eq('order_id',id).order('created_at'),db.from('order_events').select('*').eq('order_id',id).order('id',{ascending:false}).limit(100)]);
 if(items.error||payments.error||events.error)throw Error('Не удалось загрузить историю заказа.');
 return {order:result.data as Order,items:items.data as OrderItem[],payments:payments.data as Payment[],events:events.data as OrderEvent[]};
}

export async function searchStudioOrders(search:string,filter:string,page:number){
 const db=await createRoomletClient();const refresh=await db.rpc('roomlet_refresh_orders');if(refresh.error)throw Error('Не удалось обновить заказы.');
 const r=await db.rpc('roomlet_search_orders',{p_search:search,p_filter:filter,p_page:page});if(r.error)throw Error('Не удалось загрузить заказы.');return r.data as {orders:Order[];total:number;page:number;pages:number};
}
