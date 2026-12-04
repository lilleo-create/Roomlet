import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {editTelegramPaymentKeyboard,sendTelegramPayload} from '../src/lib/telegram/communications.ts';
import {commerceDb} from './helpers/commerce-db.ts';

test('payment keyboard editing handles unchanged, deleted, rate limit and unknown result without resends',async()=>{
 const calls:string[]=[];const bodies:unknown[]=[];
 const outcomes=[Response.json({ok:true,result:true}),Response.json({ok:false,error_code:400,description:'Bad Request: message is not modified'},{status:400}),Response.json({ok:false,error_code:400,description:'message to edit not found'},{status:400}),Response.json({ok:false,error_code:429,parameters:{retry_after:120}},{status:429}),new Error('timeout')];
 const fetcher=(async(url:unknown,init:RequestInit)=>{calls.push(String(url));bodies.push(JSON.parse(String(init.body)));const response=outcomes.shift()!;if(response instanceof Error)throw response;return response;}) as typeof fetch;
 const markup={inline_keyboard:[[{text:'Посмотреть заказ',url:'https://example.test/profile/orders/order'}]]};
 for(const expected of [{status:'done'},{status:'done'},{status:'unavailable'},{status:'retry',retryAfter:120},{status:'retry'}])assert.deepEqual(await editTelegramPaymentKeyboard('test',42,17,markup,fetcher),expected);
 assert.ok(calls.every(url=>url.endsWith('/editMessageReplyMarkup')));
 assert.ok(bodies.every(body=>JSON.stringify(body)===JSON.stringify({chat_id:42,message_id:17,reply_markup:markup})));
 assert.deepEqual(await editTelegramPaymentKeyboard('test',-100,17,markup,fetcher),{status:'unavailable'});
 assert.equal(calls.length,5);
});

test('send receipt carries only the actual provider destination and never guesses a missing chat',async()=>{
 const fetcher=(async()=>Response.json({ok:true,result:{message_id:4,chat:{id:123}}})) as typeof fetch;
 assert.deepEqual(await sendTelegramPayload('test',{chat_id:42,text:'Test'},fetcher),{status:'sent',messageId:4,chatId:123});
 const noChat=(async()=>Response.json({ok:true,result:{message_id:4}})) as typeof fetch;
 assert.deepEqual(await sendTelegramPayload('test',{chat_id:42,text:'Test'},noChat),{status:'sent',messageId:4});
});

