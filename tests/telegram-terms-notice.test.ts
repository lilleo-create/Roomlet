import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { commerceDb } from './helpers/commerce-db.ts';
import { proposalMessage } from '../src/lib/telegram/proposal-message.ts';

test('Telegram gets the current versioned offer only for its intended buyer',async t=>{
  const db=await commerceDb();
  t.after(()=>db.close());
  const owner=randomUUID();
  await db.query('insert into auth.users(id,email_confirmed_at) values($1,now())',[owner]);
  await db.query("update profiles set role='owner' where id=$1",[owner]);
  await db.query("insert into auth.identities(user_id,provider,provider_id) values($1,'custom:roomlet-telegram','tg:42')",[owner]);
  await db.query("select roomlet_configure_chat($1,-1001,'Workshop','roomlet_shop_bot',true)",[owner]);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
  await db.exec('set role authenticated');
  const project=(await db.query<{id:string}>('select roomlet_payment_project_fixture($1) id',[randomUUID()])).rows[0].id;
  for(let version=0;version<2;version++){
    await db.query("select roomlet_custom_action($1,'offer',$2,jsonb_build_object('deposit_percent',0,'price_minor',590000,'ready_date',(current_date+10)::text,'planned_minutes',60,'note','Согласованный проект','sketches','[]'::jsonb),$3)",[project,version,randomUUID()]);
  }
  await db.exec('reset role; set role service_role');
  const claimed=(await db.query<{p:{chat_id:number;proposal_payload:{order_id:null;project_id:string;price_minor:number;deposit_percent:number;ready_date:string;title:string}}}>('select roomlet_claim_notice() p')).rows[0].p;
  assert.equal(claimed.chat_id,42);
  assert.equal(claimed.proposal_payload.project_id,project);
  assert.equal(claimed.proposal_payload.order_id,null);
  assert.equal(claimed.proposal_payload.price_minor,590000);
  assert.equal(claimed.proposal_payload.deposit_percent,0);
  assert.match(claimed.proposal_payload.ready_date,/^\d{4}-\d{2}-\d{2}$/);
  assert.match(claimed.proposal_payload.title,/RP-\d+ · /);
});

test('proposal messages show native version-bound confirmation and a Mini App view button',()=>{
  const id='99b5cf28-1a3b-4fc7-a0b0-1831b348b3e4';
  const base={notice_id:id,version:2,title:'Токийское кафе',price_minor:590000,currency:'RUB',ready_date:'2030-01-30',deposit_percent:0};
  const project=proposalMessage({...base,order_id:null,project_id:id},'https://workshop.example');
  assert.match(project.text,/Без предоплаты/);
  assert.match(project.text,/30\.01\.2030/);
  assert.deepEqual(project.reply_markup?.inline_keyboard.map(([button])=>button),[
    {text:'Подтверждаю условия',callback_data:`agree:a:${id}`},
    {text:'Предложить изменения',callback_data:`agree:c:${id}`},
    {text:'Посмотреть проект',web_app:{url:'https://workshop.example/mini?next='+encodeURIComponent('/profile/projects?project='+id)}},
  ]);
  const order=proposalMessage({...base,order_id:id,project_id:null,deposit_percent:30},'https://workshop.example');
  assert.match(order.text,/Предоплата: 30%/);
  const button=order.reply_markup?.inline_keyboard[1][0];
  assert.ok(button&&'callback_data' in button);
  assert.equal(button.callback_data,`agree:c:${id}`);
});
