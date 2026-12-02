import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {commerceDb} from './helpers/commerce-db.ts';
test('Orders: server pagination reaches old records and enforces access',async t=>{
 const db=await commerceDb();t.after(()=>db.close());const owner=randomUUID(),customer=randomUUID();
 await db.query('insert into auth.users(id) values($1),($2)',[owner,customer]);await db.query("update profiles set role='owner' where id=$1",[owner]);
 await db.query("insert into orders(customer_id,currency,total_minor,contact) select $1,'RUB',1000,jsonb_build_object('name','Клиент '||n) from generate_series(1,207) n",[customer]);
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);await db.exec('set role authenticated');
 const search=async(term='',page=1)=>(await db.query<{v:{total:number;pages:number;orders:unknown[]}}> ('select roomlet_search_orders($1,\'\',$2) v',[term,page])).rows[0].v;
 assert.equal((await search()).total,207);assert.equal((await search()).orders.length,25);assert.equal((await search('',9)).orders.length,7);assert.equal((await search('Клиент 207')).total,1);
 await db.exec('reset role');const id=(await db.query<{id:string}>('select id from orders limit 1')).rows[0].id;
 await db.query("insert into order_items(order_id,title_snapshot,kind,quantity,unit_price_minor) values($1,'Редкая миниатюра','custom',1,1000)",[id]);await db.query("update orders set status='delivered' where id=$1",[id]);await db.exec('set role authenticated');
 assert.equal((await search('Редкая миниатюра')).total,1);
 assert.equal((await db.query<{v:{total:number}}>("select roomlet_search_orders('','active',1) v")).rows[0].v.total,206);
 assert.equal((await db.query<{v:{total:number}}>("select roomlet_search_orders('','completed',1) v")).rows[0].v.total,1);
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[customer]);await assert.rejects(search(),{code:'42501'});
});
