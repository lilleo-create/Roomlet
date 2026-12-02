import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {orderNumber,projectNumber} from '../src/lib/public-number.ts';
import {commerceDb} from './helpers/commerce-db.ts';

test('public numbers preserve the sequence and grow beyond five digits',async t=>{
 assert.equal(orderNumber(1),'RL-00001');assert.equal(projectNumber(2),'RP-00002');
 assert.equal(orderNumber(123456),'RL-123456');assert.equal(projectNumber('12345678901234567'),'RP-12345678901234567');
 assert.throws(()=>orderNumber(0));assert.throws(()=>orderNumber(-1));
 const db=await commerceDb();t.after(()=>db.close());const buyer=randomUUID();
 await db.query('insert into auth.users(id,email_confirmed_at) values($1,now())',[buyer]);
 const order=(await db.query<{id:string;number:number;public_number:string}>("insert into orders(customer_id,currency,total_minor) values($1,'RUB',1) returning id,number,public_number",[buyer])).rows[0];
 assert.equal(order.public_number,orderNumber(order.number));
 await assert.rejects(db.query('update orders set number=123456 where id=$1',[order.id]),/immutable/);
 await db.query("insert into orders(customer_id,currency,total_minor,number) values($1,'RUB',1,123456)",[buyer]);
 assert.equal((await db.query<{n:string}>('select public_number n from orders where number=123456')).rows[0].n,'RL-123456');
 await assert.rejects(db.query("insert into orders(customer_id,currency,total_minor,number) values($1,'RUB',1,123456)",[buyer]),{code:'23505'});
 await db.query("update profiles set role='owner' where id=$1",[buyer]);
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[buyer]);await db.exec('set role authenticated');
 const found=(await db.query<{r:{orders:{id:string}[]}}>("select roomlet_search_orders($1,'',1) r",[order.public_number])).rows[0].r;
 assert.deepEqual(found.orders.map(o=>o.id),[order.id]);
});
