import 'server-only';
import {telegramAdmin} from './http.server';
import {sendTelegramPayload,sendWithTopicRecovery,topicError,type ChatUpdate} from './communications';
import {ensureInquiryIdentity} from './inquiry.server';

export async function deliverChatMessage(id:string){
  const token=process.env.TELEGRAM_BOT_TOKEN;
  if(!token)throw Error('Telegram не подключён.');
  const db=telegramAdmin();
  const claim=await db.rpc('roomlet_claim_chat_delivery',{p_id:id});
  if(claim.error)throw Error('Не удалось подготовить отправку.');
  if(!claim.data)return;
  const result=await sendWithTopicRecovery(token,{...claim.data,reply_markup:claim.data.chat_id>0&&claim.data.needs_context?{inline_keyboard:[[{text:'Ответить',callback_data:'context:'+claim.data.conversation_id}]]}:undefined});
  if(result.topicError==='missing'&&claim.data.chat_id<0){
    const recovered=await db.rpc('roomlet_recover_chat_delivery',{p_id:id,p_thread:claim.data.thread_id});
    if(recovered.error)throw Error('Не удалось восстановить тему.');
    return;
  }
  const saved=await db.rpc('roomlet_finish_chat_delivery',{p_id:id,p_status:result.status,p_message:result.messageId});
  if(saved.error)throw Error('Ответ Telegram получен, но статус не сохранён. Проверьте переписку перед повторной отправкой.');
}
export async function receiveChat(update:ChatUpdate){
  const db=telegramAdmin();
  if(update.private&&!update.replyTo){const intent=await db.rpc('roomlet_inquiry_intent',{p_sender:update.senderId,p_update:update.updateId});if(intent.error)throw Error('Context unavailable');if(intent.data&&!await ensureInquiryIdentity(update))return {accepted:false,needsLink:true};}
  const result=await db.rpc('roomlet_ingest_context_message',{p_update:update.updateId,p_chat:update.chatId,p_sender:update.senderId,p_message:update.messageId,p_reply:update.replyTo,p_thread:update.threadId,p_body:update.text,p_attachment:update.attachment});
  if(result.error)throw Error('Message was not saved');
  if(result.data){await flushTelegram();await deliverChatMessage(result.data);const receipt=await db.rpc('roomlet_chat_receipt',{p_id:result.data});if(receipt.error)throw Error('Receipt unavailable');return {accepted:true,ackUpdateId:receipt.data?.update_id as number,startsProject:receipt.data?.starts_project===true,delivered:receipt.data?.delivery==='sent'};}return {accepted:false};
}

// Small durable outbox, drained by the existing Node server. Each DB claim is atomic
// across processes. A lost Telegram response stays uncertain, never creates a duplicate.
export async function flushTelegram(){
  const token=process.env.TELEGRAM_BOT_TOKEN;if(!token)return;
  const db=telegramAdmin();
  for(let i=0;i<20;i++){
    const r=await db.rpc('roomlet_claim_topic');if(r.error)throw Error('Не удалось проверить темы.');if(!r.data)break;
    let status='uncertain',thread:number|null=null;
    try{
      if(r.data.operation==='rename'){await telegramCall('editForumTopic',{chat_id:r.data.group_id,message_thread_id:r.data.thread_id,name:r.data.title});thread=r.data.thread_id;status='ready';}
      else{const t=await telegramCall('createForumTopic',{chat_id:r.data.group_id,name:r.data.title});if(Number.isSafeInteger(t.message_thread_id)&&t.message_thread_id>1){thread=t.message_thread_id;status='ready';}}
    }catch(e){if(e instanceof TelegramRejected){const reason=topicError(e.description);status=reason==='missing'?'missing':'failed';if(reason==='unchanged'&&r.data.operation==='rename'){status='ready';thread=r.data.thread_id;}}}
    const saved=await db.rpc('roomlet_finish_topic',{p_id:r.data.id,p_status:status,p_thread:thread});if(saved.error)throw Error('Не удалось сохранить тему.');
  }
  for(let i=0;i<20;i++){
    const r=await db.rpc('roomlet_claim_notice');if(r.error)throw Error('Не удалось проверить уведомления.');if(!r.data)break;
    const sent=await sendTelegramPayload(token,r.data);
    const saved=await db.rpc('roomlet_finish_notice',{p_id:r.data.id,p_status:sent.status});if(saved.error)throw Error('Не удалось сохранить статус уведомления.');
  }
  const pending=await db.rpc('roomlet_pending_chat_messages');if(pending.error)throw Error('Не удалось проверить очередь переписки.');
  for(const id of pending.data??[])await deliverChatMessage(id);
}
export async function flushTelegramSafely(){try{await flushTelegram();}catch{console.warn('Telegram outbox deferred');}}

export class TelegramRejected extends Error{constructor(public description:unknown){super('Telegram не подтвердил доступ. Проверьте номер группы и права бота.');}}

export async function telegramCall(method:string,payload:Record<string,unknown>={}){
  const token=process.env.TELEGRAM_BOT_TOKEN;
  if(!token)throw Error('Бот ещё не настроен на сервере.');
  const r=await fetch(`https://api.telegram.org/bot${token}/${method}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000),cache:'no-store'});
  const data=await r.json();
  if(data.ok===false)throw new TelegramRejected(data.description);
  if(!r.ok||data.ok!==true)throw Error('Ответ Telegram не подтверждён.');
  return data.result;
}
