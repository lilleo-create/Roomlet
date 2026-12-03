'use server';
import {createRoomletClient} from '@/lib/supabase/server';
import {paymentConfigured,reconcilePayment} from '@/lib/payments/service.server';
import {flushTelegramSafely} from '@/lib/telegram/communications.server';
import {revalidatePath} from 'next/cache';

const uuid=(value:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
function refresh(order:string){revalidatePath('/studio/orders/'+order);revalidatePath('/profile/orders/'+order);}
async function session(){const db=await createRoomletClient();const {data:{user}}=await db.auth.getUser();if(!user)throw Error('Войдите в аккаунт.');return db;}
export async function createPaymentFixture(kind:string,key:string){
 if(!uuid(key))return {error:'Обновите страницу.'};
 const db=await session(),r=await db.rpc('roomlet_payment_fixture',{p_kind:kind,p_key:key});
 if(r.error)return {error:'Тестовый сценарий доступен только владельцу.'};
 revalidatePath('/studio/orders');return {id:r.data as string};
}
export async function requestPayment(order:string,key:string,purpose='product',parent:string|null=null,amount:number|null=null){
 if(!uuid(order)||!uuid(key)||parent&&!uuid(parent)||!['product','delivery'].includes(purpose))return {error:'Некорректный запрос.'};
 if(!paymentConfigured())return {error:'Тестовая ЮKassa ещё не подключена.'};
 const db=await session(),result=await db.rpc('roomlet_payment_reserve',{p_order:order,p_key:key,p_kind:parent?'refund':'receipt',p_purpose:purpose,p_parent:parent,p_amount:amount});
 if(result.error)return {error:'Запрос недоступен. Проверьте согласованные условия, остаток и права владельца.'};
 try{
  const payment=await reconcilePayment(result.data.id);
  await flushTelegramSafely();refresh(order);return payment.state==='failed'?{error:'ЮKassa отклонила запрос. Проверьте подключение и условия перед новым запросом.'}:{ok:true};
 }catch{
  const saved=await db.from('payment_requests').select('state').eq('id',result.data.id).single();
  refresh(order);return {error:saved.data?.state==='failed'?'ЮKassa отклонила запрос. Проверьте подключение и условия перед новым запросом.':'Результат уточняется. Нажмите «Проверить состояние»; новую операцию создавать не нужно.'};
 }
}
export async function checkPayments(order:string){
 if(!uuid(order))return {error:'Некорректный заказ.'};
 const db=await session();
 // Owner guard and ownership are rechecked in PostgreSQL before service access.
 const access=await db.rpc('roomlet_payment_notices',{p_order:order});if(access.error)return {error:'Недостаточно прав для проверки.'};
 const result=await db.from('payment_requests').select('id').eq('order_id',order).in('state',['creating','pending','uncertain']).limit(10);
 if(result.error)return {error:'Не удалось загрузить платежи.'};
 try{for(const r of result.data)await reconcilePayment(r.id);await flushTelegramSafely();refresh(order);return {ok:true};}
 catch{refresh(order);return {error:'ЮKassa пока не подтвердила результат. Не оплачивайте повторно; повторите проверку позже.'};}
}
export async function agreeDeliveryPayment(order:string,amount:number){
 if(!uuid(order)||!Number.isSafeInteger(amount))return {error:'Проверьте сумму.'};
 const db=await session(),result=await db.rpc('roomlet_payment_delivery',{p_order:order,p_amount:amount});
 if(result.error)return {error:'Не удалось сохранить стоимость. Проверьте права и существующие запросы доставки.'};refresh(order);return {ok:true};
}
export async function reviewTestPayment(order:string){
 if(!uuid(order))return {error:'Некорректный заказ.'};
 const db=await session(),r=await db.rpc('roomlet_payment_review',{p_order:order});if(r.error)return {error:'Не удалось подтвердить проверку.'};refresh(order);return {ok:true};
}

export async function getPaymentQuote(order:string){
 if(!uuid(order))return {error:'Некорректный заказ.'};
 const db=await session(),r=await db.rpc('roomlet_payment_quote',{p_order:order});
 return r.error?{error:'Не удалось получить доступные платежи. Проверьте согласованные условия и права.'}:{quote:r.data};
}
export async function preparePaymentRequest(order:string,purpose:string,stage:string,terms:number,message:string,key:string,send:boolean,expected:number,request:string|null){
 if(!uuid(order)||!uuid(key)||!['product','delivery'].includes(purpose)||!['deposit','full','balance','delivery'].includes(stage)||message.length>1000||!Number.isSafeInteger(terms)||!Number.isSafeInteger(expected)||expected<1||request!==null&&!uuid(request))return {error:'Проверьте параметры запроса.'};
 if(!paymentConfigured())return {error:'Тестовая ЮKassa ещё не подключена.'};
 const db=await session(),r=await db.rpc('roomlet_payment_prepare',{p_order:order,p_purpose:purpose,p_stage:stage,p_terms:terms,p_message:message,p_key:key,p_send:send,p_expected:expected,p_request:request});
 if(r.error)return {error:'Условия или доступные платежи изменились. Закройте окно и откройте запрос заново.'};
 try{
  const payment=await reconcilePayment(r.data.id);
  if(payment.state==='pending'&&payment.confirmation_url){
   if(send){const dispatched=await db.rpc('roomlet_payment_dispatch',{p_id:payment.id});if(dispatched.error)throw Error('Dispatch unavailable');await flushTelegramSafely();}
   const notices=send?await db.rpc('roomlet_payment_notices',{p_order:order}):null;
   const delivery=notices?.data?.find((n:{request_id:string;request:boolean;state:string})=>n.request_id===payment.id&&n.request)?.state;
   refresh(order);return {url:payment.confirmation_url,id:payment.id,delivery,note:r.data.request_note as string};
  }
  refresh(order);return {error:payment.state==='succeeded'?'Этот платёж уже получен. Обновите карточку.':'Результат уточняется. Проверьте состояние существующей операции.'};
 }catch{refresh(order);return {error:'Ответ уточняется. Проверьте состояние; новый платёж создавать не нужно.'};}
}
export async function createPaymentProject(key:string){
 if(!uuid(key))return {error:'Обновите страницу.'};const db=await session(),r=await db.rpc('roomlet_payment_project_fixture',{p_key:key});
 if(r.error)return {error:'Тестовый проект доступен только владельцу.'};revalidatePath('/studio/projects');revalidatePath('/profile/projects');return {id:r.data as string};
}
