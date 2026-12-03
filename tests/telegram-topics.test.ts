import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {commerceDb} from './helpers/commerce-db.ts';
import {parseChatUpdate,sendTelegramPayload,sendWithTopicRecovery} from '../src/lib/telegram/communications.ts';
import {parsePrivateInteraction,contextMenu,discussionButtons,orderChoices} from '../src/lib/telegram/routing.ts';

test('routing parser: private callbacks, attachments and no General/internal forwarding',async()=>{
 const message={message_id:4,chat:{id:42,type:'private'},from:{id:42,is_bot:false},text:'Здравствуйте'};
 assert.equal(parsePrivateInteraction({update_id:1,message})?.action,null);
 assert.equal(parsePrivateInteraction({update_id:1,message:{...message,text:'/orders'}})?.action,'orders');
 assert.equal(parseChatUpdate({update_id:1,message:{...message,text:'/orders'}}),null);
 const photo={...message,text:undefined,photo:[{file_id:'small'},{file_id:'large',file_size:300}]};
 assert.equal(parseChatUpdate({update_id:1,message:photo})?.attachment?.file_id,'large');
 assert.equal(parseChatUpdate({update_id:1,message:{...photo,photo:[{file_id:'large',file_size:25*1024*1024}]}}),null);
 const group={...message,chat:{id:-1001,type:'supergroup'},reply_to_message:{message_id:99}};
 assert.equal(parseChatUpdate({update_id:1,message:group}),null);
 assert.equal(parseChatUpdate({update_id:1,message:{...group,message_thread_id:1}}),null);
 assert.equal(parseChatUpdate({update_id:1,message:{...group,message_thread_id:8,reply_to_message:undefined}}),null);
 assert.equal(parsePrivateInteraction({update_id:1,callback_query:{id:'x',data:'orders',from:message.from,message:{chat:{id:43,type:'private'},from:{is_bot:true}}}}),null);
 let calls=0,payload:Record<string,unknown>={};
 const transport=(async(_u:unknown,init:RequestInit)=>{calls++;payload=JSON.parse(String(init.body));return Response.json({ok:true,result:{message_id:2}});}) as typeof fetch;
 assert.equal((await sendTelegramPayload('local',{chat_id:-1001,text:'Never General'},transport)).status,'failed');assert.equal(calls,0);
 await sendTelegramPayload('local',{chat_id:-1001,thread_id:8,text:'Фото',attachment:{kind:'photo',file_id:'large',name:'photo',size:300}},transport);
 assert.equal(payload.message_thread_id,8);assert.equal(payload.photo,'large');assert.equal(calls,1);
});

