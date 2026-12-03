import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {commerceDb} from './helpers/commerce-db.ts';

test('Остатки пересчитанных условий учитывают уже полученное за изделие',async()=>{
 const {proposalAmounts}=await import('../src/features/orders/model.ts');
 assert.deepEqual(proposalAmounts(800000,50,500000),{deposit:400000,beforeWork:0,beforeHandover:300000,overpaid:0});
 assert.deepEqual(proposalAmounts(800000,75,450000),{deposit:600000,beforeWork:150000,beforeHandover:200000,overpaid:0});
 assert.deepEqual(proposalAmounts(400000,0,500000),{deposit:0,beforeWork:0,beforeHandover:0,overpaid:100000});
});

test('Обновление открытой формы не выбирает оставшееся назначение',async()=>{
 const {selectedPaymentPurpose}=await import('../src/lib/payments/messages.ts');
 const product={purpose:'product'},delivery={purpose:'delivery'};
 assert.equal(selectedPaymentPurpose([product,delivery],'product'),product);
 assert.equal(selectedPaymentPurpose([delivery],'product'),undefined);
 assert.equal(selectedPaymentPurpose([delivery],''),undefined);
 assert.equal(selectedPaymentPurpose([delivery],'delivery'),delivery);
});

test('Изолированные ограничения условий, очереди мастера и права на план',async t=>{
 const db=await commerceDb();t.after(()=>db.close());
 const owner=randomUUID(),maker=randomUUID(),buyer=randomUUID(),product=randomUUID();
 await db.query('insert into auth.users(id,email_confirmed_at) values ($1,now()),($2,now()),($3,now())',[owner,maker,buyer]);
 await db.query("update profiles set role='owner' where id=$1",[owner]);
 await db.query("update profiles set role='maker',maker_permissions=array['calendar'] where id=$1",[maker]);
 await db.exec(`insert into categories(slug,name) values('atelier','Мастерская');update working_hours set minutes=360;update workshop_settings set commerce_released=true,business_settings=jsonb_set(business_settings,'{orders}','{"enabled":true,"made":true,"ready":true}');`);
 await db.query("insert into products(id,slug,title,status,category_id) select $1,'atelier','Макет','published',id from categories",[product]);
 await db.query("insert into product_offers values($1,5000,'EUR',true,false,now(),now())",[product]);
 async function login(id:string){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');}
 async function checkout(test:boolean){return (await db.query<{id:string}>('select roomlet_checkout($1,$2) id',[randomUUID(),{test_order:test,payment_sandbox:test,contact:{name:'Мастерская',phone:'12345',email:''},delivery:{method:'pickup',address:'',comment:''},lines:[{slug:'atelier',mode:'made',quantity:1,expected_price:5000}]}])).rows[0].id;}
 const day=(await db.query<{d:string}>("select to_char(current_date+10,'YYYY-MM-DD') d")).rows[0].d;
 const terms=(price:number,pct:number)=>({price_minor:price,deposit_percent:pct,ready_date:day,note:'Миниатюра',planned_minutes:60});
 const proposal=(id:string,action:string,v:number,data:object={})=>db.query('select roomlet_order_proposal($1,$2,$3,$4,$5)',[id,action,v,data,randomUUID()]);
 async function list(filter:string){const {rows}=await db.query<{result:{total:number;orders:{id:string}[]}}>("select roomlet_search_orders('',$1,1) result",[filter]);return rows[0].result;}
 await login(owner);const ordinary=await checkout(false);
 await t.test('Закрытая заявка только в рублях, обычная сохраняет EUR',async()=>{
  assert.equal((await db.query<{currency:string}>('select currency from orders where id=$1',[ordinary])).rows[0].currency,'EUR');
  await assert.rejects(checkout(true),/Sandbox requires RUB/);
 });
 await db.exec("reset role;update product_offers set currency='RUB'");await login(owner);
 const sandbox=await checkout(true);
 await t.test('Проверка суммы до предложения, при принятии и при прямом резервировании',async()=>{
  await assert.rejects(proposal(sandbox,'offer',0,terms(5000,1)),/Minimum test payment/);
  await assert.rejects(proposal(sandbox,'offer',0,terms(5000,99)),/Minimum test payment/);
  const project=(await db.query<{id:string}>('select roomlet_payment_project_fixture($1) id',[randomUUID()])).rows[0].id;
  await assert.rejects(db.query("select roomlet_custom_action($1,'offer',0,$2,$3)",[project,terms(5000,1),randomUUID()]),/Minimum test payment/);
  await proposal(sandbox,'offer',0,terms(5000,50));
  // Simulate old terms followed by a confirmed receipt of 24.50.
  await db.exec('reset role');await db.query('update orders set paid_minor=2450 where id=$1',[sandbox]);await login(owner);
  await assert.rejects(proposal(sandbox,'accept',1),/Minimum test payment/);
  await assert.rejects(proposal(sandbox,'offer',1,terms(5000,50)),/Minimum test payment/);
  await proposal(sandbox,'offer',1,terms(5000,0));await proposal(sandbox,'accept',2);
  await db.exec('reset role');await db.query('update orders set deposit_minor=2500 where id=$1',[sandbox]);await login(owner);
  assert.equal((await db.query<{q:{options:unknown[]}}>('select roomlet_payment_quote($1) q',[sandbox])).rows[0].q.options.length,0);
  await assert.rejects(db.query("select roomlet_payment_reserve($1,'receipt','product',null,null,$2)",[sandbox,randomUUID()]),/Minimum test payment/);
  assert.equal((await db.query('select id from payment_requests where order_id=$1',[sandbox])).rows.length,0);
  // A pre-migration reservation may still be reconciling. It must not be offered again.
  await db.exec('reset role');const oldKey=randomUUID(),oldId=randomUUID();
  await db.query("insert into payment_requests(id,order_id,actor_id,request_key,kind,purpose,amount_minor,currency,terms_version,stage) values($1,$2,$3,$4,'receipt','product',50,'RUB',2,'deposit')",[oldId,sandbox,owner,oldKey]);
  await db.query("insert into roomlet_private.payment_request_keys values($1,$2,$3,$4)",[owner,oldKey,oldId,{order:sandbox,kind:'receipt',purpose:'product',parent:null,amount:null}]);await login(owner);
  for(const key of [oldKey,randomUUID()])await assert.rejects(db.query("select roomlet_payment_reserve($1,'receipt','product',null,null,$2)",[sandbox,key]),/Minimum test payment/);
  assert.equal((await db.query<{q:{options:unknown[]}}>('select roomlet_payment_quote($1) q',[sandbox])).rows[0].q.options.length,0);
 });
 await t.test('Очередь и целевой фильтр соответствуют текущему шагу заказа',async()=>{
  const matches=async(filter:string,expected:boolean)=>{const r=await list(filter);assert.equal(r.orders.some(o=>o.id===ordinary),expected);assert.equal(r.total,r.orders.length);assert.ok(!r.orders.some(o=>o.id===sandbox));};
  await matches('planning',false);await matches('payment',false);
  await proposal(ordinary,'offer',0,terms(5000,1));await matches('planning',false);await matches('payment',false);
  await proposal(ordinary,'accept',1);await matches('payment',true);await matches('planning',false);
  await db.exec('reset role');await db.query('update orders set paid_minor=deposit_minor where id=$1',[ordinary]);await login(owner);
  await matches('payment',false);await matches('planning',true);
  await proposal(ordinary,'offer',1,terms(5000,0));await proposal(ordinary,'accept',2);
  await matches('planning',true);await matches('payment',false);
  await db.exec('reset role');await db.query("update orders set status='ready' where id=$1",[ordinary]);await login(owner);
  await matches('payment',true);await matches('planning',false);
 });
 await t.test('Календарь разрешает перенос своей внутренней работы и только управляемого заказа',async()=>{
  await login(owner);const order=await checkout(false);
  await proposal(order,'offer',0,terms(5000,0));await proposal(order,'accept',1);
  const item=(await db.query<{id:string}>('select id from order_items where order_id=$1',[order])).rows[0].id;
  await db.exec('reset role');await db.query('update orders set assigned_to=$1 where id=$2',[maker,order]);await login(owner);
  const allocations=JSON.stringify([{day,minutes:60}]);
  const plan=()=>db.query('select roomlet_plan_production($1,$2,60,$3,$4)',[item,maker,allocations,randomUUID()]);
  await plan();await login(maker);
  const internal=(job:string|null)=>db.query<{id:string}>("select roomlet_internal_plan($1,'Внутренняя',$2,60,$3,$4) id",[job,maker,allocations,randomUUID()]);
  const job=(await internal(null)).rows[0].id;await internal(job);
  const flags=async()=> (await db.query<{a:{item_id:string|null;can_edit_plan:boolean}[]}>("select roomlet_calendar($1,$1,$2)->'allocations' a",[day,maker])).rows[0].a;
  assert.equal((await flags()).find(a=>!a.item_id)?.can_edit_plan,true);
  assert.equal((await flags()).find(a=>a.item_id===item)?.can_edit_plan,false);
  await assert.rejects(plan(),{code:'42501'});
  await db.exec('reset role');await db.query("update profiles set maker_permissions=array['calendar','orders'] where id=$1",[maker]);await login(maker);
  assert.equal((await flags()).find(a=>a.item_id===item)?.can_edit_plan,true);await plan();
  await db.exec('reset role');await db.query('update orders set assigned_to=$1 where id=$2',[owner,order]);await login(maker);
  assert.equal((await flags()).find(a=>a.item_id===item)?.can_edit_plan,false);
  await assert.rejects(plan(),{code:'42501'});
 });
});
