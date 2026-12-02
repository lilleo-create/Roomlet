import 'server-only';
import {telegramAdmin} from './http.server';
import {sendTelegramText,type ChatUpdate} from './communications';

export async function deliverChatMessage(id:string){
  const token=process.env.TELEGRAM_BOT_TOKEN;
  if(!token)throw Error('Telegram не подключён.');
  const db=telegramAdmin();
  const claim=await db.rpc('roomlet_claim_chat_delivery',{p_id:id});
  if(claim.error)throw Error('Не удалось подготовить отправку.');
  if(!claim.data)return;
  const result=await sendTelegramText(token,claim.data.chat_id,claim.data.text);
  const saved=await db.rpc('roomlet_finish_chat_delivery',{p_id:id,p_status:result.status,p_message:result.messageId});
  if(saved.error)throw Error('Ответ Telegram получен, но статус не сохранён. Проверьте переписку перед повторной отправкой.');
}
export async function receiveChat(update:ChatUpdate){
  const db=telegramAdmin();
  const result=await db.rpc('roomlet_ingest_chat',{p_update:update.updateId,p_chat:update.chatId,p_sender:update.senderId,p_message:update.messageId,p_reply:update.replyTo,p_name:update.name,p_body:update.text});
  if(result.error)throw Error('Message was not saved');
  if(result.data)await deliverChatMessage(result.data);
}

export async function telegramCall(method:string,payload:Record<string,unknown>={}){
  const token=process.env.TELEGRAM_BOT_TOKEN;
  if(!token)throw Error('Бот ещё не настроен на сервере.');
  const r=await fetch(`https://api.telegram.org/bot${token}/${method}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000),cache:'no-store'});
  const data=await r.json();
  if(!r.ok||data.ok!==true)throw Error('Telegram не подтвердил доступ. Проверьте номер группы и права бота.');
  return data.result;
}
