import 'server-only';
import {telegramAdmin} from './http.server';
import {editTelegramPaymentKeyboard,type SendResult} from './communications';
import {telegramFetch} from './telemetry';
import {miniAppButton} from './navigation';

export async function savePaymentNoticeReceipt(id:string,result:SendResult){
 if(result.status!=='sent'||!Number.isSafeInteger(result.chatId)||result.chatId!<=0||!Number.isSafeInteger(result.messageId)||result.messageId!<=0)return;
 const saved=await telegramAdmin().rpc('roomlet_save_payment_notice_receipt',{p_id:id,p_chat:result.chatId,p_message:result.messageId});
 if(saved.error)throw Error('Не удалось сохранить квитанцию платёжного уведомления.');
}

export async function flushPaymentNoticeKeyboards(token:string){
 const db=telegramAdmin();
 for(let i=0;i<20;i++){
  const claim=await db.rpc('roomlet_claim_payment_notice_edit');
  if(claim.error)throw Error('Не удалось проверить кнопки платёжных уведомлений.');
  if(!claim.data)break;
  const item=claim.data;
  const button=miniAppButton('Посмотреть заказ','/profile/orders/'+item.order_id,process.env.ROOMLET_SITE_URL,item.chat_id,item.bot_username);
  const result=await editTelegramPaymentKeyboard(token,item.chat_id,item.message_id,{inline_keyboard:button?[[button]]:[]},telegramFetch);
  const saved=await db.rpc('roomlet_finish_payment_notice_edit',{p_id:item.id,p_lease:item.lease,p_status:result.status,p_retry_after:result.retryAfter??60});
  if(saved.error)throw Error('Не удалось сохранить результат обновления кнопок.');
 }
}
