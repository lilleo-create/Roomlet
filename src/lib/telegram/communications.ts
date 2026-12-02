export type ChatUpdate={updateId:number;messageId:number;chatId:number;senderId:number;name:string;text:string;private:boolean;replyTo:number|null};
export function parseChatUpdate(value:unknown):ChatUpdate|null{
  if(!value||typeof value!=='object')return null;
  const u=value as {update_id?:number;message?:{message_id?:number;text?:string;sender_chat?:unknown;from?:{id?:number;is_bot?:boolean;first_name?:string;last_name?:string};chat?:{id?:number;type?:string};reply_to_message?:{message_id?:number}}};
  const m=u.message,c=m?.chat,f=m?.from;
  if(!Number.isSafeInteger(u.update_id)||u.update_id!<0||!Number.isSafeInteger(m?.message_id)||m!.message_id!<=0||!Number.isSafeInteger(c?.id)||!Number.isSafeInteger(f?.id)||f!.id!<=0||f?.is_bot!==false||m?.sender_chat||typeof m?.text!=='string'||!m.text.trim()||m.text.length>3500||m.text.startsWith('/'))return null;
  const privateChat=c?.type==='private';
  if(privateChat?c!.id!==f.id:!['group','supergroup'].includes(c?.type??'')||c!.id!>=0||!Number.isSafeInteger(m.reply_to_message?.message_id))return null;
  return {updateId:u.update_id!,messageId:m.message_id!,chatId:c!.id!,senderId:f.id!,name:[f.first_name,f.last_name].filter(Boolean).join(' ').slice(0,100)||'Покупатель',text:m.text.trim(),private:privateChat,replyTo:privateChat?null:m.reply_to_message!.message_id!};
}
export type SendResult={status:'sent'|'failed'|'uncertain';messageId:number|null};
// A timeout may already have delivered a message. Never automatically retry it.
export async function sendTelegramText(token:string,chatId:number,text:string,fetcher:typeof fetch=fetch):Promise<SendResult>{
  try{
    const r=await fetcher(`https://api.telegram.org/bot${token}/sendMessage`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chatId,text,link_preview_options:{is_disabled:true}}),signal:AbortSignal.timeout(10000),cache:'no-store'});
    const data=await r.json();
    if(r.ok&&data.ok===true&&Number.isSafeInteger(data.result?.message_id))return {status:'sent',messageId:data.result.message_id};
    return {status:data.ok===false?'failed':'uncertain',messageId:null};
  }catch{return {status:'uncertain',messageId:null};}
}
