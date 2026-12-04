export type Attachment={kind:'photo'|'document'|'video'|'audio'|'voice'|'animation';file_id:string;name:string;size:number|null;has_caption?:boolean};
export type ChatUpdate={updateId:number;messageId:number;chatId:number;senderId:number;name:string;text:string;private:boolean;replyTo:number|null;threadId:number|null;attachment:Attachment|null};
export function parseChatUpdate(value:unknown):ChatUpdate|null{
  if(!value||typeof value!=='object')return null;
  type File={file_id?:string;file_name?:string;file_size?:number};
  const u=value as {update_id?:number;message?:{message_id?:number;message_thread_id?:number;text?:string;caption?:string;photo?:File[];document?:File;video?:File;audio?:File;voice?:File;animation?:File;sender_chat?:unknown;from?:{id?:number;is_bot?:boolean;first_name?:string;last_name?:string};chat?:{id?:number;type?:string};reply_to_message?:{message_id?:number}}};
  const m=u.message,c=m?.chat,f=m?.from;
  if(!Number.isSafeInteger(u.update_id)||u.update_id!<0||!Number.isSafeInteger(m?.message_id)||m!.message_id!<=0||!Number.isSafeInteger(c?.id)||!Number.isSafeInteger(f?.id)||f!.id!<=0||f?.is_bot!==false||m?.sender_chat)return null;
  let attachment:Attachment|null=null;
  for(const kind of ['photo','animation','document','video','audio','voice'] as const){const file=kind==='photo'?m?.photo?.at(-1):m?.[kind];if(file){if(typeof file.file_id!=='string'||file.file_id.length>512||file.file_size!==undefined&&(!Number.isSafeInteger(file.file_size)||file.file_size>20*1024*1024||file.file_size<0))return null;attachment={kind,file_id:file.file_id,name:(file.file_name??kind).slice(0,200),size:file.file_size??null};break;}}
  if(attachment)attachment.has_caption=!!m?.caption?.trim();
  const text=m?.text??m?.caption??(attachment?'Вложение':'');
  if(!text.trim()||text.length>3500||text.trimStart().startsWith('/'))return null;
  const privateChat=c?.type==='private';
  if(privateChat?c!.id!==f.id:!['group','supergroup'].includes(c?.type??'')||c!.id!>=0||!Number.isSafeInteger(m!.reply_to_message?.message_id)||!Number.isSafeInteger(m!.message_thread_id)||m!.message_thread_id!<=1)return null;
  return {updateId:u.update_id!,messageId:m!.message_id!,chatId:c!.id!,senderId:f.id!,name:[f.first_name,f.last_name].filter(Boolean).join(' ').slice(0,100)||'Покупатель',text:text.trim(),private:privateChat,replyTo:Number.isSafeInteger(m!.reply_to_message?.message_id)?m!.reply_to_message!.message_id!:null,threadId:privateChat?null:m!.message_thread_id!,attachment};
}
export type TopicError='closed'|'missing'|'unchanged';
export function topicError(description:unknown):TopicError|undefined{
 if(typeof description!=='string')return;
 if(/TOPIC_CLOSED/i.test(description))return 'closed';
 if(/TOPIC_DELETED|TOPIC_ID_INVALID|MESSAGE_THREAD_INVALID|message thread not found/i.test(description))return 'missing';
 if(/TOPIC_NOT_MODIFIED/i.test(description))return 'unchanged';
}
export type SendResult={status:'sent'|'failed'|'uncertain';messageId:number|null;chatId?:number;topicError?:TopicError};
// A timeout may already have delivered a message. Never automatically retry it.
export async function sendTelegramText(token:string,chatId:number,text:string,fetcher:typeof fetch=fetch):Promise<SendResult>{
 return sendTelegramPayload(token,{chat_id:chatId,text},fetcher);
}
export type TelegramPayload={chat_id:number;text:string;thread_id?:number|null;attachment?:Attachment|null;reply_markup?:unknown;parse_mode?:'HTML'};
export type ChatDelivery=TelegramPayload&{show_context?:boolean;context_title?:string;conversation_id:string};
// Context is navigation, never a prefix or caption in the master's message.
export function chatDeliveryPayload(p:ChatDelivery):TelegramPayload{
 return {...p,reply_markup:p.chat_id>0&&p.show_context?{inline_keyboard:[[{text:(p.context_title||'Открыть обсуждение').slice(0,100),callback_data:'context:'+p.conversation_id}]]}:undefined};
}
export async function sendTelegramPayload(token:string,p:TelegramPayload,fetcher:typeof fetch=fetch):Promise<SendResult>{
  // Never allow a group destination without a concrete non-General topic.
  if(p.chat_id<0&&(!Number.isSafeInteger(p.thread_id)||p.thread_id!<=1))return {status:'failed',messageId:null};
  const kind=p.attachment?.kind;const method=kind?'send'+kind[0].toUpperCase()+kind.slice(1):'sendMessage';
  const body={chat_id:p.chat_id,...(p.thread_id?{message_thread_id:p.thread_id}:{}),...(kind?{[kind]:p.attachment!.file_id,...(p.text?{caption:p.text.slice(0,1024)}:{})}:{text:p.text}),...(p.reply_markup?{reply_markup:p.reply_markup}:{}),...(p.parse_mode?{parse_mode:p.parse_mode}:{}),link_preview_options:{is_disabled:true}};
  try{
    const r=await fetcher(`https://api.telegram.org/bot${token}/${method}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(10000),cache:'no-store'});
    const data=await r.json();
    if(r.ok&&data.ok===true&&Number.isSafeInteger(data.result?.message_id))return {status:'sent',messageId:data.result.message_id,...(Number.isSafeInteger(data.result?.chat?.id)?{chatId:data.result.chat.id}:{})};
    const reason=data.ok===false?topicError(data.description):undefined;
    return {status:data.ok===false?'failed':'uncertain',messageId:null,...(reason?{topicError:reason}:{})};
  }catch{return {status:'uncertain',messageId:null};}
}
export type KeyboardEditResult={status:'done'|'unavailable'|'retry';retryAfter?:number};
// Replacing a keyboard is idempotent, including after an unknown network result.
// It must never fall back to sending a new message or editing its text.
export async function editTelegramPaymentKeyboard(token:string,chatId:number,messageId:number,replyMarkup:unknown,fetcher:typeof fetch=fetch):Promise<KeyboardEditResult>{
 if(!Number.isSafeInteger(chatId)||chatId<=0||!Number.isSafeInteger(messageId)||messageId<=0)return {status:'unavailable'};
 try{
  const response=await fetcher(`https://api.telegram.org/bot${token}/editMessageReplyMarkup`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chatId,message_id:messageId,reply_markup:replyMarkup}),signal:AbortSignal.timeout(10000),cache:'no-store'});
  const data=await response.json();
  if(response.ok&&data.ok===true||data.ok===false&&/message is not modified/i.test(data.description??''))return {status:'done'};
  if(response.status===429||data.error_code===429)return {status:'retry',retryAfter:Number.isSafeInteger(data.parameters?.retry_after)?Math.max(1,Math.min(86400,data.parameters.retry_after)):60};
  if(data.ok===false&&[400,403].includes(data.error_code))return {status:'unavailable'};
  return {status:'retry'};
 }catch{return {status:'retry'};}
}
// Reopening is safe to repeat. Resend only after Telegram explicitly rejected the first send.
export async function sendWithTopicRecovery(token:string,p:TelegramPayload,fetcher:typeof fetch=fetch):Promise<SendResult>{
 const first=await sendTelegramPayload(token,p,fetcher);
 if(first.topicError!=='closed'||p.chat_id>=0||!p.thread_id)return first;
 try{
  const response=await fetcher(`https://api.telegram.org/bot${token}/reopenForumTopic`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:p.chat_id,message_thread_id:p.thread_id}),signal:AbortSignal.timeout(10000),cache:'no-store'});
  const data=await response.json(),reason=data.ok===false?topicError(data.description):undefined;
  if(response.ok&&data.ok===true||reason==='unchanged')return sendTelegramPayload(token,p,fetcher);
  return {status:'failed',messageId:null,...(reason?{topicError:reason}:{})};
 }catch{return {status:'failed',messageId:null};}
}
