import test from 'node:test';
import assert from 'node:assert/strict';
import {yooConfig,amountValue,verifiedPayment,verifiedRefund,YooClient} from '../src/lib/payments/yookassa.ts';

const config={shopId:'1548799',secret:'test_fixture',origin:'https://example.com'};
const expected={id:'11111111-1111-4111-8111-111111111111',order_id:'22222222-2222-4222-8222-222222222222',amount_minor:295000,currency:'RUB',provider_id:null};
const payment={id:'provider-payment',status:'succeeded',paid:true,test:true,amount:{value:'2950.00',currency:'RUB'},recipient:{account_id:'1548799'},metadata:{request_id:expected.id,order_id:expected.order_id}};
test('ЮKassa: only explicitly configured test shop, integer amounts',()=>{
 assert.throws(()=>yooConfig({YOOKASSA_TEST_MODE:'false'}));
 assert.throws(()=>yooConfig({YOOKASSA_TEST_MODE:'true',YOOKASSA_SECRET_KEY:'live_secret',YOOKASSA_SHOP_ID:'1548799',ROOMLET_SITE_URL:'https://example.com'}));
 assert.equal(amountValue(295001),'2950.01');
 for(const value of [0,-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER])assert.throws(()=>amountValue(value));
});
test('ЮKassa: verify all payment bindings, no trust in return URL or webhook',()=>{
 assert.equal(verifiedPayment(payment,expected,config).status,'succeeded');
 for(const altered of [{test:false},{paid:false},{amount:{value:'1.00',currency:'RUB'}},{amount:{value:'2950.00',currency:'USD'}},{recipient:{account_id:'other'}},{metadata:{request_id:expected.id,order_id:'other'}},{status:'waiting_for_capture'}])assert.throws(()=>verifiedPayment({...payment,...altered},expected,config));
 assert.throws(()=>verifiedPayment(payment,{...expected,provider_id:'different'},config));
});
test('ЮKassa: refunds bind to verified original test payment',()=>{
 const refund={id:'refund-id',payment_id:payment.id,status:'succeeded',amount:{value:'2950.00',currency:'RUB'},metadata:payment.metadata};
 assert.equal(verifiedRefund(refund,expected,payment.id).status,'succeeded');
 assert.throws(()=>verifiedRefund({...refund,payment_id:'other'},expected,payment.id));
 assert.throws(()=>verifiedRefund({...refund,metadata:{...refund.metadata,request_id:'other'}},expected,payment.id));
});
test('ЮKassa: identical request uses same key, network errors never leak secrets',async()=>{
 const calls:RequestInit[]=[];
 const client=new YooClient(config,async(_url,init)=>{calls.push(init!);return Response.json(payment);});
 const body={amount:{value:'2950.00',currency:'RUB'}};
 await client.create('payments',expected.id,body);await client.create('payments',expected.id,body);
 assert.equal(new Headers(calls[0].headers).get('Idempotence-Key'),expected.id);
 assert.equal(calls[0].body,calls[1].body);
 const failed=new YooClient(config,async()=>{throw Error('test_fixture secret details');});
 await assert.rejects(failed.create('payments',expected.id,body),e=>e instanceof Error&&!e.message.includes('test_fixture'));
});
