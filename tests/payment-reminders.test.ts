import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { paymentNoticeActions, type PaymentNotice } from '../src/lib/payments/messages.ts';
import { commerceDb } from './helpers/commerce-db.ts';

async function paymentOwner(db:Awaited<ReturnType<typeof commerceDb>>,id:string){
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  await db.exec('set role authenticated');
}

async function pendingPayment(db:Awaited<ReturnType<typeof commerceDb>>,owner:string){
  await paymentOwner(db,owner);
  const order=(await db.query<{id:string}>("select roomlet_payment_fixture('made_to_order',$1) id",[randomUUID()])).rows[0].id;
  const request=(await db.query<{p:{id:string}}>("select roomlet_payment_reserve($1,'receipt','product',null,null,$2) p",[order,randomUUID()])).rows[0].p.id;
  await db.exec('reset role');
  const url='https://yoomoney.ru/checkout/original',provider='verified-'+request;
  await db.query("select roomlet_payment_apply($1,$2,'pending',$3)",[request,provider,url]);
  return {order,request,provider,url};
}

test('payment reminder needs a delivered original, reuses its link and deduplicates before delivery', async t => {
  const db = await commerceDb();
  t.after(() => db.close());
  const owner = randomUUID(), other = randomUUID();
  await db.query('insert into auth.users(id,email_confirmed_at) values ($1,now()),($2,now())', [owner,other]);
  await db.query("update profiles set role='owner' where id=$1", [owner]);
  await db.query("insert into auth.identities(user_id,provider,provider_id) values ($1,'custom:roomlet-telegram','tg:42')", [owner]);
  await db.query("select roomlet_configure_chat($1,-1001,'Workshop','roomlet_shop_bot',true)", [owner]);
  const user = async (id:string) => {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await db.exec('set role authenticated');
  };
  await user(owner);
  const order = (await db.query<{id:string}>("select roomlet_payment_fixture('made_to_order',$1) id", [randomUUID()])).rows[0].id;
  const request = (await db.query<{p:{id:string}}>("select roomlet_payment_reserve($1,'receipt','product',null,null,$2) p", [order,randomUUID()])).rows[0].p.id;
  const reminder = async (key:string,actor=owner) => (await db.query<{r:{id?:string;state:string}}>
    ('select roomlet_payment_remind($1,$2,$3,$4,$5) r', [actor,order,request,key,'verified-provider'])).rows[0].r;
  const claim = async () => (await db.query<{p:{id:string;payment_payload:{event:string};payment_url:string}|null}>('select roomlet_claim_notice() p')).rows[0].p;
  const actions=async()=>paymentNoticeActions((await db.query<{n:PaymentNotice[]}>('select roomlet_payment_notices($1) n',[order])).rows[0].n,request,true);
  const key = randomUUID(), url = 'https://yoomoney.ru/checkout/original';
  await db.exec('reset role');
  await db.query("select roomlet_payment_apply($1,'verified-provider','pending',$2)", [request,url]);
  await user(other);
  await assert.rejects(reminder(key),{code:'42501'});
  await user(owner);
  await assert.rejects(reminder(key),{code:'42501'},'owner must go through provider verification on the server');
  await db.exec('reset role; set role service_role');
  await assert.rejects(reminder(key,other),{code:'42501'});
  assert.equal((await reminder(key)).state,'request_not_sent');
  await db.exec('reset role');
  assert.equal((await actions()).request?.state,'queued');
  assert.equal((await actions()).canRemind,false);
  const initial = await claim();
  assert.equal(initial?.payment_url,url);
  await db.query("select roomlet_finish_notice($1,'sent')",[initial!.id]);
  assert.equal((await actions()).request?.state,'sent');
  assert.equal((await actions()).canRemind,true);
  await db.exec('set role service_role');
  const sent = await reminder(key);
  assert.ok(sent.id);
  assert.equal(sent.state,'queued');
  assert.deepEqual(await reminder(key),sent);
  assert.equal((await reminder(randomUUID())).state,'cooldown');
  await db.exec('reset role');
  const notice = await claim();
  assert.equal(notice?.id,sent.id);
  assert.equal(notice?.payment_payload.event,'reminder');
  assert.equal(notice?.payment_url,url);
  assert.equal(await claim(),null);
  await db.query("select roomlet_finish_notice($1,'sent')",[notice!.id]);
  assert.equal((await actions()).canRemind,false);
  await db.exec('set role service_role');
  assert.deepEqual(await reminder(key),{id:sent.id,state:'sent'});
  await db.exec('reset role');
  await db.query("update roomlet_private.chat_notices set created_at=now()-interval '2 hours',reminder_claimed_at=now()-interval '2 hours' where id=$1", [sent.id]);
  assert.equal((await actions()).canRemind,true);
  await db.query("select roomlet_payment_apply($1,'verified-provider','pending','https://yoomoney.ru/checkout/replaced')",[request]);
  await db.exec('set role service_role');
  assert.equal((await reminder(randomUUID())).state,'link_changed');
  await db.query("select roomlet_payment_apply($1,'verified-provider','pending',$2)",[request,url]);
  const later = await reminder(randomUUID());
  assert.notEqual(later.id,sent.id);
  await db.exec('reset role');
  await db.query("select roomlet_payment_apply($1,'verified-provider','canceled',null)",[request]);
  assert.equal((await claim())?.payment_payload.event,'canceled','a queued reminder has no usable link after cancellation');
  const stored = await db.query<{state:string}>('select state from roomlet_private.chat_notices where id=$1',[later.id]);
  assert.equal(stored.rows[0].state,'superseded');
  assert.equal((await db.query('select id from payment_requests where order_id=$1',[order])).rows.length,1);
});

