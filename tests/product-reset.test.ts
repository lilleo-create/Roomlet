import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {commerceDb} from './helpers/commerce-db.ts';

test('Product reset: closed sales cannot be bypassed with a staff test checkout',async t=>{
 const db=await commerceDb();t.after(()=>db.close());const owner=randomUUID();
 await db.query('insert into auth.users(id) values($1)',[owner]);await db.query("update profiles set role='owner' where id=$1",[owner]);
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);await db.exec('set role authenticated');
 const flags=(await db.query<{s:{enabled:boolean;test_allowed:boolean}}>('select roomlet_checkout_settings() s')).rows[0].s;
 assert.equal(flags.enabled,false);assert.equal(flags.test_allowed,false);
 await assert.rejects(db.query('select roomlet_checkout($1,$2::jsonb)',[randomUUID(),JSON.stringify({test_order:true})]),/Test checkout is closed/);
 assert.equal((await db.query('select id from orders')).rows.length,0);
});
