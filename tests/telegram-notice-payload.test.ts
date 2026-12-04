import assert from 'node:assert/strict';
import test from 'node:test';
import {noticePayload} from '../src/lib/telegram/notice-payload.ts';
import type {PaymentMessageData} from '../src/lib/payments/messages.ts';

const origin='https://workshop.example';
const order='99b5cf28-1a3b-4fc7-a0b0-1831b348b3e4';
const payment:PaymentMessageData={event:'request',stage:'balance',order_id:order,number:'RL-00009',title:'Токийское кафе',buyer:'Анна',amount_minor:320000,total_minor:640000,remaining_minor:320000,deposit_minor:320000,late:false,is_test:true};
type Button={text:string;url?:string;web_app?:{url:string};callback_data?:string};
const buttons=(payload:ReturnType<typeof noticePayload>)=>(payload.reply_markup as {inline_keyboard:Button[][]}).inline_keyboard.flat();

test('payment notice rendering keeps checkout external and routes receipts into Mini App',()=>{
 const url='https://yoomoney.ru/checkout/payments/v2/contract?orderId=test';
 const request=noticePayload({chat_id:42,text:'',payment_payload:payment,payment_url:url},origin);
 assert.deepEqual(buttons(request),[{text:'Оплатить 3 200 ₽',url}]);
 const receipt=noticePayload({chat_id:42,text:'',payment_payload:{...payment,event:'confirmed',remaining_minor:0}},origin);
 assert.match(receipt.text,/Заказ полностью оплачен/);
 assert.match(receipt.text,/RL-00009 · Токийское кафе/);
 assert.equal(buttons(receipt)[0].text,'Посмотреть заказ');
 assert.equal(buttons(receipt)[0].web_app?.url,origin+'/mini?next='+encodeURIComponent('/profile/orders/'+order));
 assert.doesNotMatch(JSON.stringify(receipt.reply_markup),/yoomoney|checkout/);
 assert.equal(receipt.text.split('Тестовая оплата').length,2);
});

test('workshop payment notices use a supported Mini App deep link without a checkout button',()=>{
 const result=noticePayload({chat_id:-1001,thread_id:12,text:'',payment_payload:{...payment,event:'confirmed',remaining_minor:0},payment_audience:'team',bot_username:'roomlet_shop_bot'},origin);
 const button=buttons(result)[0];
 assert.equal(button.web_app,undefined);
 assert.match(button.url??'',/^https:\/\/t\.me\/roomlet_shop_bot\?startapp=/);
 assert.doesNotMatch(button.text,/Оплатить/);
});

test('ordinary workflow notices keep their text and gain the matching Mini App destination',()=>{
 const result=noticePayload({chat_id:-1001,thread_id:12,text:'Покупатель подтвердил условия.',order_id:order,bot_username:'roomlet_shop_bot'},origin);
 assert.equal(result.text,'Покупатель подтвердил условия.');
 assert.match(buttons(result)[0].url??'',/^https:\/\/t\.me\/roomlet_shop_bot\?startapp=/);
});
