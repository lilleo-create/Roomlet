export type BotButton={text:string;url?:string;web_app?:{url:string};callback_data?:string};
export function contextMenu(origin:string):{text:string;buttons:BotButton[][]}{return {text:'Сообщение мастеру не отправлено. Выберите конкретный заказ или отправьте заявку на индивидуальный проект.',buttons:[[{text:'Открыть магазин',web_app:{url:origin+'/mini?next=%2Fcatalog'}}],[{text:'Мои заказы',callback_data:'orders'}],[{text:'Обсудить индивидуальный проект',web_app:{url:origin+'/mini?next=%2Fcustom'}}]]};}
export function parsePrivateInteraction(raw:unknown):{updateId:number;senderId:number;action:string|null;callbackId?:string}|null{
 if(!raw||typeof raw!=='object')return null;
 const u=raw as {update_id?:number;message?:{chat?:{id?:number;type?:string};from?:{id?:number;is_bot?:boolean};text?:string;sender_chat?:unknown};callback_query?:{id?:string;data?:string;from?:{id?:number;is_bot?:boolean};message?:{chat?:{id?:number;type?:string};from?:{is_bot?:boolean}}}};
 if(!Number.isSafeInteger(u.update_id)||u.update_id!<0)return null;
 const cb=u.callback_query,m=u.message,from=cb?.from??m?.from,chat=cb?.message?.chat??m?.chat;
 if(from?.is_bot!==false||!Number.isSafeInteger(from.id)||from.id!<=0||chat?.type!=='private'||chat.id!==from.id||m?.sender_chat)return null;
 let action:string|null=null;
 if(cb){if(cb.message?.from?.is_bot!==true||typeof cb.id!=='string'||cb.id.length>200||typeof cb.data!=='string'||!/^(orders|done|context:[a-f0-9-]{36})$/.test(cb.data))return null;action=cb.data;}
 else if(m?.text){
  if(/^\/orders(?:@roomlet_shop_bot)?\s*$/i.test(m.text))action='orders';
  else if(/^\/done(?:@roomlet_shop_bot)?\s*$/i.test(m.text))action='done';
  else{const match=/^\/start(?:@roomlet_shop_bot)?\s+(order|project)_([a-f0-9-]{36})\s*$/i.exec(m.text);if(match)action=match[1].toLowerCase()+':'+match[2].toLowerCase();}
 }
 return {updateId:u.update_id!,senderId:from.id!,action,...(cb?{callbackId:cb.id!}:{})};
}