test('a historical send of link A never becomes proof that the buyer received replacement link B', async t=>{
  const migration='20261203193449_telegram_mirrors_payment_reminders.sql';
  const db=await commerceDb(migration);
  t.after(()=>db.close());
  const owner=randomUUID();
  await db.query('insert into auth.users(id,email_confirmed_at) values ($1,now())',[owner]);
  await db.query("update profiles set role='owner' where id=$1",[owner]);
  await db.query("insert into auth.identities(user_id,provider,provider_id) values ($1,'custom:roomlet-telegram','tg:42')",[owner]);
  await db.query("select roomlet_configure_chat($1,-1001,'Workshop','roomlet_shop_bot',true)",[owner]);
  const {order,request,provider,url}=await pendingPayment(db,owner);
  const original=(await db.query<{p:{id:string;payment_url:string}}>('select roomlet_claim_notice() p')).rows[0].p;
  assert.equal(original.payment_url,url);
  await db.query("select roomlet_finish_notice($1,'sent')",[original.id]);
  const replacement='https://yoomoney.ru/checkout/replaced';
  await db.query("select roomlet_payment_apply($1,$2,'pending',$3)",[request,provider,replacement]);
  const inFlight=await pendingPayment(db,owner);
  const sending=(await db.query<{p:{id:string;payment_url:string}}>('select roomlet_claim_notice() p')).rows[0].p;
  assert.equal(sending.payment_url,inFlight.url);
  await db.exec(await readFile('supabase/migrations/'+migration,'utf8'));
  await db.query("select roomlet_finish_notice($1,'sent')",[sending.id]);

  const stored=(await db.query<{payment_link:string|null}>('select payment_link from roomlet_private.chat_notices where id in ($1,$2)',[original.id,sending.id])).rows;
  assert.deepEqual(stored,[{payment_link:null},{payment_link:null}]);
  await paymentOwner(db,owner);
  assert.equal((await db.query<{link:string}>('select roomlet_payment_existing_link($1,$2) link',[order,request])).rows[0].link,replacement);
  const notices=(await db.query<{n:PaymentNotice[]}>('select roomlet_payment_notices($1) n',[order])).rows[0].n;
  assert.equal(notices[0].reminder_link,'unknown');
  assert.equal(paymentNoticeActions(notices,request,true).canRemind,false);
  await db.exec('reset role; set role service_role');
  const reminder=(await db.query<{r:{state:string}}>('select roomlet_payment_remind($1,$2,$3,$4,$5) r',[owner,order,request,randomUUID(),provider])).rows[0].r;
  assert.equal(reminder.state,'original_link_unknown');
  assert.equal((await db.query<{p:null}>('select roomlet_claim_notice() p')).rows[0].p,null);
});

test('queued buyer payment notices recheck owner role and order ownership before returning a payable payload',async t=>{
  const db=await commerceDb();
  t.after(()=>db.close());
  const owner=randomUUID(),other=randomUUID();
  await db.query('insert into auth.users(id,email_confirmed_at) values ($1,now()),($2,now())',[owner,other]);
  await db.query("update profiles set role='owner' where id in ($1,$2)",[owner,other]);
  await db.query("insert into auth.identities(user_id,provider,provider_id) values ($1,'custom:roomlet-telegram','tg:42')",[owner]);
  await db.query("select roomlet_configure_chat($1,-1001,'Workshop','roomlet_shop_bot',true)",[owner]);
  const claim=async()=>(await db.query<{p:{id:string;payment_url:string}|null}>('select roomlet_claim_notice() p')).rows[0].p;
  for(const kind of ['request','reminder']){
    for(const authorization of ['role','customer']){
      await t.test(`${kind} after changing ${authorization}`,async()=>{
        const {order,request,provider,url}=await pendingPayment(db,owner);
        if(kind==='reminder'){
          const original=await claim();
          assert.equal(original?.payment_url,url);
          await db.query("select roomlet_finish_notice($1,'sent')",[original!.id]);
          const reminder=(await db.query<{r:{state:string}}>('select roomlet_payment_remind($1,$2,$3,$4,$5) r',[owner,order,request,randomUUID(),provider])).rows[0].r;
          assert.equal(reminder.state,'queued');
        }
        if(authorization==='role')await db.query("update profiles set role='admin' where id=$1",[owner]);
        else await db.query('update orders set customer_id=$2 where id=$1',[order,other]);
        const delayed=await claim();
        const {state}=(await db.query<{state:string}>("select state from roomlet_private.chat_notices where payment_request_id=$1 and payment_payload->>'event'=$2",[request,kind])).rows[0];
        if(authorization==='role')await db.query("update profiles set role='owner' where id=$1",[owner]);
        assert.equal(delayed,null,'the former authorized recipient still has a linked Telegram');
        assert.equal(state,'superseded');
      });
    }
  }
});