test('one order per topic: ownership, switching, reply context, duplicate delivery, notices and uncertain topics',async t=>{
 const db=await commerceDb();t.after(()=>db.close());const owner=randomUUID(),maker=randomUUID(),buyer=randomUUID(),other=randomUUID();
 await db.query('insert into auth.users(id,email_confirmed_at) values($1,now()),($2,now()),($3,now()),($4,now())',[owner,maker,buyer,other]);
 await db.query("update profiles set role=case when id=$1 then 'owner' when id=$2 then 'maker' else 'customer' end,maker_permissions=array['customers']",[owner,maker]);
 await db.query("insert into auth.identities(user_id,provider,provider_id) values($1,'custom:roomlet-telegram','tg:22'),($2,'custom:roomlet-telegram','tg:42'),($3,'custom:roomlet-telegram','tg:43')",[maker,buyer,other]);
 const orders=[randomUUID(),randomUUID()];for(const id of orders)await db.query("insert into orders(id,customer_id,currency,total_minor) values($1,$2,'RUB',150000)",[id,buyer]);
 const contexts=(await db.query<{id:string;order_id:string}>('select id,order_id from conversations order by order_id')).rows;
 assert.equal(contexts.length,2);assert.notEqual(contexts[0].id,contexts[1].id);
 const service=async()=>db.exec('reset role;set role service_role');
 const user=async(id:string)=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');};
 const ingest=(id:number,chat=42,sender=42,reply:number|null=null,thread:number|null=null,attachment:unknown=null)=>db.query<{id:string|null}>("select roomlet_ingest_context_message($1,$2,$3,$1,$4,$5,'Вопрос',$6::jsonb) id",[id,chat,sender,reply,thread,attachment?JSON.stringify(attachment):null]);
 const select=(sender:number,cid:string|null,id:number)=>db.query('select roomlet_select_context($1,$2,$3)',[sender,cid,id]);
 const claim=(id:string)=>db.query<{r:{chat_id:number;thread_id:number;attachment:unknown}|null}>('select roomlet_claim_chat_delivery($1) r',[id]);
 await service();await db.query("select roomlet_configure_chat($1,-1001,'Workshop','roomlet_shop_bot',true)",[owner]);
 assert.equal((await ingest(1)).rows[0].id,null,'legacy configuration cannot forward to General');
 await assert.rejects(db.query("select roomlet_configure_topics($1,-1001,'Workshop','roomlet_shop_bot',1)",[owner]),/General/);
 await db.query("select roomlet_configure_topics($1,-1001,'Workshop','roomlet_shop_bot',2)",[owner]);
 const createTopic=async(thread:number)=>{const topic=(await db.query<{t:{id:string}}> ('select roomlet_claim_topic() t')).rows[0].t;assert.ok(topic);await db.query("select roomlet_finish_topic($1,'ready',$2)",[topic.id,thread]);};
 assert.equal((await db.query<{t:unknown}>('select roomlet_claim_topic() t')).rows[0].t,null,'orders without messages do not create topics');
 assert.equal((await ingest(2)).rows[0].id,null,'random greeting without explicit context creates no messages');
 const choices=(await db.query<{c:{linked:boolean;items:unknown[]}}> ('select roomlet_chat_choices(42) c')).rows[0].c;assert.equal(choices.items.length,2);
 assert.equal((await db.query<{c:{linked:boolean}}> ('select roomlet_chat_choices(99) c')).rows[0].c.linked,false);
 await assert.rejects(select(43,contexts[0].id,3),/Context access/);
 await select(42,contexts[0].id,3);assert.equal((await db.query<{t:unknown}>('select roomlet_claim_topic() t')).rows[0].t,null,'choosing does not create a topic');const first=(await ingest(4)).rows[0].id!;assert.ok(first);assert.equal((await ingest(4)).rows[0].id,first);
 await createTopic(100);
 const receipt=(await claim(first)).rows[0].r!;assert.equal(receipt.chat_id,-1001);assert.ok(receipt.thread_id>1);assert.equal((await claim(first)).rows[0].r,null);
 await db.query("select roomlet_finish_chat_delivery($1,'sent',500)",[first]);
 await select(42,contexts[1].id,5);const second=(await ingest(6,42,42,null,null,{kind:'photo',file_id:'image',name:'photo',size:100})).rows[0].id!;
 await createTopic(101);
 const receipt2=(await claim(second)).rows[0].r!;assert.notEqual(receipt.thread_id,receipt2.thread_id);assert.ok(receipt2.attachment);await db.query("select roomlet_finish_chat_delivery($1,'sent',501)",[second]);
 assert.equal((await ingest(7,-1001,22,500,receipt2.thread_id)).rows[0].id,null,'reply from wrong topic rejected');
 assert.equal((await ingest(7,-1002,22,500,receipt.thread_id)).rows[0].id,null);
 assert.equal((await ingest(7,-1001,43,500,receipt.thread_id)).rows[0].id,null,'customer cannot send workshop replies');
 const reply=(await ingest(7,-1001,22,500,receipt.thread_id)).rows[0].id!;assert.ok(reply);assert.equal((await claim(reply)).rows[0].r?.chat_id,42);await db.query("select roomlet_finish_chat_delivery($1,'sent',502)",[reply]);
 await select(42,contexts[0].id,8);
 await db.exec("reset role;update roomlet_private.chat_contexts set expires_at=now()-interval '3 hours';set role service_role");
 const recover=(await ingest(9)).rows[0].id!;assert.ok(recover,'context persists without a two-hour limit');const oldThread=(await claim(recover)).rows[0].r!.thread_id;
 await db.query('select roomlet_recover_chat_delivery($1,$2)',[recover,oldThread]);
 assert.equal((await db.query<{r:boolean}>('select roomlet_recover_chat_delivery($1,$2) r',[recover,oldThread])).rows[0].r,false,'same recovery cannot be applied twice');
 await createTopic(103);assert.equal((await claim(recover)).rows[0].r!.thread_id,103);await db.query("select roomlet_finish_chat_delivery($1,'sent',503)",[recover]);
 assert.equal((await ingest(9)).rows[0].id,recover,'webhook replay preserves message identity after recovery');
 assert.equal((await ingest(10,-1001,22,500,oldThread)).rows[0].id,null,'replaced topic cannot route staff replies');
 await select(42,null,20);assert.equal((await ingest(21)).rows[0].id,null);await select(42,contexts[0].id,5);assert.equal((await ingest(22)).rows[0].id,null,'old callback cannot reopen discussion');
 await user(buyer);assert.equal((await db.query('select id from conversation_messages')).rows.length,0);await assert.rejects(db.query("select roomlet_queue_chat_reply($1,'Spoof',$2)",[contexts[0].id,randomUUID()]),/Permission/);
 await user(owner);const key=randomUUID();const queue=()=>db.query<{id:string}>("select roomlet_queue_chat_reply($1,'Ответ Studio',$2) id",[contexts[0].id,key]);const studio=(await queue()).rows[0].id;assert.equal((await queue()).rows[0].id,studio);
 await service();assert.equal((await claim(studio)).rows[0].r?.chat_id,42);await db.query("select roomlet_finish_chat_delivery($1,'uncertain',null)",[studio]);assert.equal((await claim(studio)).rows[0].r,null);
 await db.exec('reset role');await db.query("update profiles set maker_permissions='{}' where id=$1",[maker]);await service();assert.equal((await ingest(11,-1001,22,500,receipt.thread_id)).rows[0].id,null);
 await db.exec('reset role');assert.equal((await db.query('select * from roomlet_private.chat_notices')).rows.length,0,'chat messages never create event notices');
 await db.query("insert into order_events(order_id,kind) values($1,'payment'),($1,'note')",[orders[0]]);await service();const notice=(await db.query<{n:{id:string;thread_id:number}}> ('select roomlet_claim_notice() n')).rows[0].n;assert.equal(notice.thread_id,2);assert.equal((await db.query<{n:unknown}>('select roomlet_claim_notice() n')).rows[0].n,null);
 await db.query("select roomlet_finish_notice($1,'sent')",[notice.id]);
 await db.exec('reset role');const fresh=(await db.query<{id:string}>("insert into orders(customer_id,currency,total_minor) values($1,'RUB',1) returning id",[buyer])).rows[0].id;const freshContext=(await db.query<{id:string}>('select id from conversations where order_id=$1',[fresh])).rows[0].id;await user(buyer);await assert.rejects(db.query('select roomlet_begin_discussion($1)',[freshContext]),/Permission/);await user(owner);await db.query('select roomlet_begin_discussion($1)',[freshContext]);await service();const pending=(await db.query<{t:{id:string}}> ('select roomlet_claim_topic() t')).rows[0].t;await db.query("select roomlet_finish_topic($1,'uncertain',null)",[pending.id]);assert.equal((await db.query<{t:unknown}>('select roomlet_claim_topic() t')).rows[0].t,null,'uncertain topic is never recreated');
 await db.exec('reset role;set role anon');await assert.rejects(db.query('select * from conversation_messages'),{code:'42501'});await assert.rejects(db.query('select roomlet_claim_topic()'),{code:'42501'});
});

