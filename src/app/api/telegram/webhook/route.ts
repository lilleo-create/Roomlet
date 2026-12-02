import {parseChatUpdate,sendTelegramPayload} from '@/lib/telegram/communications';
import {receiveChat,telegramCall,discussionButtons,flushTelegramSafely} from '@/lib/telegram/communications.server';
import {botReply,parseCommand,validWebhookSecret} from '@/lib/telegram/bot';
import {boundedText,telegramAdmin} from '@/lib/telegram/http.server';
import {issuerOrigin} from '@/lib/telegram/assertion.server';
import {parsePrivateInteraction,contextMenu} from '@/lib/telegram/routing';
export const runtime='nodejs';
const ack=()=>new Response(null,{status:200});
export async function POST(request:Request){
 if(!validWebhookSecret(request.headers.get('x-telegram-bot-api-secret-token'),process.env.TELEGRAM_WEBHOOK_SECRET))return new Response(null,{status:403});
 let raw;try{raw=JSON.parse(await boundedText(request,65536));}catch{return new Response(null,{status:400});}
 const chat=parseChatUpdate(raw),interaction=parsePrivateInteraction(raw),command=parseCommand(raw);
 if(!chat&&!interaction)return ack();
 try{
  const token=process.env.TELEGRAM_BOT_TOKEN;if(!token)return new Response(null,{status:503});
  const db=telegramAdmin(),status=await db.rpc('roomlet_chat_status');if(status.error)return new Response(null,{status:503});
  if(chat&&status.data?.enabled){const accepted=await receiveChat(chat);if(accepted||!chat.private)return ack();}
  if(!interaction)return ack();
  const claim=await db.rpc('claim_telegram_update',{event_id:interaction.updateId});if(claim.error)return new Response(null,{status:503});if(!claim.data)return ack();
  const origin=issuerOrigin(process.env.ROOMLET_SITE_URL),menu=contextMenu(origin);
  let text=menu.text,buttons=menu.buttons;const action=interaction.action;
  if(action==='done'||action==='orders'||command?.command==='start'&&!action){
   const cleared=await db.rpc('roomlet_select_context',{p_sender:interaction.senderId,p_conversation:null,p_update:interaction.updateId});if(cleared.error)throw Error('Context unavailable');
   if(action==='done')text='Обсуждение завершено. Следующие сообщения не будут пересылаться мастеру. Чтобы продолжить, выберите заказ.';
  }
  if(status.data?.enabled&&(action==='orders'||action?.startsWith('context:')||action?.startsWith('order:')||action?.startsWith('project:'))){
   const choices=await db.rpc('roomlet_chat_choices',{p_sender:interaction.senderId});if(choices.error)throw Error('Choices unavailable');
   const items=choices.data.items as {id:string;title:string;order_id:string|null;project_id:string|null}[];
   if(!choices.data.linked){text='Чтобы обсудить заказ, войдите в Roomlet и привяжите этот Telegram в настройках профиля.';buttons=[[{text:'Привязать Telegram',web_app:{url:origin+'/mini?next=%2Fprofile%2Fsettings'}}],...menu.buttons];}
   else if(action==='orders'){text=items.length?'Выберите заказ или отправленную заявку. Сообщения будут видны только в выбранном обсуждении.':'У вас пока нет заказов и отправленных заявок.';buttons=[...items.map(c=>[{text:c.title,callback_data:'context:'+c.id}]),...menu.buttons];}
   else{
    const [kind,id]=action!.split(':');const item=items.find(c=>kind==='context'?c.id===id:kind==='order'?c.order_id===id:c.project_id===id);
    if(!item){text='Это обсуждение недоступно вашему аккаунту. Выберите свой заказ.';}
    else{const selected=await db.rpc('roomlet_select_context',{p_sender:interaction.senderId,p_conversation:item.id,p_update:interaction.updateId});if(selected.error)throw Error('Context unavailable');
     text=selected.data?item.title+'\n\nОбсуждение открыто. Напишите сообщение или прикрепите фото, видео, голосовое сообщение или файл до 20 МБ. Ответ придёт сюда. После двух часов без сообщений потребуется снова выбрать заказ.':'Выбор уже изменился. Откройте нужное обсуждение ещё раз.';buttons=discussionButtons().inline_keyboard;
    }
   }
  }else if(!status.data?.enabled){text='Переписка временно недоступна. Сообщение не было передано мастеру.';}
  else if(command&&!['start','orders','support','done','custom'].includes(command.command)){const reply=botReply(command.command,origin);text=reply.text;buttons=reply.buttons;}
  const sent=await sendTelegramPayload(token,{chat_id:interaction.senderId,text,reply_markup:{inline_keyboard:buttons}});
  await db.rpc('finish_telegram_update',{event_id:interaction.updateId,outcome:sent.status});
  if(interaction.callbackId){try{await telegramCall('answerCallbackQuery',{callback_query_id:interaction.callbackId});}catch{/* Expired UI acknowledgement does not repeat delivery. */}}
  await flushTelegramSafely();return ack();
 }catch{return new Response(null,{status:503});}
}
