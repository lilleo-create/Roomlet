import {parseChatUpdate,sendTelegramPayload} from '@/lib/telegram/communications';
import {receiveChat,telegramCall,flushTelegramSafely} from '@/lib/telegram/communications.server';
import {botReply,parseCommand,validWebhookSecret} from '@/lib/telegram/bot';
import {boundedText,telegramAdmin} from '@/lib/telegram/http.server';
import {issuerOrigin} from '@/lib/telegram/assertion.server';
import {parsePrivateInteraction,contextMenu,discussionButtons,orderChoices,projectMenu} from '@/lib/telegram/routing';
import {after} from 'next/server';
import {traceTelegram,telegramFetch} from '@/lib/telegram/telemetry';
import {flushAgreementEdits} from '@/lib/telegram/agreements.server';
export const runtime='nodejs';
const ack=()=>new Response(null,{status:200});
export async function POST(request:Request){
 if(!validWebhookSecret(request.headers.get('x-telegram-bot-api-secret-token'),process.env.TELEGRAM_WEBHOOK_SECRET))return new Response(null,{status:403});
 let raw;try{raw=JSON.parse(await boundedText(request,65536));}catch{return new Response(null,{status:400});}
 const chat=parseChatUpdate(raw),interaction=parsePrivateInteraction(raw),command=parseCommand(raw);
 if(!chat&&!interaction)return ack();
 return traceTelegram(chat?(chat.private?'customer_message':'master_reply'):(interaction?.action?.split(':')[0]??command?.command??'menu'),raw.message?.date,async()=>{
 after(flushTelegramSafely);
 try{
  const token=process.env.TELEGRAM_BOT_TOKEN;if(!token)return new Response(null,{status:503});
  const db=telegramAdmin();
  const origin=issuerOrigin(process.env.ROOMLET_SITE_URL);let needsLink=false;
  if(chat){const received=await receiveChat(chat);needsLink=received.needsLink===true;
   if(received.accepted){
    if(received.startsProject){const receipt=await db.rpc('claim_telegram_update',{event_id:received.ackUpdateId});if(receipt.error)throw Error('Receipt unavailable');if(receipt.data){const sent=await sendTelegramPayload(token,{chat_id:chat.senderId,text:received.delivered?'Спасибо! Передали вашу идею мастеру.\nПродолжить обсуждение можно прямо здесь.':'Идея сохранена. Продолжить обсуждение можно прямо здесь.'},telegramFetch);await db.rpc('finish_telegram_update',{event_id:received.ackUpdateId,outcome:sent.status});}}
    return ack();
   }if(!chat.private)return ack();
  }
  if(!interaction)return ack();
  const [status,claim]=await Promise.all([db.rpc('roomlet_chat_status'),db.rpc('claim_telegram_update',{event_id:interaction.updateId})]);if(claim.error||status.error)return new Response(null,{status:503});if(!claim.data)return ack();
  // Stop the Telegram button spinner while guarded selection is still being processed.
  const callbackAck=interaction.callbackId?telegramCall('answerCallbackQuery',{callback_query_id:interaction.callbackId}).catch(()=>undefined):Promise.resolve();
  const menu=contextMenu(origin,command?.command==='start');
  let text=menu.text,buttons=menu.buttons,shownContext:string|null|undefined;const action=chat?.private&&chat.replyTo?'orders':interaction.action;
  if(action?.startsWith('agree:')){
   const [,operation,notice]=action.split(':');
   const result=await db.rpc('roomlet_telegram_agreement',{p_sender:interaction.senderId,p_notice:notice,p_action:operation==='a'?'accept':'changes',p_update:interaction.updateId,p_message:interaction.messageId});
   if(result.error)throw Error('Agreement unavailable');
   const value=result.data;
   if(value?.state==='accepted')text='Подтверждение сохранено. Мастер получит уведомление.';
   else if(value?.state==='changes'){text=value.title+'\n\nНапишите, что хотите изменить, или прикрепите фотографию. Передадим пожелания мастеру в этом обсуждении.';shownContext=value.id;}
   else if(value?.state==='stale')text='Это предложение уже изменилось. Откройте актуальные условия или напишите мастеру.';
   else text='Не удалось подтвердить предложение здесь. После изменения способов входа может потребоваться подтверждённый вход: откройте профиль Roomlet и подтвердите актуальные условия там.';
   buttons=value?.order_id||value?.project_id?discussionButtons(origin,value.order_id??null,value.project_id):[[{text:'Открыть профиль',web_app:{url:origin+'/mini?next=%2Fprofile'}}]];
   after(async()=>{try{await flushAgreementEdits();}catch{/* The durable edit queue retries later. */}});
  }else{
  if(action==='done'||action==='orders'||action==='menu'||action==='project_menu'||command?.command==='start'&&!action){
   const cleared=await db.rpc('roomlet_select_context',{p_sender:interaction.senderId,p_conversation:null,p_update:interaction.updateId});if(cleared.error)throw Error('Context unavailable');
   shownContext=null;
  }
  if(status.data?.enabled&&(action==='orders'||action?.startsWith('context:')||action?.startsWith('order:')||action?.startsWith('project:'))){
   const choices=await db.rpc('roomlet_chat_choices',{p_sender:interaction.senderId});if(choices.error)throw Error('Choices unavailable');
   const items=choices.data.items as {id:string;kind:string;title:string}[];
   if(!choices.data.linked){text='Привяжите Telegram в профиле Roomlet, чтобы обсудить свой заказ.';buttons=[[{text:'Привязать Telegram',web_app:{url:origin+'/mini?next=%2Fprofile%2Fsettings'}}],[{text:'Назад',callback_data:'menu'}]];}
   else if(action==='orders'){text=chat?.replyTo?'Не удалось определить обсуждение по этому ответу. Выберите заказ и отправьте сообщение ещё раз.':items.length?'Ваши заказы\n\nВыберите изделие, которое хотите обсудить с мастером.':'У вас пока нет заказов и отправленных заявок.';buttons=orderChoices(origin,items);}
   else{
    const [kind,id]=action!.split(':');const resolved=await db.rpc('roomlet_resolve_chat_context',{p_sender:interaction.senderId,p_kind:kind,p_id:id});if(resolved.error)throw Error('Context unavailable');const item=resolved.data;
    if(!item){await db.rpc('roomlet_select_context',{p_sender:interaction.senderId,p_conversation:null,p_update:interaction.updateId});text='Это обсуждение недоступно. Выберите свой заказ.';}
    else{const selected=await db.rpc('roomlet_select_context',{p_sender:interaction.senderId,p_conversation:item.id,p_update:interaction.updateId});if(selected.error)throw Error('Context unavailable');
     text=selected.data?item.title+'\n\nНапишите сообщение или прикрепите фотографию.':'Выбор уже изменился. Откройте нужное обсуждение ещё раз.';buttons=discussionButtons(origin,item.order_id,item.project_id);if(selected.data)shownContext=item.id;
    }
   }
  }else if(status.data?.enabled&&action==='project_menu'){const project=projectMenu(origin);text=project.text;buttons=project.buttons;
  }else if(status.data?.enabled&&action==='project_write'){
   const prepared=await db.rpc('roomlet_prepare_project',{p_sender:interaction.senderId,p_update:interaction.updateId});if(prepared.error)throw Error('Inquiry unavailable');
   text=prepared.data?'Напишите вашу идею или пришлите фотографию. Передадим её мастеру.':'Начать новое обращение сейчас не получилось. Вернитесь в меню и попробуйте ещё раз.';buttons=[[{text:'Назад',callback_data:'project_menu'}]];
  }else if(!status.data?.enabled){text='Переписка временно недоступна. Сообщение не было передано мастеру.';}
  else if(command&&!['start','orders','support','done','custom'].includes(command.command)){const reply=botReply(command.command,origin);text=reply.text;buttons=reply.buttons;}
  if(needsLink){text='Чтобы продолжить, восстановите привязку Telegram в вашем профиле Roomlet.';buttons=[[{text:'Открыть профиль',web_app:{url:origin+'/mini?next=%2Fprofile%2Fsettings'}},{text:'Назад',callback_data:'menu'}]];}
  }
  const sent=await sendTelegramPayload(token,{chat_id:interaction.senderId,text,reply_markup:{inline_keyboard:buttons}},telegramFetch);
  await Promise.all([callbackAck,db.rpc('finish_telegram_update',{event_id:interaction.updateId,outcome:sent.status}),...(sent.status==='sent'&&shownContext!==undefined?[db.rpc('roomlet_note_chat_context',{p_sender:interaction.senderId,p_conversation:shownContext,p_update:interaction.updateId})]:[])]);
  return ack();
 }catch{return new Response(null,{status:503});}
 });
}
