'use server';
import {revalidatePath} from 'next/cache';
import {requireManager,requirePermission} from '@/features/studio/session';
import {telegramAdmin} from '@/lib/telegram/http.server';
import {deliverChatMessage,telegramCall} from '@/lib/telegram/communications.server';
import {issuerOrigin} from '@/lib/telegram/assertion.server';

export async function connectChat(group:string,enabled:boolean){
  const {user}=await requireManager();
  try{
    let id:number|null=null,name='',botName='';
    if(enabled){
      const normalized=group.trim().replace(/^100/,'-100');
      if(!/^-[1-9]\d{0,15}$/.test(normalized)&&!/^@[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(normalized))return {error:'Укажите номер группы или её @username.'};
      const [bot,chat,hook]=await Promise.all([telegramCall('getMe'),telegramCall('getChat',{chat_id:normalized}),telegramCall('getWebhookInfo')]);
      if(!['group','supergroup'].includes(chat.type)||chat.username||chat.active_usernames?.length)return {error:'Для переписки нужна закрытая группа без публичного адреса.'};
      if(hook.url!==issuerOrigin(process.env.ROOMLET_SITE_URL)+'/api/telegram/webhook'||hook.allowed_updates?.length&&!hook.allowed_updates.includes('message'))return {error:'Получение сообщений ботом пока не подключено.'};
      const member=await telegramCall('getChatMember',{chat_id:chat.id,user_id:bot.id});
      if(!['administrator','creator','member'].includes(member.status))return {error:'Добавьте бота в группу с правом отправки сообщений.'};
      if(member.status==='member'&&chat.permissions?.can_send_messages===false)return {error:'Разрешите боту отправлять сообщения в группу.'};
      id=chat.id;name=String(chat.title??'Мастерская').slice(0,100);botName=bot.username;
    }
    const r=await telegramAdmin().rpc('roomlet_configure_chat',{p_actor:user.id,p_group:id,p_name:name,p_bot:botName,p_enabled:enabled});
    if(r.error)return {error:'Не удалось сохранить подключение.'};
    revalidatePath('/studio/settings');revalidatePath('/studio/messages');revalidatePath('/custom');
    return {saved:true};
  }catch(e){return {error:e instanceof Error?e.message:'Telegram пока недоступен. Попробуйте позже.'};}
}
export async function replyToConversation(conversation:string,body:string,key:string){
  const {supabase}=await requirePermission('customers');
  if(!/^[a-f0-9-]{36}$/i.test(conversation)||!/^[a-f0-9-]{36}$/i.test(key)||!body.trim()||body.length>3500)return {error:'Напишите сообщение до 3500 символов.'};
  try{
    const queued=await supabase.rpc('roomlet_queue_chat_reply',{p_conversation:conversation,p_body:body,p_key:key});
    if(queued.error)return {error:'Не удалось сохранить ответ. Проверьте подключение и обновите переписку.'};
    await deliverChatMessage(queued.data);
    revalidatePath('/studio/messages');
    return {saved:true};
  }catch(e){revalidatePath('/studio/messages');return {error:e instanceof Error?e.message:'Статус отправки не подтверждён. Проверьте историю.'};}
}
