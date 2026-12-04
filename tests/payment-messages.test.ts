import test from 'node:test';
import assert from 'node:assert/strict';
import {paymentMessage,paymentMoney,paymentNoticeActions,type PaymentMessageData,type PaymentNotice} from '../src/lib/payments/messages.ts';
import {sendTelegramPayload} from '../src/lib/telegram/communications.ts';
const base:PaymentMessageData={event:'request',stage:'deposit',order_id:'order',number:'RL-00005',title:'Тест ЮKassa · Токийское кафе',buyer:'Анна',amount_minor:295000,total_minor:590000,remaining_minor:295000,deposit_minor:295000,late:false,is_test:true,message:'Все детали согласовали!',delivery_label:'Яндекс Курьер'};
test('payment messages share concise amounts and escape untrusted names',()=>{
 assert.equal(paymentMoney(590000),'5 900 ₽');assert.equal(paymentMoney(590050),'5 900,50 ₽');
 const m=paymentMessage({...base,message:'<b>Мастер & покупатель</b>'},'buyer');
 assert.equal(m.heading,'Предоплата за заказ');assert.match(m.html,/&lt;b&gt;Мастер &amp; покупатель&lt;\/b&gt;/);assert.match(m.html,/<b>Предоплата за заказ<\/b>/);
 assert.equal(m.text.split('RL-00005').length,2);assert.equal(m.text.split('Тестовая оплата').length,2);assert.doesNotMatch(m.text,/Тест ЮKassa/);assert.match(m.text,/Предоплата \(50%\): 2 950 ₽/);
});
test('Telegram HTML is opt-in and ordinary Stage C messages stay plain',async()=>{
 const bodies:Record<string,unknown>[]=[];
 const fetcher=(async(_url:unknown,init:RequestInit)=>{bodies.push(JSON.parse(String(init.body)));return Response.json({ok:true,result:{message_id:1}});}) as typeof fetch;
 await sendTelegramPayload('test',{chat_id:1,text:'<b>Обычный ответ</b>'},fetcher);
 await sendTelegramPayload('test',{chat_id:1,text:paymentMessage(base,'buyer').html,parse_mode:'HTML'},fetcher);
 assert.equal(bodies[0].parse_mode,undefined);assert.equal(bodies[1].parse_mode,'HTML');
});
test('delivery, refunds, cancellation and late notices contain only relevant facts',()=>{
 const delivery=paymentMessage({...base,stage:'delivery',amount_minor:70000},'buyer');assert.match(delivery.text,/Яндекс Курьер: 700 ₽/);assert.doesNotMatch(delivery.text,/5 900|Остаток|Предоплата/);
 const refund=paymentMessage({...base,event:'confirmed',stage:'refund',amount_minor:10000},'buyer');assert.match(refund.text,/Срок зачисления зависит от вашего банка/);assert.doesNotMatch(refund.text,/Остаток|Оплатить|Предоплата/);
 const late=paymentMessage({...base,event:'confirmed',stage:'full',late:true,amount_minor:590000},'team');assert.equal(late.heading,'Требуется внимание');assert.match(late.text,/после истечения резерва/);assert.equal(late.button,'Проверить заказ');
 const team=paymentMessage({...base,event:'confirmed'},'team');assert.equal(team.heading,'Получена предоплата');assert.match(team.text,/Покупатель: Анна/);assert.equal(team.text.split('RL-00005').length,2);
 const canceled=paymentMessage({...base,event:'canceled'},'buyer');assert.equal(canceled.heading,'Платёж отменён');assert.doesNotMatch(canceled.text,/Спасибо за оплату|Остаток/);
});
test('a reminder presents the same amount and checkout button as the original request',()=>{
 const reminder=paymentMessage({...base,event:'reminder'},'buyer');
 assert.equal(reminder.heading,'Напоминание об оплате');
 assert.equal(reminder.button,paymentMessage(base,'buyer').button);
 assert.match(reminder.text,/Предоплата: 2 950 ₽/);
 assert.doesNotMatch(reminder.text,/Стоимость:|Остаток:|50%/);
 assert.doesNotMatch(reminder.text,/Все детали согласовали/);
});
test('all confirmations name the public order and item once, final product receipt is explicit',()=>{
 for(const audience of ['buyer','team'] as const)for(const stage of ['deposit','full','balance','delivery','refund'] as const){
  const message=paymentMessage({...base,event:'confirmed',stage,remaining_minor:stage==='deposit'?295000:0},audience);
  assert.equal(message.text.split(base.number).length,2);
  assert.equal(message.text.split('Токийское кафе').length,2);
  assert.equal(message.text.split('Тестовая оплата').length,2);
  if(stage==='full'||stage==='balance')assert.equal(message.heading,'Заказ полностью оплачен');
  if(stage==='delivery')assert.doesNotMatch(message.heading,/Заказ полностью/);
  if(audience==='buyer')assert.equal(message.button,'Посмотреть заказ');
 }
});
test('fresh notice data unlocks reminders after delivery and after cooldown',()=>{
 const initial:PaymentNotice={id:'request-notice',request_id:'payment',state:'queued',request:true,reminder:false,cooldown:false,reminder_link:null};
 const sent:PaymentNotice={...initial,state:'sent',reminder_link:'current'};
 const reminder:PaymentNotice={...initial,id:'reminder-notice',state:'sent',request:false,reminder:true,cooldown:true};
 assert.equal(paymentNoticeActions([initial],'payment',true).canRemind,false);
 assert.equal(paymentNoticeActions([sent],'payment',true).canRemind,true);
 assert.equal(paymentNoticeActions([reminder,sent],'payment',true).canRemind,false);
 assert.equal(paymentNoticeActions([{...reminder,cooldown:false},sent],'payment',true).canRemind,true);
 assert.equal(paymentNoticeActions([{...sent,reminder_link:'unknown'}],'payment',true).canRemind,false);
});