test('durable payment edits keep receipt destination, isolate purposes and block duplicate charges',async t=>{
 const db=await commerceDb();t.after(()=>db.close());const owner=randomUUID();
 await db.query('insert into auth.users(id,email_confirmed_at) values($1,now())',[owner]);
 await db.query("update profiles set role='owner' where id=$1",[owner]);
 await db.query("insert into auth.identities(user_id,provider,provider_id) values ($1,'custom:roomlet-telegram','tg:42')",[owner]);
 await db.query("select roomlet_configure_chat($1,-1001,'Workshop','roomlet_shop_bot',true)",[owner]);
 const user=async()=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);await db.exec('set role authenticated');};
 const service=async()=>db.exec('reset role;set role service_role');
 await user();
 const order=(await db.query<{id:string}>("select roomlet_payment_fixture('ready',$1) id",[randomUUID()])).rows[0].id;
 const productKey=randomUUID(),deliveryKey=randomUUID();
 const reserve=async(purpose:string,key:string)=>(await db.query<{r:{id:string;state:string}}>("select roomlet_payment_reserve($1,'receipt',$2,null,null,$3) r",[order,purpose,key])).rows[0].r;
 const product=await reserve('product',productKey);
 await db.query('select roomlet_payment_delivery($1,70000)',[order]);
 await assert.rejects(reserve('delivery',deliveryKey),/Delivery acceptance required/);
 const version=(await db.query<{version:number}>('select delivery_proposal_version version from orders where id=$1',[order])).rows[0].version;
 await db.query('select roomlet_delivery_accept($1,$2,$3)',[order,version,randomUUID()]);
 const delivery=await reserve('delivery',deliveryKey);
 await service();
 for(const payment of [product,delivery])await db.query("select roomlet_payment_apply($1,$2,'pending','https://yoomoney.ru/checkout/test')",[payment.id,'provider-'+payment.id]);
 const notice=async()=>{
  for(let i=0;i<10;i++){
   const next=(await db.query<{n:{id:string;payment_payload?:{stage:string}}|null}>('select roomlet_claim_notice() n')).rows[0].n;
   assert.ok(next,'payment notice must remain available after agreement notices');
   if(next.payment_payload)return {...next,payment_payload:next.payment_payload};
   await db.query("select roomlet_finish_notice($1,'sent')",[next.id]);
  }
  throw Error('Payment notice not found');
 };
 const first=await notice();assert.equal(first.payment_payload.stage,'full');
 await db.query('select roomlet_save_payment_notice_receipt($1,42,100)',[first.id]);
 await db.query('select roomlet_save_payment_notice_receipt($1,42,100)',[first.id]);
 await assert.rejects(db.query('select roomlet_save_payment_notice_receipt($1,43,100)',[first.id]),/Immutable/);
 await db.query("select roomlet_finish_notice($1,'sent')",[first.id]);
 const second=await notice();assert.equal(second.payment_payload.stage,'delivery');
 await db.query('select roomlet_save_payment_notice_receipt($1,42,101)',[second.id]);
 await db.query("select roomlet_finish_notice($1,'sent')",[second.id]);
 const claim=async()=>(await db.query<{e:{id:string;chat_id:number;message_id:number;lease:string}|null}>('select roomlet_claim_payment_notice_edit() e')).rows[0].e;
 assert.equal(await claim(),null);
 // Identity changes cannot retarget an edit of an already delivered message.
 await db.exec('reset role');await db.query("update auth.identities set provider_id='tg:99' where user_id=$1",[owner]);await service();
 await db.query("select roomlet_payment_apply($1,$2,'succeeded',null)",[product.id,'provider-'+product.id]);
 const edit=await claim();assert.ok(edit);assert.equal(edit.id,first.id);assert.equal(Number(edit.chat_id),42);assert.equal(Number(edit.message_id),100);
 assert.equal(await claim(),null,'delivery request stays payable and active lease cannot be claimed twice');
 await db.query("select roomlet_finish_payment_notice_edit($1,$2,'done',60)",[edit.id,randomUUID()]);
 await db.query("select roomlet_finish_payment_notice_edit($1,$2,'retry',120)",[edit.id,edit.lease]);
 assert.equal(await claim(),null);
 await db.exec('reset role');await db.query("update roomlet_private.payment_notice_receipts set next_attempt_at=now()-interval '1 minute' where notice_id=$1",[edit.id]);await service();
 const retried=await claim();assert.ok(retried);assert.notEqual(retried.lease,edit.lease);
 await db.query("select roomlet_finish_payment_notice_edit($1,$2,'done',60)",[retried.id,retried.lease]);assert.equal(await claim(),null);
 await user();
 assert.equal((await reserve('product',productKey)).id,product.id,'stale idempotency key returns paid operation, never reserves another charge');
 await assert.rejects(reserve('product',randomUUID()),/Nothing to pay/);
 assert.equal((await db.query<{url:null}>('select roomlet_payment_existing_link($1,$2) url',[order,product.id])).rows[0].url,null);
 await assert.rejects(db.query('select roomlet_payment_dispatch($1)',[product.id]),/Payment link unavailable/);
 for(const query of ['select roomlet_claim_payment_notice_edit()','select * from roomlet_private.payment_notice_receipts'])await assert.rejects(db.query(query),{code:'42501'});
 await service();
 assert.equal((await db.query<{r:{state:string}}>('select roomlet_payment_remind($1,$2,$3,$4,$5) r',[owner,order,product.id,randomUUID(),'provider-'+product.id])).rows[0].r.state,'unavailable');
 await db.query("select roomlet_payment_apply($1,$2,'succeeded',null)",[delivery.id,'provider-'+delivery.id]);
 const deliveryEdit=await claim();assert.equal(deliveryEdit?.id,second.id);
 await db.query("select roomlet_finish_payment_notice_edit($1,$2,'unavailable',60)",[deliveryEdit!.id,deliveryEdit!.lease]);
 await user();assert.equal((await reserve('delivery',deliveryKey)).id,delivery.id);await assert.rejects(reserve('delivery',randomUUID()),/Nothing to pay/);
 await service();assert.equal(await claim(),null);
 // A historic notice without a receipt is untouched; a late receipt is picked up.
 await db.exec('reset role');
 const lateNotice=randomUUID();
 await db.query("insert into roomlet_private.chat_notices(id,event_key,order_id,body,recipient_id,payment_request_id,payment_payload,state) values($1,$2,$3,'Reminder',$4,$5,'{\"event\":\"reminder\"}','sent')",[lateNotice,'late-receipt:'+lateNotice,order,owner,product.id]);
 await service();assert.equal(await claim(),null);
 await db.query('select roomlet_save_payment_notice_receipt($1,42,102)',[lateNotice]);
 let latest=await claim();assert.equal(latest?.id,lateNotice);
 for(let attempt=1;attempt<=6;attempt++){
  assert.ok(latest);
  await db.query("select roomlet_finish_payment_notice_edit($1,$2,'retry',60)",[latest.id,latest.lease]);
  await db.exec('reset role');await db.query("update roomlet_private.payment_notice_receipts set next_attempt_at=now()-interval '1 minute' where notice_id=$1",[lateNotice]);await service();
  latest=await claim();
 }
 assert.equal(latest,null,'six retry attempts exhaust the safe edit queue');
 await db.exec('reset role');
 const row=(await db.query<{state:string;attempts:number}>('select state,attempts from roomlet_private.payment_notice_receipts where notice_id=$1',[lateNotice])).rows[0];
 assert.deepEqual(row,{state:'unavailable',attempts:6});
 await db.exec('set role anon');
 await assert.rejects(db.query('select roomlet_save_payment_notice_receipt($1,42,102)',[lateNotice]),{code:'42501'});
});
