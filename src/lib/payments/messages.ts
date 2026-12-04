export type PaymentMessageData={event:'request'|'reminder'|'confirmed'|'canceled';stage:'deposit'|'full'|'balance'|'delivery'|'refund';order_id:string;number:string;title:string;buyer:string;amount_minor:number;total_minor:number;remaining_minor:number;deposit_minor:number;late:boolean;is_test:boolean;message?:string;delivery_label?:string};
export type PaymentNotice={id:string;request_id:string;state:string;request:boolean;reminder:boolean;cooldown:boolean;reminder_link:'unknown'|'current'|'changed'|null};
export function selectedPaymentPurpose<T extends {purpose:string}>(options:readonly T[],purpose:string){
 return options.find(option=>option.purpose===purpose);
}
export function paymentNoticeActions(notices:PaymentNotice[],requestId:string|null|undefined,hasLink:boolean){
 const request=notices.find(notice=>notice.request&&notice.request_id===requestId);
 const reminder=notices.find(notice=>notice.reminder&&notice.request_id===requestId);
 const waitingForReminder=!!reminder&&['queued','sending','uncertain'].includes(reminder.state);
 const cooling=!!reminder?.cooldown;
 const canRemind=hasLink&&request?.state==='sent'&&request.reminder_link==='current'&&!waitingForReminder&&!cooling;
 return {request,reminder,waitingForReminder,cooling,canRemind};
}
export const paymentMoney=(minor:number)=>new Intl.NumberFormat('ru-RU',{minimumFractionDigits:minor%100?2:0,maximumFractionDigits:2}).format(minor/100).replace(/\u00a0|\u202f/g,' ')+' ₽';
export const paymentTitle=(title:string)=>title.replace(/^Тест ЮKassa\s*[·—-]\s*/i,'').trim();
const escape=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
export function paymentMessage(d:PaymentMessageData,audience:'buyer'|'team'){
 const amount=paymentMoney(d.amount_minor),remaining=paymentMoney(d.remaining_minor),title=paymentTitle(d.title),context=d.number+' · '+title,team=audience==='team';
 const payable=d.event==='request'||d.event==='reminder';
 const headings={deposit:['Предоплата за заказ','Предоплата получена','Получена предоплата'],full:['Полная оплата заказа','Оплата получена','Получена полная оплата'],balance:['Доплата за заказ','Доплата получена','Получена доплата'],delivery:['Оплата доставки','Доставка оплачена','Получена оплата доставки'],refund:['Возврат','Возврат подтверждён','Возврат подтверждён']};
 const fullyPaid=d.event==='confirmed'&&['full','balance'].includes(d.stage)&&d.remaining_minor===0&&!d.late;
 const heading=d.event==='reminder'?'Напоминание об оплате':d.event==='canceled'?(d.stage==='refund'?'Возврат не выполнен':'Платёж отменён'):d.late&&d.event==='confirmed'&&d.stage!=='refund'?'Требуется внимание':fullyPaid?'Заказ полностью оплачен':headings[d.stage][payable?0:team?2:1];
 const lines:string[]=[context];
 if(team&&d.buyer)lines.push('Покупатель: '+d.buyer);
 if(d.event==='canceled')lines.push(d.stage==='refund'?'Провайдер отменил возврат. Полученная сумма не изменилась.':'Оплата не получена. Деньги по этому платежу не учтены.');
 else if(d.stage==='refund')lines.push('Сумма возврата: '+amount+'.',...(team?[]:['','Срок зачисления зависит от вашего банка.']));
 else if(d.event==='reminder')lines.push((d.stage==='delivery'?'За доставку':d.stage==='deposit'?'Предоплата':d.stage==='balance'?'Доплата':'К оплате')+': '+amount);
 else if(payable){
  if(d.stage==='delivery')lines.push((d.delivery_label||'Доставка')+': '+amount);
  else{if(d.stage==='deposit')lines.push('Стоимость: '+paymentMoney(d.total_minor));
   const percent=d.total_minor&&d.deposit_minor*100/d.total_minor;
   lines.push((d.stage==='deposit'?'Предоплата'+(Number.isInteger(percent)?' ('+percent+'%)':''):d.stage==='full'?'К оплате':'Доплата')+': '+amount);
   if(d.stage==='deposit')lines.push('Остаток: '+remaining);
  }
 }else if(team){lines.push('Получено: '+amount);if(d.stage!=='delivery'&&!d.late&&d.remaining_minor>0)lines.push('Остаток: '+remaining);}
 else{lines.push('',d.stage==='delivery'?'Получили '+amount+' за доставку.':'Спасибо за оплату! Получили '+amount+'.');if(d.stage!=='delivery'&&!d.late&&d.remaining_minor>0)lines.push('','Остаток к оплате: '+remaining+'.');}
 if(d.late&&d.event==='confirmed'&&d.stage!=='refund')lines.push('',team?'Оплата поступила после истечения резерва. Проверьте наличие изделия и согласованный срок.':'Оплата поступила после истечения резерва. Мастер проверит наличие изделия и согласованный срок.');
 const note=d.event==='request'&&!team?d.message?.trim():'';
 const footer=d.is_test?'Тестовая оплата · реальные деньги не списываются.':'';
 const body=lines.join('\n'),button=payable?'Оплатить '+amount:team?(d.late?'Проверить заказ':'Открыть заказ'):d.event==='confirmed'?'Посмотреть заказ':null;
 return {heading,body,note:note||'',footer,button,text:[note,heading,body,footer].filter(Boolean).join('\n\n'),html:[note?escape(note):'',`<b>${escape(heading)}</b>`,escape(body),footer?escape(footer):''].filter(Boolean).join('\n\n')};
}
