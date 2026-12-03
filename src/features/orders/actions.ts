'use server';
import {createRoomletClient} from '@/lib/supabase/server';
import {smallPaymentHint,type SandboxStep} from './model';
import {requirePermission,requireOwner} from '@/features/studio/session';
import {flushTelegramSafely} from '@/lib/telegram/communications.server';
import {reconcilePayment} from '@/lib/payments/service.server';
import {revalidatePath} from 'next/cache';

const messages:Record<string,string>={
 'Sandbox requires RUB':'Для тестовой оплаты выберите изделие с ценой в рублях.',
 'Minimum test payment':smallPaymentHint,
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
 'Test plan required':'Сначала подтвердите тестовый план для текущей версии условий.',
 'Invalid test transition':'Этот тестовый шаг уже завершён или пока недоступен. Обновите карточку.',
 'Payment in progress':'Предыдущий платёж или возврат ещё обрабатывается. Проверьте его состояние в разделе «Оплата».',
 'Buyer acceptance required':'Сначала покупателю нужно подтвердить актуальную версию условий.',
 'Start manufacture first':'Сначала сохраните план и начните изготовление.',
 'Separate manufacturing request':'Оформите готовые изделия и заявку на изготовление отдельно.',
 'Proposal changed':'Условия уже изменились. Обновите страницу и проверьте последнюю версию.',
 'Proposal expired':'Срок готовности прошёл. Мастер должен предложить новую дату.',
 'Invalid proposal':'Проверьте описание, цену, дату и процент предоплаты.',
 'Invalid references':'Для эскиза укажите ссылку https://.',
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

export async function orderProposal(id:string,action:'offer'|'accept'|'changes',version:number,data:Record<string,unknown>,key:string){
 if(!validRequest(key,data)||!Number.isSafeInteger(version))return {error:'Проверьте данные предложения.'};
 const db=await createRoomletClient();
 const {data:{user}}=await db.auth.getUser();
 if(!user)return {error:'Войдите, чтобы продолжить.'};
 if(action==='offer'){
  await requirePermission('orders');
  // The RLS-scoped read only returns operations that this owner may reconcile.
  const active=await db.from('payment_requests').select('id').eq('order_id',id).in('state',['creating','pending','uncertain']);
  if(active.error)return {error:'Не удалось проверить состояние платежей. Повторите позже.'};
  try{for(const request of active.data)await reconcilePayment(request.id);}
  catch{return {error:'ЮKassa уточняет результат платежа. Новые условия можно отправить после подтверждения результата.'};}
 }
 const result=await db.rpc('roomlet_order_proposal',{p_order:id,p_action:action,p_version:version,p_data:data,p_key:key});
 if(result.error)return {error:errorMessage(result.error.message)};
 await flushTelegramSafely();
 revalidatePath('/studio/orders');revalidatePath('/studio/orders/'+id);revalidatePath('/profile/orders');revalidatePath('/profile/orders/'+id);return {ok:true};
}

export async function advanceSandboxManufacture(order:string,step:SandboxStep,version:number,key:string){
 const {supabase}=await requireOwner();
 if(!validRequest(key,{})||!Number.isSafeInteger(version))return {error:'Обновите карточку тестового заказа.'};
 const result=await supabase.rpc('roomlet_sandbox_manufacture',{p_order:order,p_action:step,p_version:version,p_key:key});
 if(result.error)return {error:errorMessage(result.error.message)};
 revalidatePath('/studio/orders');revalidatePath('/studio/orders/'+order);revalidatePath('/profile/orders/'+order);return {ok:true};
}
