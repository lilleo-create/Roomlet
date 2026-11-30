'use server';
import {createRoomletClient} from '@/lib/supabase/server';
import {requirePermission} from '@/features/studio/session';
import {revalidatePath} from 'next/cache';

const messages:Record<string,string>={
 'Production plan required before confirmation':'Сначала распределите часы изготовления в плане производства.',
 'Sales are closed':'Приём заказов пока закрыт. Корзина сохранена.',
 'Price changed':'Цена изменилась. Обновите корзину перед оформлением.',
 'Stock unavailable':'Готовых экземпляров уже недостаточно. Обновите заказ.',
 'Product unavailable':'Одно из изделий недоступно для заказа.',
 'Order type unavailable':'Этот способ заказа сейчас недоступен.',
 'Invalid contact':'Укажите имя и контакт для связи.', 'Invalid delivery':'Проверьте способ получения, адрес и телефон.',
 'Delivery unavailable':'Этот способ получения сейчас недоступен.',
 'Invalid dates':'Выберите дату готовности и дату передачи не раньше неё.',
 'Full payment required':'Перед передачей нужна полная оплата изделия.',
 'Prepayment required':'Сначала необходимо подтвердить предоплату.',
 'Prepayment and confirmed conditions required':'Проверьте предоплату и подтверждённые условия.',
 'Resolve payments before cancellation':'Сначала урегулируйте полученные платежи и возвраты.',
 'Refund exceeds receipts':'Возврат превышает полученную сумму.',
 'Invalid transition':'Состояние заказа изменилось. Обновите страницу.',
 'Idempotency conflict':'Данные изменились после отправки. Обновите страницу.',
};
function errorMessage(message:string){return messages[message]??'Не удалось сохранить. Проверьте данные и повторите попытку.';}
function validRequest(key:string,data:unknown){return /^[0-9a-f-]{36}$/i.test(key)&&JSON.stringify(data).length<50000;}
export async function checkoutOrder(key:string,data:unknown){
 if(!validRequest(key,data))return {error:'Проверьте данные заказа.'};
 const db=await createRoomletClient();const {data:{user}}=await db.auth.getUser();
 if(!user)return {error:'Войдите, чтобы оформить заказ.'};
 const result=await db.rpc('roomlet_checkout',{p_key:key,p_data:data});
 if(result.error)return {error:errorMessage(result.error.message)};
 revalidatePath('/profile/orders');return {id:result.data as string};
}
export async function manualOrder(key:string,data:unknown){
 const {supabase}=await requirePermission('orders');
 if(!validRequest(key,data))return {error:'Проверьте данные заказа.'};
 const result=await supabase.rpc('roomlet_manual_order',{p_key:key,p_data:data});
 if(result.error)return {error:errorMessage(result.error.message)};
 revalidatePath('/studio/orders');return {id:result.data as string};
}
export async function changeOrder(id:string,action:string,data:unknown,key:string){
 const {supabase}=await requirePermission('orders');
 if(!validRequest(key,data))return {error:'Проверьте данные действия.'};
 const result=await supabase.rpc('roomlet_order_action',{p_order:id,p_action:action,p_data:data,p_key:key});
 if(result.error)return {error:errorMessage(result.error.message)};
 revalidatePath('/studio/orders');revalidatePath('/profile/orders');revalidatePath('/catalog');revalidatePath('/');return {ok:true};
}
