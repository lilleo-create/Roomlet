'use server';
import {revalidatePath} from 'next/cache';
import {requireManager,requirePermission} from '@/features/studio/session';
import {telegramAdmin} from '@/lib/telegram/http.server';
import {deliverChatMessage,telegramCall,flushTelegramSafely} from '@/lib/telegram/communications.server';
import {issuerOrigin} from '@/lib/telegram/assertion.server';
import {after} from 'next/server';
import {traceTelegram} from '@/lib/telegram/telemetry';

export async function connectChat(group:string,enabled:boolean,notificationThread=''){
  const {user}=await requireManager();
  try{
    let id:number|null=null,name='',botName='';
    if(enabled){
      const normalized=group.trim().replace(/^100/,'-100');
      if(!/^-[1-9]\d{0,15}$/.test(normalized)&&!/^@[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(normalized))return {error:'Укажите номер группы или её @username.'};
      const [bot,chat,hook]=await Promise.all([telegramCall('getMe'),telegramCall('getChat',{chat_id:normalized}),telegramCall('getWebhookInfo')]);
      if(chat.type!=='supergroup'||!chat.is_forum||chat.username||chat.active_usernames?.length)return {error:'Для переписки нужна закрытая группа с включёнными темами.'};
      if(hook.url!==issuerOrigin(process.env.ROOMLET_SITE_URL)+'/api/telegram/webhook'||hook.allowed_updates?.length&&!hook.allowed_updates.includes('message'))return {error:'Получение сообщений ботом пока не подключено.'};
      const member=await telegramCall('getChatMember',{chat_id:chat.id,user_id:bot.id});
      if(member.status!=='administrator'||!member.can_manage_topics)return {error:'В Telegram назначьте бота администратором группы с правом «Управление темами».'};
      const thread=notificationThread.trim()?Number(notificationThread):null;
      if(thread!==null&&(!Number.isSafeInteger(thread)||thread<=1))return {error:'Укажите номер темы «Уведомления». General использовать нельзя.'};
      if(!process.env.TELEGRAM_WEBHOOK_SECRET)return {error:'Получение сообщений ботом пока не подключено.'};
      await telegramCall('setWebhook',{url:hook.url,secret_token:process.env.TELEGRAM_WEBHOOK_SECRET,allowed_updates:['message','callback_query'],max_connections:1});
      id=chat.id;name=String(chat.title??'Мастерская').slice(0,100);botName=bot.username;
    }
    const r=enabled?await telegramAdmin().rpc('roomlet_configure_topics',{p_actor:user.id,p_group:id,p_name:name,p_bot:botName,p_notifications:notificationThread.trim()?Number(notificationThread):null}):await telegramAdmin().rpc('roomlet_configure_chat',{p_actor:user.id,p_group:id,p_name:name,p_bot:botName,p_enabled:false});
    if(r.error)return {error:'Не удалось сохранить подключение.'};
    await flushTelegramSafely();revalidatePath('/studio/settings');revalidatePath('/studio/messages');revalidatePath('/custom');
    return {saved:true};
  }catch(e){return {error:e instanceof Error?e.message:'Telegram пока недоступен. Попробуйте позже.'};}
}
export async function replyToConversation(conversation:string,body:string,key:string){
  const {supabase}=await requirePermission('customers');
  if(!/^[a-f0-9-]{36}$/i.test(conversation)||!/^[a-f0-9-]{36}$/i.test(key)||!body.trim()||body.length>3500)return {error:'Напишите сообщение до 3500 символов.'};
  try{
    const queued=await supabase.rpc('roomlet_queue_chat_reply',{p_conversation:conversation,p_body:body,p_key:key});
    if(queued.error)return {error:'Не удалось сохранить ответ. Проверьте подключение и обновите переписку.'};
    await traceTelegram('studio_reply',undefined,()=>deliverChatMessage(queued.data));after(flushTelegramSafely);
    revalidatePath('/studio/messages');
    return {saved:true};
  }catch(e){revalidatePath('/studio/messages');return {error:e instanceof Error?e.message:'Статус отправки не подтверждён. Проверьте историю.'};}
}

export async function retryMessage(id:string){
 const {supabase}=await requirePermission('customers');
 if(!/^[a-f0-9-]{36}$/i.test(id))return {error:'Сообщение недоступно.'};
 const result=await supabase.rpc('roomlet_retry_chat',{p_id:id});
 if(result.error)return {error:'Повторная отправка недоступна. Обновите переписку и проверьте состояние сообщения.'};
 try{await traceTelegram('studio_retry',undefined,()=>deliverChatMessage(id));after(flushTelegramSafely);revalidatePath('/studio/messages');return {saved:true};}
 catch{revalidatePath('/studio/messages');return {error:'Не удалось подтвердить отправку. Обновите переписку.'};}
}

export async function beginDiscussion(conversation:string){
 const {supabase}=await requirePermission('customers');
 const result=await supabase.rpc('roomlet_begin_discussion',{p_conversation:conversation});
 if(result.error)return {error:'Покупателю нужно привязать Telegram в профиле Roomlet. После этого вы сможете начать обсуждение.'};
 await flushTelegramSafely();revalidatePath('/studio/messages');return {saved:true};
}
