import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {commerceDb} from './helpers/commerce-db.ts';

test('Каталожное изготовление требует принятой версии, рассчитанной предоплаты, плана и полной оплаты до передачи',async t=>{
 const db=await commerceDb();t.after(()=>db.close());
 const owner=randomUUID(),buyer=randomUUID(),other=randomUUID(),product=randomUUID();
 await db.query('insert into auth.users(id) values($1),($2),($3)',[owner,buyer,other]);
 await db.query("update profiles set role='owner' where id=$1",[owner]);
 await db.exec(`insert into categories(slug,name) values('atelier','Мастерская');update workshop_settings set commerce_released=true,business_settings=jsonb_set(business_settings,'{orders}','{"enabled":true,"made":true,"ready":true}');`);
 await db.query("insert into products(id,slug,title,status,category_id) select $1,'atelier','Миниатюра','published',id from categories where slug='atelier'",[product]);
 await db.query("insert into product_offers values($1,10000,'RUB',true,false,now(),now())",[product]);
 async function user(id:string){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');}
 const checkout=(sandbox=false)=>db.query<{id:string}>('select roomlet_checkout($1,$2) id',[randomUUID(),{test_order:sandbox,payment_sandbox:sandbox,wishes:'Свет в окне',contact:{name:'Покупатель',phone:'12345',email:''},delivery:{method:'pickup',address:'',comment:''},lines:[{slug:'atelier',mode:'made',quantity:1,expected_price:10000}]}]);
 const proposal=(id:string,action:string,v:number,data:object={},key=randomUUID())=>db.query('select roomlet_order_proposal($1,$2,$3,$4,$5)',[id,action,v,data,key]);
 const act=(id:string,action:string,data:object={})=>db.query('select roomlet_order_action($1,$2,$3,$4)',[id,action,data,randomUUID()]);
 const dates=(await db.query<{initial:string;revised:string}>("select to_char(current_date+15,'YYYY-MM-DD') initial,to_char(current_date+17,'YYYY-MM-DD') revised")).rows[0];
 const offer={ready_date:dates.initial,price_minor:14501,deposit_percent:25,note:'Добавим свет',sketches:[]};
 const receipt=(id:string,amount:number)=>act(id,'payment',{purpose:'product',kind:'receipt',amount_minor:amount});
 for(const [percent,deposit] of [[25,3626],[0,0],[100,14501]]){
  await user(buyer);const id=(await checkout()).rows[0].id;
  await user(owner);await assert.rejects(act(id,'confirm',{ready_date:offer.ready_date,handover_date:offer.ready_date}),/Buyer acceptance/);
  const key=randomUUID();await proposal(id,'offer',0,offer,key);await proposal(id,'offer',0,offer,key);
  await user(other);await assert.rejects(proposal(id,'accept',1),{code:'42501'});assert.equal((await db.query('select id from custom_proposals where order_id=$1',[id])).rows.length,0);
  await user(buyer);await proposal(id,'changes',1,{note:'Уточните срок'});await assert.rejects(proposal(id,'accept',1),/Proposal changed/);
  await user(owner);await proposal(id,'offer',1,{...offer,ready_date:dates.revised,deposit_percent:percent});
  await user(buyer);await assert.rejects(proposal(id,'accept',1),/Proposal changed/);await proposal(id,'accept',2);
  const o=(await db.query<{total_minor:number;deposit_minor:number;payment_due_at:Date|null;ready_date:string}>('select * from orders where id=$1',[id])).rows[0];
  assert.equal(Number(o.total_minor),14501);assert.equal(Number(o.deposit_minor),deposit);assert.equal(new Date(o.ready_date).toISOString().slice(0,10),dates.revised);
  const item=(await db.query<{id:string;unit_price_minor:number}>('select * from order_items where order_id=$1',[id])).rows[0];assert.equal(Number(item.unit_price_minor),10000);
  await user(owner);await assert.rejects(act(id,'ready'),/Start manufacture/);await assert.rejects(act(id,'start'),/Prepayment|Production plan/);
  if(deposit){
   const earlyPlan=(await db.query<{p:object[]}>("select roomlet_production_proposal($1,current_date+1,60,null) p",[owner])).rows[0].p;
   await assert.rejects(db.query("select roomlet_plan_production($1,$2,60,$3,$4)",[item.id,owner,JSON.stringify(earlyPlan),randomUUID()]),/Prepayment/);
  }
  if(deposit)await receipt(id,deposit);else assert.equal(o.payment_due_at,null);
  const plan=(await db.query<{p:object[]}>("select roomlet_production_proposal($1,current_date+1,60,null) p",[owner])).rows[0].p;
  await db.query("select roomlet_plan_production($1,$2,60,$3,$4)",[item.id,owner,JSON.stringify(plan),randomUUID()]);
  assert.equal((await db.query<{state:string}>('select state from production_allocations a join production_jobs j on j.id=a.job_id where j.order_item_id=$1',[item.id])).rows[0].state,'confirmed');
  await act(id,'start');await act(id,'ready');
  if(deposit<14501){await assert.rejects(act(id,'complete'),/Full payment/);await receipt(id,14501-deposit);}
  await act(id,'complete');assert.equal((await db.query<{status:string}>('select status from orders where id=$1',[id])).rows[0].status,'delivered');
 }
 await db.exec("reset role; update products set is_demo=true;update workshop_settings set commerce_released=false");
 await user(other);await assert.rejects(checkout(true),{code:'42501'});
 await user(owner);const sandbox=(await checkout(true)).rows[0].id;
 await proposal(sandbox,'offer',0,offer);await proposal(sandbox,'accept',1);
 const quote=async()=> (await db.query<{q:{options:{amount_minor:number}[]}}>('select roomlet_payment_quote($1) q',[sandbox])).rows[0].q;
 assert.equal((await quote()).options[0].amount_minor,3626);
 const payment=(await db.query<{r:{id:string}}>("select roomlet_payment_reserve($1,'receipt','product',null,null,$2) r",[sandbox,randomUUID()])).rows[0].r;
 await assert.rejects(proposal(sandbox,'offer',1,{...offer,price_minor:16000}),/Payment in progress/);
 await db.exec('reset role');await db.query("select roomlet_payment_apply($1,'fixture-provider','succeeded',null)",[payment.id]);await user(owner);
 await assert.rejects(proposal(sandbox,'offer',1,{...offer,price_minor:14600}),/Minimum test payment/);
 await proposal(sandbox,'offer',1,{...offer,price_minor:16000});assert.equal((await quote()).options.length,0);
 await proposal(sandbox,'accept',2);assert.equal((await quote()).options[0].amount_minor,374);
 assert.equal((await db.query('select id from order_payments where order_id=$1',[sandbox])).rows.length,1);
 const delta=(await db.query<{r:{id:string}}>("select roomlet_payment_reserve($1,'receipt','product',null,null,$2) r",[sandbox,randomUUID()])).rows[0].r;
 await db.exec('reset role');await db.query('select roomlet_payment_failure($1,false)',[delta.id]);await user(owner);
 await proposal(sandbox,'offer',2,{...offer,price_minor:20000});
 // An unexpected provider success for an older quote is real money, but it cannot approve the new price.
 await db.exec('reset role');await db.query("select roomlet_payment_apply($1,'fixture-late','succeeded',null)",[delta.id]);await user(owner);
 const late=(await db.query<{needs_review:boolean;paid_minor:number}>('select needs_review,paid_minor from orders where id=$1',[sandbox])).rows[0];
 assert.equal(late.needs_review,true);assert.equal(Number(late.paid_minor),4000);
 await assert.rejects(proposal(sandbox,'accept',3),/Proposal changed/);
 await proposal(sandbox,'offer',3,{...offer,deposit_percent:50,price_minor:20000});await proposal(sandbox,'accept',4);
 const refund=(await db.query<{r:{id:string}}>("select roomlet_payment_reserve($1,'refund','product',$2,200,$3) r",[sandbox,payment.id,randomUUID()])).rows[0].r;
 await db.exec('reset role');await db.query("select roomlet_payment_apply($1,'fixture-refund','succeeded',null)",[refund.id]);await user(owner);
 assert.equal((await quote()).options.length,0);
 await proposal(sandbox,'offer',4,{...offer,deposit_percent:50,price_minor:20000});await proposal(sandbox,'accept',5);
 assert.equal((await quote()).options[0].amount_minor,6200);
 const facts=(await db.query<{facts:Record<string,{has_plan:boolean;has_refund:boolean}>}>('select roomlet_order_steps($1) facts',[[sandbox]])).rows[0].facts;
 assert.deepEqual([facts[sandbox].has_plan,facts[sandbox].has_refund],[false,false]);await user(other);
 assert.deepEqual((await db.query<{facts:object}>('select roomlet_order_steps($1) facts',[[sandbox]])).rows[0].facts,{});

 const sandboxStep=(id:string,action:string,version:number,key=randomUUID())=>db.query('select roomlet_sandbox_manufacture($1,$2,$3,$4)',[id,action,version,key]);
 const productQuote=async(id:string)=>(await db.query<{q:{options:{stage:string;amount_minor:number}[]}}>('select roomlet_payment_quote($1) q',[id])).rows[0].q.options;
 const reserve=async(id:string,key=randomUUID())=>(await db.query<{r:{id:string}}>("select roomlet_payment_reserve($1,'receipt','product',null,null,$2) r",[id,key])).rows[0].r.id;
 async function apply(id:string){await db.exec('reset role');await db.query("select roomlet_payment_apply($1,$2,'succeeded',null)",[id,randomUUID()]);await user(owner);}
 async function expire(id:string){await db.exec('reset role');await db.query("update orders set payment_due_at=now()-interval '1 minute' where id=$1",[id]);await user(owner);}
 await user(owner);
 await t.test('Тестовый владелец проходит план, старт, готовность и расчёт без производственных записей',async()=>{
  for(const [percent,first,last] of [[0,0,14501],[50,7251,7250]]){
   let id:string;
   if(percent===0){
    id=(await checkout(true)).rows[0].id;await proposal(id,'offer',0,{...offer,deposit_percent:0});await proposal(id,'accept',1);
   }else{
    const project=(await db.query<{id:string}>('select roomlet_payment_project_fixture($1) id',[randomUUID()])).rows[0].id;
    const projectAction=(action:string,version:number,data:object)=>db.query<{id:string}>('select roomlet_custom_action($1,$2,$3,$4,$5) id',[project,action,version,data,randomUUID()]);
    await projectAction('offer',0,{...offer,planned_minutes:60,deposit_percent:50});await projectAction('accept',1,{});
    id=(await projectAction('convert',1,{delivery:{method:'pickup',address:'',comment:''}})).rows[0].id;
   }
   await user(other);await assert.rejects(sandboxStep(id,'plan',1),{code:'42501'});await user(owner);
   if(first){await assert.rejects(sandboxStep(id,'plan',1),/Prepayment/);await apply(await reserve(id));await expire(id);}
   assert.equal((await productQuote(id)).length,0);
   await assert.rejects(sandboxStep(id,'start',1),/Test plan required/);
   await assert.rejects(sandboxStep(id,'plan',0),/Buyer acceptance/);
   const request=randomUUID();await sandboxStep(id,'plan',1,request);await sandboxStep(id,'plan',1,request);
   await assert.rejects(sandboxStep(id,'ready',1),/Invalid test transition/);
   await sandboxStep(id,'start',1);await sandboxStep(id,'ready',1);
   const choice=(await productQuote(id))[0];assert.equal(choice.amount_minor,last);assert.equal(choice.stage,first?'balance':'full');
   await assert.rejects(sandboxStep(id,'complete',1),/Full payment/);await apply(await reserve(id));await sandboxStep(id,'complete',1);
   assert.equal((await db.query<{status:string}>('select status from orders where id=$1',[id])).rows[0].status,'delivered');
   await db.exec('reset role');
   const used=await db.query("select j.id from production_jobs j join order_items i on i.id=j.order_item_id where i.order_id=$1 union all select id from order_reservations where order_id=$1 union all select id from workshop_appointments where order_id=$1",[id]);
   assert.equal(used.rows.length,0);await user(owner);
  }
  const historical=(await db.query<{id:string}>("select roomlet_payment_fixture('made_to_order',$1) id",[randomUUID()])).rows[0].id;
  await assert.rejects(sandboxStep(historical,'plan',0),/Invalid test transition/);
 });
 await t.test('Просроченная разница после повышения предоплаты требует проверки даже при наличии денег',async()=>{
  await user(owner);const id=(await checkout(true)).rows[0].id;
  await proposal(id,'offer',0,{...offer,price_minor:20000,deposit_percent:25});await proposal(id,'accept',1);await apply(await reserve(id));
  await proposal(id,'offer',1,{...offer,price_minor:20000,deposit_percent:50});await proposal(id,'accept',2);
  assert.equal((await productQuote(id))[0].amount_minor,5000);
  const originalKey=randomUUID(),difference=await reserve(id,originalKey);await expire(id);
  assert.equal((await productQuote(id)).length,0);await assert.rejects(reserve(id),/Agreed conditions/);await assert.rejects(reserve(id,originalKey),/Agreed conditions/);
  await db.query('select roomlet_refresh_orders()');assert.equal((await db.query<{needs_review:boolean}>('select needs_review from orders where id=$1',[id])).rows[0].needs_review,true);
  await apply(difference);
  assert.equal((await db.query<{proposal_state:string}>('select proposal_state from orders where id=$1',[id])).rows[0].proposal_state,'changes');
  await assert.rejects(sandboxStep(id,'plan',2),/Buyer acceptance/);
 });

});


test('Следующий шаг заказа учитывает тип изделия, принятую версию, оплату и реальный план',async()=>{
 const {orderNext}=await import('../src/features/orders/model.ts');
 const base={workflow_kind:'made',made:true,status:'confirmed',proposal_state:'accepted',total_minor:10000,deposit_minor:0,paid_minor:0,production_status:'none'} as import('../src/features/orders/model.ts').Order;
 assert.equal(orderNext(base).action,'plan');
 const acceptance={...base,payment_sandbox:true,proposal_version:1};
 assert.equal(orderNext(acceptance).action,'sandbox_plan');
 assert.equal(orderNext({...acceptance,sandbox_plan_version:1}).action,'sandbox_start');
 assert.equal(orderNext({...acceptance,sandbox_plan_version:1,status:'in_progress'}).action,'sandbox_ready');
 assert.equal(orderNext({...acceptance,sandbox_plan_version:1,status:'ready',paid_minor:10000}).action,'sandbox_complete');
 assert.equal(orderNext({...base,has_plan:true}).action,'start');
 assert.equal(orderNext({...base,proposal_state:'offered',has_plan:true}).group,'waiting');
 assert.equal(orderNext({...base,status:'ready',paid_minor:3500}).action,'payments');
 assert.equal(orderNext({...base,status:'ready',paid_minor:10000}).action,'complete');
 assert.equal(orderNext({...base,workflow_kind:'ready',made:false,proposal_state:null,paid_minor:10000}).action,'ready');
 assert.equal(orderNext({...base,status:'delivered',needs_review:true}).group,'completed');
});