test('closed topics reopen; deleted topics request replacement; uncertain sends never repeat',async()=>{
 for(const description of ['Bad Request: TOPIC_CLOSED','Bad Request: message thread not found']){
  const calls:string[]=[];const transport=(async(url:unknown)=>{calls.push(String(url).split('/').at(-1)!);return calls.length===1?Response.json({ok:false,description},{status:400}):Response.json({ok:true,result:calls.length===2?true:{message_id:7}});}) as typeof fetch;
  const sent=await sendWithTopicRecovery('local',{chat_id:-1001,thread_id:8,text:'Hello'},transport);
  if(description.includes('CLOSED')){assert.deepEqual(calls,['sendMessage','reopenForumTopic','sendMessage']);assert.equal(sent.status,'sent');}
  else{assert.equal(sent.topicError,'missing');assert.equal(calls.length,1);}
 }
 let calls=0;const timeout=(async()=>{calls++;throw Error('timeout');}) as typeof fetch;
 assert.equal((await sendWithTopicRecovery('local',{chat_id:-1001,thread_id:8,text:'Hello'},timeout)).status,'uncertain');assert.equal(calls,1);
 const origin='https://roomlet.example';assert.deepEqual(contextMenu(origin).buttons.map(r=>r.length),[1,2]);assert.equal(discussionButtons(origin,randomUUID()).flat().length,2);
 const id=randomUUID();assert.equal(orderChoices(origin,[{id,kind:'order',title:'RL-00001 · Миниатюра'}])[0][0].text,'RL-00001 · Миниатюра');
 assert.equal(parsePrivateInteraction({update_id:3,callback_query:{id:'cb',data:'order:'+id,from:{id:42,is_bot:false},message:{chat:{id:42,type:'private'},from:{is_bot:true}}}})?.action,'order:'+id);
});
