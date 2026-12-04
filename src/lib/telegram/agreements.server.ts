import 'server-only';
import {telegramAdmin} from './http.server';
import {telegramFetch} from './telemetry';
import {miniAppButton} from './navigation';
import type {SendResult} from './communications';

export async function saveAgreementNoticeReceipt(noticeId:string,sent:SendResult){
 if(sent.status!=='sent'||!Number.isSafeInteger(sent.messageId)||sent.messageId!<=0||!Number.isSafeInteger(sent.chatId)||sent.chatId!<=0)return;
 const saved=await telegramAdmin().rpc('roomlet_save_agreement_receipt',{p_notice:noticeId,p_chat:sent.chatId,p_message:sent.messageId});
 if(saved.error)throw Error('Не удалось сохранить подтверждение согласования.');
}
export async function flushAgreementEdits(){
 const token=process.env.TELEGRAM_BOT_TOKEN;if(!token)return;
 const db=telegramAdmin();
 for(let i=0;i<20;i++){
  const claim=await db.rpc('roomlet_claim_agreement_edit');if(claim.error)throw Error('Не удалось проверить согласования.');if(!claim.data)return;
  const item=claim.data;
  const path=item.order_id?'/profile/orders/'+item.order_id:'/profile/projects?project='+item.project_id;
  const button=miniAppButton(item.order_id?'Посмотреть заказ':'Посмотреть проект',path,process.env.ROOMLET_SITE_URL,item.chat_id);
  let success=false,terminal=false,retryAfter=300;
  try{
   const response=await telegramFetch(`https://api.telegram.org/bot${token}/editMessageText`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:item.chat_id,message_id:item.message_id,text:item.text,reply_markup:{inline_keyboard:button?[[button]]:[]}}),signal:AbortSignal.timeout(10000),cache:'no-store'});
   const result=await response.json();success=result.ok===true||typeof result.description==='string'&&/message is not modified/i.test(result.description);
   terminal=result.ok===false&&(result.error_code===403||typeof result.description==='string'&&/message to edit not found|message can.t be edited|chat not found/i.test(result.description));
   if(Number.isSafeInteger(result.parameters?.retry_after))retryAfter=result.parameters.retry_after;
  }catch{/* Editing an existing known message is safe to retry; never send a replacement. */}
  const saved=await db.rpc('roomlet_finish_agreement_edit',{p_notice:item.notice_id,p_lease:item.lease,p_success:success,p_terminal:terminal,p_retry_after:retryAfter});if(saved.error)throw Error('Не удалось сохранить обновление согласования.');
 }
}
