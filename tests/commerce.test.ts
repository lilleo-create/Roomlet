import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {commerceDb} from './helpers/commerce-db.ts';

async function planOrder(db:Awaited<ReturnType<typeof commerceDb>>,order:string,maker:string){
 const items=(await db.query<{id:string}>("select id from order_items where order_id=$1 and kind<>'ready'",[order])).rows;
 for(const item of items){const plan=(await db.query<{p:{day:string;minutes:number}[]}>("select roomlet_production_proposal($1,current_date+2,60,null) p",[maker])).rows[0].p;await db.query('select roomlet_plan_production($1,$2,60,$3::jsonb,$4)',[item.id,maker,JSON.stringify(plan),randomUUID()]);}
}
test('Commerce: реальные заказы, резерв и деньги',async t=>{
 const db=await commerceDb();t.after(()=>db.close());
 const owner=randomUUID(),buyer=randomUUID(),other=randomUUID(),maker=randomUUID(),product=randomUUID();
 await db.query('insert into auth.users(id) values ($1),($2),($3),($4)',[owner,buyer,other,maker]);
 await db.query("update profiles set role=case when id=$1 then 'owner' when id=$2 then 'maker' else 'customer' end",[owner,maker]);
 const category=(await db.query<{id:string}>("insert into categories(slug,name) values ('commerce','Commerce') returning id")).rows[0].id;
 await db.query("insert into products(id,slug,title,status,category_id) values ($1,'commerce','Миниатюра','published',$2)",[product,category]);
 await db.query("insert into product_offers values ($1,10001,'RUB',true,false,now(),now())",[product]);
 await db.query('insert into product_units(product_id) values ($1)',[product]);
 await db.query("insert into product_media(product_id,storage_path) values ($1,$2)",[product,product+'/'+randomUUID()+'.webp']);
 async function user(id:string){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');}
 const data={lines:[{slug:'commerce',mode:'ready',quantity:1,expected_price:10001}],contact:{name:'Покупатель',phone:'+79991234567',email:''},delivery:{method:'pickup',address:'',comment:''},desired_date:null};
 const checkout=(key=randomUUID(),value=data)=>db.query<{id:string}>('select roomlet_checkout($1,$2::jsonb) id',[key,JSON.stringify(value)]);
 const act=(id:string,operation:string,payload:object={},key=randomUUID())=>db.query('select roomlet_order_action($1,$2,$3::jsonb,$4)',[id,operation,JSON.stringify(payload),key]);
 let order='';let second='';
 await t.test('закрытые продажи блокируются сервером, разрешённый повтор не создаёт дубль',async()=>{
  await user(buyer);await assert.rejects(checkout(),/Sales are closed/);
  await db.exec("reset role; select set_config('request.jwt.claim.sub','',false); update workshop_settings set commerce_released=true,business_settings=jsonb_set(business_settings,'{orders}','{\"enabled\":true,\"ready\":true,\"made\":true,\"custom\":false,\"reserve_hours\":24,\"payment_hours\":24}');");
  await user(buyer);const key=randomUUID();order=(await checkout(key)).rows[0].id;assert.equal((await checkout(key)).rows[0].id,order);
  await assert.rejects(checkout(key,{...data,contact:{...data.contact,name:'Другое имя'}}),/Idempotency conflict/);
  await assert.rejects(checkout(randomUUID(),{...data,lines:[{...data.lines[0],expected_price:1}]}),/Price changed/);
 });
 await t.test('клиент видит только свой заказ, мастер — только назначенный',async()=>{
  await user(other);assert.equal((await db.query('select id from orders')).rows.length,0);
  await user(maker);assert.equal((await db.query('select id from orders')).rows.length,0);await assert.rejects(act(order,'confirm',{ready_date:'2027-02-10',handover_date:'2027-02-11'}),{code:'42501'});
  await user(owner);await act(order,'assign',{assigned_to:maker});
  await user(maker);assert.equal((await db.query('select id from orders')).rows.length,1);
 });
 await t.test('два запроса на последний экземпляр: подтверждается только один',async()=>{
  await user(other);second=(await checkout()).rows[0].id;
  await user(maker);await act(order,'confirm',{ready_date:'2027-02-10',handover_date:'2027-02-11'});
  await user(owner);await assert.rejects(act(second,'confirm',{ready_date:'2027-02-10',handover_date:'2027-02-11'}),/Stock unavailable/);
  const r=(await db.query<{hours:number}>("select extract(epoch from (expires_at-created_at))/3600 hours from order_reservations where order_id=$1",[order])).rows[0];assert.equal(Number(r.hours),24);
  await assert.rejects(act(order,'complete'),/Full payment required/);
 });
 await t.test('платежи требуют финансовых прав, повтор не удваивает сумму, доставка отдельно',async()=>{
  const key=randomUUID(),payment={purpose:'product',kind:'receipt',amount_minor:10001,note:'Проверен перевод'};
  await user(maker);await assert.rejects(act(order,'payment',payment,key),{code:'42501'});
  await user(owner);await act(order,'payment',payment,key);await act(order,'payment',payment,key);
  assert.equal((await db.query('select id from order_payments where order_id=$1',[order])).rows.length,1);
  await assert.rejects(act(order,'payment',{...payment,amount_minor:20000},key),/Idempotency conflict/);
  await assert.rejects(act(order,'payment',{...payment,kind:'refund',amount_minor:10002}),/Refund exceeds receipts/);
  await act(order,'ready');await act(order,'complete');
  assert.equal((await db.query<{status:string}>('select status from orders where id=$1',[order])).rows[0].status,'delivered');
  await user(buyer);assert.equal((await db.query('select id from order_payments where order_id=$1',[order])).rows.length,1);
  await assert.rejects(db.query('update orders set total_minor=1 where id=$1',[order]),{code:'42501'});
 });
 await t.test('внешний заказ не создаёт auth-аккаунт и сохраняет снимок условий',async()=>{
  await db.exec('reset role');const before=(await db.query<{n:number}>('select count(*)::int n from auth.users')).rows[0].n;await user(owner);
  const manual={contact:{name:'Внешний клиент',phone:'+79990000000',email:''},delivery:{method:'courier',address:'Москва, адрес клиента',comment:''},currency:'RUB',items:[{title:'Индивидуальная комната',kind:'custom',quantity:1,unit_price_minor:1700000}]};
  const id=(await db.query<{id:string}>('select roomlet_manual_order($1,$2::jsonb) id',[randomUUID(),JSON.stringify(manual)])).rows[0].id;
  const row=(await db.query<{customer_id:null;total_minor:number;terms:Record<string,unknown>}>('select customer_id,total_minor,terms from orders where id=$1',[id])).rows[0];
  assert.equal(row.customer_id,null);assert.equal(Number(row.total_minor),1700000);assert.equal(row.terms.packaging_included,true);
  await db.exec('reset role');assert.equal((await db.query<{n:number}>('select count(*)::int n from auth.users')).rows[0].n,before);
  await user(other);assert.equal((await db.query('select id from orders where id=$1',[id])).rows.length,0);
 });
 await t.test('просроченный резерв освобождается, поздняя оплата требует перепроверки',async()=>{
  await db.exec('reset role');await db.query('insert into product_units(product_id) values($1)',[product]);
  await user(buyer);const expired=(await checkout()).rows[0].id;
  await user(owner);await act(expired,'confirm',{ready_date:'2027-02-10',handover_date:'2027-02-11'});
  await act(expired,'ready');
  await db.exec('reset role');await db.query("update order_reservations set expires_at=now()-interval '1 hour' where order_id=$1",[expired]);
  await db.exec('set role anon');assert.equal((await db.query<{ready_quantity:number}>("select ready_quantity from roomlet_catalog() where slug='commerce'")).rows[0].ready_quantity,1);
  await user(other);const replacement=(await checkout()).rows[0].id;
  await user(owner);await act(replacement,'confirm',{ready_date:'2027-02-10',handover_date:'2027-02-11'});
  await act(expired,'payment',{kind:'receipt',purpose:'product',amount_minor:10001});
  assert.equal((await db.query<{needs_review:boolean}>('select needs_review from orders where id=$1',[expired])).rows[0].needs_review,true);
  await assert.rejects(act(expired,'confirm',{ready_date:'2027-02-10',handover_date:'2027-02-11'}),/Stock unavailable/);
  await assert.rejects(act(expired,'cancel'),/Resolve payments/);
  await act(expired,'payment',{kind:'refund',purpose:'product',amount_minor:10001});await act(expired,'cancel');
  await act(replacement,'cancel');
  const version=(await db.query<{updated_at:Date}>('select updated_at from products where id=$1',[product])).rows[0].updated_at;
  await db.query('select save_product($1,$2::jsonb)',[product,JSON.stringify({slug:'commerce',title:'Миниатюра',description:'Описание',category_id:category,dimensions:'10 см',materials:'Дерево',status:'published',ready_quantity:0,price_minor:10001,currency:'RUB',made_to_order:true,requires_sketch:false,cost_minor:1000,planned_minutes:60,expected_updated_at:version})]);
  assert.equal((await db.query<{n:number}>("select count(*)::int n from product_units where product_id=$1 and status='available'",[product])).rows[0].n,0);
  assert.ok((await db.query("select id from order_reservations where order_id=$1",[replacement])).rows.length>0);
  await db.exec('reset role');await db.query('insert into product_units(product_id) values ($1)',[product]);await user(owner);
  await act(expired,'note',{text:'История отменённого заказа сохранена'});
 });
 await t.test('предоплаченный резерв не истекает; внутренние заметки закрыты покупателю',async()=>{
  await user(buyer);const paid=(await checkout()).rows[0].id;
  await user(owner);await act(paid,'confirm',{ready_date:'2027-02-10',handover_date:'2027-02-11'});
  await act(paid,'payment',{kind:'receipt',purpose:'product',amount_minor:100});await act(paid,'note',{text:'Внутренняя заметка'});
  await db.exec('reset role');await db.query("update order_reservations set expires_at=now()-interval '1 hour' where order_id=$1",[paid]);
  await user(owner);await db.query('select roomlet_refresh_orders()');
  assert.equal((await db.query<{state:string}>('select state from order_reservations where order_id=$1',[paid])).rows[0].state,'committed');
  await user(buyer);assert.equal((await db.query("select id from order_events where order_id=$1 and internal",[paid])).rows.length,0);
 });
 await t.test('тестовые изделия, null-метод и непроверенные цены не проходят API',async()=>{
  await user(buyer);
  await assert.rejects(checkout(randomUUID(),{...data,delivery:{...data.delivery,method:null as unknown as string}}),/Invalid delivery/);
  await db.exec('reset role');await db.query('update products set is_demo=true where id=$1',[product]);await user(buyer);
  await assert.rejects(checkout(),/Product unavailable/);
  await db.exec('reset role');await db.query('update products set is_demo=false where id=$1',[product]);
 });
 await t.test('изготовление требует половину суммы, начало не резервирует календарные часы',async()=>{
  await user(buyer);const made=(await checkout(randomUUID(),{...data,lines:[{...data.lines[0],mode:'made',quantity:3}]})).rows[0].id;
  await user(owner);await db.query("select roomlet_order_proposal($1,'offer',0,$2,$3)",[made,{ready_date:'2027-02-10',note:'Три миниатюры',price_minor:30003},randomUUID()]);
  await user(buyer);await db.query("select roomlet_order_proposal($1,'accept',1,'{}',$2)",[made,randomUUID()]);
  await user(owner);
  await assert.rejects(act(made,'start'),/Prepayment/);
  const o=(await db.query<{total_minor:number;deposit_minor:number}>('select total_minor,deposit_minor from orders where id=$1',[made])).rows[0];assert.equal(Number(o.total_minor),30003);assert.equal(Number(o.deposit_minor),15002);
  await act(made,'payment',{kind:'receipt',purpose:'product',amount_minor:15002});await planOrder(db,made,owner);await act(made,'start');
  assert.equal((await db.query('select id from order_reservations where order_id=$1',[made])).rows.length,0);
  await db.exec('reset role');await db.query("update orders set payment_due_at=now()-interval '1 hour' where id=$1",[made]);await user(owner);
  await act(made,'payment',{kind:'receipt',purpose:'product',amount_minor:15001});await act(made,'ready');await act(made,'complete');
 });
});

test('Commerce admin: возвраты, отмена, повторные операции и отзыв доступа',async t=>{
 const db=await commerceDb();t.after(()=>db.close());
 const owner=randomUUID(),admin=randomUUID();
 await db.query('insert into auth.users(id) values ($1),($2)',[owner,admin]);
 await db.query("update profiles set role=case when id=$1 then 'owner' else 'admin' end",[owner]);
 await db.exec(`update workshop_settings set commerce_released=true,business_settings=jsonb_set(business_settings,'{orders}','{"enabled":true,"ready":true,"made":true,"custom":true,"reserve_hours":24,"payment_hours":24}');`);
 async function user(id:string){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');}
 const act=(id:string,operation:string,payload:object={},key=randomUUID())=>db.query('select roomlet_order_action($1,$2,$3::jsonb,$4)',[id,operation,JSON.stringify(payload),key]);
 await user(admin);
 const data={contact:{name:'Внешний покупатель',phone:'+79990000000',email:''},delivery:{method:'pickup',address:'',comment:''},currency:'RUB',items:[{title:'Тестовый проект',kind:'custom',quantity:1,unit_price_minor:10000}]};
 const key=randomUUID();const order=(await db.query<{id:string}>('select roomlet_manual_order($1,$2::jsonb) id',[key,JSON.stringify(data)])).rows[0].id;
 assert.equal((await db.query<{id:string}>('select roomlet_manual_order($1,$2::jsonb) id',[key,JSON.stringify(data)])).rows[0].id,order);
 const confirmKey=randomUUID(),dates={ready_date:'2027-02-10',handover_date:'2027-02-11'};
 await assert.rejects(act(order,'confirm',dates,confirmKey),/Production plan required/);await planOrder(db,order,admin);await act(order,'confirm',dates,confirmKey);await act(order,'confirm',dates,confirmKey);
 assert.equal((await db.query('select * from order_terms where order_id=$1',[order])).rows.length,2);
 const receiptKey=randomUUID(),receipt={kind:'receipt',purpose:'product',amount_minor:5000};
 await act(order,'payment',receipt,receiptKey);await act(order,'payment',receipt,receiptKey);
 await act(order,'payment',{kind:'receipt',purpose:'delivery',amount_minor:700});
 const balances=()=>db.query<{paid_minor:number;delivery_paid_minor:number;status:string}>('select paid_minor,delivery_paid_minor,status from orders where id=$1',[order]);
 assert.equal(Number((await balances()).rows[0].paid_minor),5000);assert.equal(Number((await balances()).rows[0].delivery_paid_minor),700);
 const before=(await db.query('select * from order_events where order_id=$1',[order])).rows.length;
 await assert.rejects(act(order,'cancel'),/Resolve payments/);
 await assert.rejects(act(order,'payment',{kind:'refund',purpose:'product',amount_minor:5001}),/Refund exceeds receipts/);
 assert.equal((await db.query('select * from order_events where order_id=$1',[order])).rows.length,before);
 assert.equal((await balances()).rows[0].status,'confirmed');
 const refundKey=randomUUID(),refund={kind:'refund',purpose:'product',amount_minor:5000};
 await act(order,'payment',refund,refundKey);await act(order,'payment',refund,refundKey);
 assert.equal(Number((await balances()).rows[0].paid_minor),0);
 await assert.rejects(act(order,'payment',refund),/Refund exceeds receipts/);
 await assert.rejects(act(order,'cancel'),/Resolve payments/);
 await act(order,'payment',{kind:'refund',purpose:'delivery',amount_minor:700});
 const cancelKey=randomUUID();await act(order,'cancel',{},cancelKey);await act(order,'cancel',{},cancelKey);
 assert.equal((await balances()).rows[0].status,'cancelled');
 assert.equal((await db.query('select * from order_payments where order_id=$1',[order])).rows.length,4);
 assert.equal((await db.query("select * from order_events where order_id=$1 and kind='cancel'",[order])).rows.length,1);
 await assert.rejects(db.query('delete from order_payments where order_id=$1',[order]),{code:'42501'});
 await db.exec("reset role; select set_config('request.jwt.claim.sub','',false)");
 await db.query("update profiles set role='customer' where id=$1",[admin]);await user(admin);
 await assert.rejects(act(order,'payment',receipt,receiptKey),{code:'42501'});
 assert.equal((await db.query('select * from orders where id=$1',[order])).rows.length,0);
 await db.exec('reset role');assert.equal((await db.query<{role:string}>('select role from profiles where id=$1',[owner])).rows[0].role,'owner');
});


test('Commerce staff QA: закрытые продажи, ограничение образцами и сохранение данных',async t=>{
 const db=await commerceDb();t.after(()=>db.close());
 const owner=randomUUID(),admin=randomUUID(),maker=randomUUID(),buyer=randomUUID(),sample=randomUUID(),real=randomUUID();
 await db.query('insert into auth.users(id) values($1),($2),($3),($4)',[owner,admin,maker,buyer]);
 await db.query("update profiles set role=case when id=$1 then 'owner' when id=$2 then 'admin' when id=$3 then 'maker' else 'customer' end",[owner,admin,maker]);
 const category=(await db.query<{id:string}>("insert into categories(slug,name) values('qa','QA') returning id")).rows[0].id;
 await db.query("insert into products(id,slug,title,status,is_demo,category_id) values($1,'sample','Образец','published',true,$3),($2,'real','Настоящее изделие','published',false,$3)",[sample,real,category]);
 await db.query("insert into product_offers(product_id,price_minor,currency,made_to_order,requires_sketch) values($1,650000,'RUB',true,false),($2,650000,'RUB',true,false)",[sample,real]);
 await db.query('insert into product_units(product_id) values($1),($2)',[sample,real]);
 const settings=(await db.query('select commerce_released,business_settings from workshop_settings')).rows;
 async function user(id:string){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');}
 const data={test_order:true,lines:[{slug:'sample',mode:'ready',quantity:1,expected_price:650000}],contact:{name:'Проверка',phone:'+79990000000',email:''},delivery:{method:'pickup',address:'',comment:''}};
 const checkout=(value:object=data,key=randomUUID())=>db.query<{id:string}>('select roomlet_checkout($1,$2::jsonb) id',[key,JSON.stringify(value)]);
 const act=(id:string,action:string,value:object={},key=randomUUID())=>db.query('select roomlet_order_action($1,$2,$3::jsonb,$4)',[id,action,JSON.stringify(value),key]);
 const dates={ready_date:'2027-02-10',handover_date:'2027-02-11'};
 for(const id of [buyer,maker]){await user(id);await assert.rejects(checkout(),{code:'42501'});assert.equal((await db.query<{s:{test_allowed:boolean;enabled:boolean}}>('select roomlet_checkout_settings() s')).rows[0].s.test_allowed,false);}
 await db.exec("reset role; select set_config('request.jwt.claim.sub','',false); set role anon");
 assert.equal((await db.query<{s:{test_allowed:boolean}}>('select roomlet_checkout_settings() s')).rows[0].s.test_allowed,false);
 for(const id of [owner,admin]){
  await user(id);const s=(await db.query<{s:{enabled:boolean;test_allowed:boolean}}>('select roomlet_checkout_settings() s')).rows[0].s;assert.equal(s.enabled,false);assert.equal(s.test_allowed,false);
  await assert.rejects(checkout({...data,test_order:false}),/Sales are closed/);
  await assert.rejects(checkout({...data,lines:[{...data.lines[0],slug:'real'}]}),/Test checkout is closed/);
  await assert.rejects(checkout(),/Test checkout is closed/);
  // Historical QA orders are fixtures, not a bypass in the public checkout.
  const order=randomUUID();await db.exec('reset role');
  await db.query("insert into orders(id,customer_id,is_test,currency,total_minor,deposit_minor,contact,delivery,terms) values($1,$2,true,'RUB',650000,650000,$3,$4,roomlet_private.order_snapshot())",[order,id,JSON.stringify(data.contact),JSON.stringify(data.delivery)]);
  await db.query("insert into order_items(order_id,product_id,title_snapshot,kind,quantity,unit_price_minor) values($1,$2,'Образец','ready',1,650000)",[order,sample]);await user(id);
  const o=(await db.query<{is_test:boolean;customer_id:string}>('select is_test,customer_id from orders where id=$1',[order])).rows[0];assert.equal(o.is_test,true);assert.equal(o.customer_id,id);
  await act(order,'confirm',dates);const payment={purpose:'product',kind:'receipt',amount_minor:650000},paymentKey=randomUUID();
  await act(order,'payment',payment,paymentKey);await act(order,'payment',payment,paymentKey);
  await assert.rejects(act(order,'cancel'),/Resolve payments/);
  if(id===owner){await act(order,'ready');await act(order,'complete');assert.equal((await db.query<{status:string}>('select status from product_units where product_id=$1',[sample])).rows[0].status,'available');}
  else{const refundKey=randomUUID(),refund={...payment,kind:'refund'};await act(order,'payment',refund,refundKey);await act(order,'payment',refund,refundKey);await act(order,'cancel');assert.equal((await db.query('select id from order_payments where order_id=$1',[order])).rows.length,2);}
 }
 await db.exec("reset role; select set_config('request.jwt.claim.sub','',false)");
 assert.deepEqual((await db.query('select commerce_released,business_settings from workshop_settings')).rows,settings);
 assert.equal((await db.query<{n:number}>('select count(*)::int n from auth.users')).rows[0].n,4);
 assert.equal((await db.query<{role:string}>('select role from profiles where id=$1',[owner])).rows[0].role,'owner');
 assert.equal((await db.query<{status:string}>('select status from product_units where product_id=$1',[real])).rows[0].status,'available');
 await user(buyer);assert.equal((await db.query('select id from orders')).rows.length,0);
 await assert.rejects(db.query('insert into orders(customer_id,is_test,currency,total_minor) values($1,true,\'RUB\',0)',[buyer]),{code:'42501'});
});
