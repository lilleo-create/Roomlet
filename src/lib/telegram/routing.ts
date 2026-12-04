export type BotButton={text:string;url?:string;web_app?:{url:string};callback_data?:string};
export function contextMenu(origin:string,start=false):{text:string;buttons:BotButton[][]}{return {text:start?'Ваш маленький мир.\n\nСоздаём интерьерные миниатюры вручную, с вниманием к каждой детали. Выберите готовую работу или расскажите нам о своей идее.':'Здравствуйте! Чем можем вам помочь?',buttons:[[{text:'Открыть магазин',web_app:{url:origin+'/mini?next=%2Fcatalog'}}],[{text:'Мои заказы',callback_data:'orders'},{text:'Обсудить проект',callback_data:'project_menu'}]]};}
export function discussionButtons(origin:string,order:string|null,project?:string|null):BotButton[][]{return [[{text:order?'Посмотреть заказ':'Посмотреть проект',web_app:{url:origin+'/mini?next='+encodeURIComponent(order?'/profile/orders/'+order:project?'/profile/projects?project='+project:'/profile/projects')}},{text:'Другой заказ',callback_data:'orders'}]];}
export function projectMenu(origin:string):{text:string;buttons:BotButton[][]}{return {text:'Создадим что-то особенное?\nРасскажите, какую миниатюру вы хотели бы создать. Можно прислать фотографии, эскизы или просто описать свою идею',buttons:[[{text:'Написать мастеру',callback_data:'project_write'}],[{text:'Заполнить заявку',web_app:{url:origin+'/mini?next=%2Fcustom'}},{text:'Назад',callback_data:'menu'}]]};}
export function orderChoices(origin:string,items:{id:string;kind:string;title:string}[]):BotButton[][]{return [...items.map(c=>[{text:c.title.slice(0,100),callback_data:c.kind+':'+c.id}]),[{text:'Все заказы ↗',web_app:{url:origin+'/mini?next=%2Fprofile%2Forders'}},{text:'Назад',callback_data:'menu'}]];}
export function parsePrivateInteraction(raw:unknown):{updateId:number;senderId:number;action:string|null;callbackId?:string;messageId?:number}|null{
 if(!raw||typeof raw!=='object')return null;
 const u=raw as {update_id?:number;message?:{chat?:{id?:number;type?:string};from?:{id?:number;is_bot?:boolean};text?:string;sender_chat?:unknown};callback_query?:{id?:string;data?:string;from?:{id?:number;is_bot?:boolean};message?:{message_id?:number;chat?:{id?:number;type?:string};from?:{is_bot?:boolean}}}};
 if(!Number.isSafeInteger(u.update_id)||u.update_id!<0)return null;
 const cb=u.callback_query,m=u.message,from=cb?.from??m?.from,chat=cb?.message?.chat??m?.chat;
 if(from?.is_bot!==false||!Number.isSafeInteger(from.id)||from.id!<=0||chat?.type!=='private'||chat.id!==from.id||m?.sender_chat)return null;
 let action:string|null=null;
 if(cb){if(cb.message?.from?.is_bot!==true||typeof cb.id!=='string'||cb.id.length>200||typeof cb.data!=='string'||!/^(orders|done|menu|project_menu|project_write|(?:context|order|project):[a-f0-9-]{36}|agree:[ac]:[a-f0-9-]{36})$/.test(cb.data))return null;if(cb.data.startsWith('agree:')&&(!Number.isSafeInteger(cb.message.message_id)||cb.message.message_id!<=0))return null;action=cb.data;}
 else if(m?.text){
  if(/^\/orders(?:@roomlet_shop_bot)?\s*$/i.test(m.text))action='orders';
  else if(/^\/custom(?:@roomlet_shop_bot)?\s*$/i.test(m.text)||/^\/start(?:@roomlet_shop_bot)?\s+custom\s*$/i.test(m.text))action='project_menu';
  else if(/^\/done(?:@roomlet_shop_bot)?\s*$/i.test(m.text))action='done';
  else{const match=/^\/start(?:@roomlet_shop_bot)?\s+(order|project)_([a-f0-9-]{36})\s*$/i.exec(m.text);if(match)action=match[1].toLowerCase()+':'+match[2].toLowerCase();}
 }
 return {updateId:u.update_id!,senderId:from.id!,action,...(cb?{callbackId:cb.id!,messageId:cb.message?.message_id}:{})};
}
