import 'server-only';
import {telegramAdmin} from './http.server';
import {chatDeliveryPayload,sendTelegramPayload,sendWithTopicRecovery,topicError,type ChatUpdate} from './communications';
import {ensureInquiryIdentity} from './inquiry.server';
import {telegramFetch} from './telemetry';
import type {TelegramPayload} from './communications';
import {paymentMessage,type PaymentMessageData} from '@/lib/payments/messages';
import {proposalMessage,type ProposalMessageData} from './proposal-message';
type Delivery=TelegramPayload&{needs_context?:boolean;show_context?:boolean;context_title?:string;conversation_id:string};

export async function deliverChatMessage(id:string,prepared?:Delivery){
  const token=process.env.TELEGRAM_BOT_TOKEN;
  if(!token)throw Error('Telegram не подключён.');
  const db=telegramAdmin();
  const claim=prepared?{data:prepared,error:null}:await db.rpc('roomlet_claim_chat_delivery',{p_id:id});
  if(claim.error)throw Error('Не удалось подготовить отправку.');
  if(!claim.data)return;
  const result=await sendWithTopicRecovery(token,chatDeliveryPayload(claim.data),telegramFetch);
  if(result.topicError==='missing'&&claim.data.chat_id<0){
    const recovered=await db.rpc('roomlet_recover_chat_delivery',{p_id:id,p_thread:claim.data.thread_id});
    if(recovered.error)throw Error('Не удалось восстановить тему.');
    return;
  }
  const saved=await db.rpc('roomlet_finish_chat_delivery',{p_id:id,p_status:result.status,p_message:result.messageId});
  if(saved.error)throw Error('Ответ Telegram получен, но статус не сохранён. Проверьте переписку перед повторной отправкой.');
  return result;
}
export async function receiveChat(update:ChatUpdate){
  const db=telegramAdmin();
  const args={p_update:update.updateId,p_chat:update.chatId,p_sender:update.senderId,p_message:update.messageId,p_reply:update.replyTo,p_thread:update.threadId,p_body:update.text,p_attachment:update.attachment};
  let result=await db.rpc('roomlet_receive_chat',args);
  if(result.error)throw Error('Message was not saved');
  if(result.data?.needs_identity){if(!await ensureInquiryIdentity(update))return {accepted:false,needsLink:true};result=await db.rpc('roomlet_receive_chat',args);if(result.error)throw Error('Message was not saved');}
  const item=result.data;
  if(item?.id){
    if(item.needs_topic)await flushTopics();
    const sent=item.payload?await deliverChatMessage(item.id,item.payload):item.needs_topic?await deliverChatMessage(item.id):undefined;
    return {accepted:true,ackUpdateId:item.update_id as number,startsProject:item.starts_project===true,delivered:sent?.status==='sent'||item.delivery==='sent'};
  }return {accepted:false};
}

// Small durable outbox, drained by the existing Node server. Each DB claim is atomic
// across processes. A lost Telegram response stays uncertain, never creates a duplicate.
export async function flushTopics(){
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
}
export async function flushTelegram(){
  const token=process.env.TELEGRAM_BOT_TOKEN;if(!token)return;
  const db=telegramAdmin();
  await flushTopics();
  // Conversations take priority over non-critical notification work.
  const pending=await db.rpc('roomlet_pending_chat_messages');if(pending.error)throw Error('Не удалось проверить очередь переписки.');
  for(const id of pending.data??[])await deliverChatMessage(id);
  for(let i=0;i<20;i++){
    const mirror=await db.rpc('roomlet_claim_chat_mirror');
    if(mirror.error)throw Error('Не удалось проверить копии для рабочей группы.');
    if(!mirror.data)break;
    const sent=await sendWithTopicRecovery(token,mirror.data,telegramFetch);
    const receipt=await db.rpc('roomlet_finish_chat_mirror',{
      p_id:mirror.data.id,p_status:sent.topicError==='missing'?'missing':sent.status,p_message:sent.messageId,
    });
    if(receipt.error)throw Error('Не удалось сохранить статус копии для рабочей группы.');
  }
  await flushNotices(token);
}
async function flushNotices(token:string){
  const db=telegramAdmin();
  for(let i=0;i<20;i++){
    const r=await db.rpc('roomlet_claim_notice');if(r.error)throw Error('Не удалось проверить уведомления.');if(!r.data)break;
    let payload:TelegramPayload=r.data;
    if(r.data.payment_payload){
      const data=r.data.payment_payload as PaymentMessageData,audience=r.data.payment_audience==='team'?'team':'buyer';
      const message=paymentMessage(data,audience);
      const origin=process.env.ROOMLET_SITE_URL;
      const url=audience==='team'&&origin?origin+'/studio/orders/'+data.order_id:r.data.payment_url;
      payload={...r.data,text:message.html,parse_mode:'HTML',reply_markup:message.button&&url?{inline_keyboard:[[{text:message.button,url}]]}:undefined};
    }else if(r.data.proposal_payload){
      payload={...r.data,...proposalMessage(r.data.proposal_payload as ProposalMessageData,process.env.ROOMLET_SITE_URL)};
    }
    const sent=await sendTelegramPayload(token,payload,telegramFetch);
    const saved=await db.rpc('roomlet_finish_notice',{p_id:r.data.id,p_status:sent.status});if(saved.error)throw Error('Не удалось сохранить статус уведомления.');
  }
}
export async function flushTelegramSafely(){try{await flushTelegram();}catch{console.warn('Telegram outbox deferred');}}
export async function flushNoticesSafely(){
  const token=process.env.TELEGRAM_BOT_TOKEN;
  if(token)try{await flushNotices(token);}catch{console.warn('Telegram notices deferred');}
}

export class TelegramRejected extends Error{constructor(public description:unknown){super('Telegram не подтвердил доступ. Проверьте номер группы и права бота.');}}

export async function telegramCall(method:string,payload:Record<string,unknown>={}){
  const token=process.env.TELEGRAM_BOT_TOKEN;
  if(!token)throw Error('Бот ещё не настроен на сервере.');
  const r=await telegramFetch(`https://api.telegram.org/bot${token}/${method}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000),cache:'no-store'});
  const data=await r.json();
  if(data.ok===false)throw new TelegramRejected(data.description);
  if(!r.ok||data.ok!==true)throw Error('Ответ Telegram не подтверждён.');
  return data.result;
}
