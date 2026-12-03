import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {commerceDb} from './helpers/commerce-db.ts';
import {measuredFetch,traceTelegram} from '../src/lib/telegram/telemetry.ts';
import {chatDeliveryPayload,parseChatUpdate,sendTelegramPayload} from '../src/lib/telegram/communications.ts';

test('natural dialogue preserves context, author changes, ordering, failed receipts and Reply identifiers',async t=>{
 const db=await commerceDb();t.after(()=>db.close());const owner=randomUUID(),maker=randomUUID(),buyer=randomUUID(),other=randomUUID();
 for(const id of [owner,maker,buyer,other])await db.query('insert into auth.users(id,email_confirmed_at) values($1,now())',[id]);
 await db.query("update profiles set role=case when id=$1 then 'owner' when id=$2 then 'maker' else 'customer' end,display_name=case when id=$1 then 'Ксения' else 'Анна' end,maker_permissions=array['customers']",[owner,maker]);
 await db.query("insert into auth.identities(user_id,provider,provider_id) values($1,'custom:roomlet-telegram','tg:42')",[buyer]);
 for(let i=0;i<2;i++)await db.query("insert into orders(customer_id,total_minor,currency) values($1,10000,'RUB')",[buyer]);
 const [a,b]=(await db.query<{id:string}>('select id from conversations order by context_title')).rows.map(r=>r.id);
 const service=()=>db.exec('reset role;set role service_role');
 const user=async(id:string)=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');};
 await service();await db.query("select roomlet_configure_topics($1,-1001,'Workshop','roomlet_shop_bot',2)",[owner]);
 await db.query('select roomlet_select_context(42,$1,1)',[a]);await db.query('select roomlet_note_chat_context(42,$1,1)',[a]);
 type Payload={text:string;show_context:boolean;needs_context:boolean;context_title:string};
 const queue=async(cid=a,who=owner,body='Обычный ответ')=>{await user(who);const r=await db.query<{id:string}>('select roomlet_queue_chat_reply($1,$2,$3) id',[cid,body,randomUUID()]);await service();return r.rows[0].id;};
 const claim=async(id:string)=>(await db.query<{p:Payload|null}>('select roomlet_claim_chat_delivery($1) p',[id])).rows[0].p;
 const finish=(id:string,status='sent',message:number|null=100)=>db.query('select roomlet_finish_chat_delivery($1,$2,$3)',[id,status,message]);
 let id=await queue();let p=await claim(id);assert.equal(p?.text,'Обычный ответ');assert.equal(p?.show_context,false);
 const next=await queue();assert.equal(await claim(next),null,'same customer has only one in-flight delivery');await finish(id);
 p=await claim(next);assert.equal(p?.text,'Обычный ответ');await finish(next,'sent',101);
 id=await queue(a,maker);assert.equal((await claim(id))?.text,'Обычный ответ');await finish(id,'sent',102);
 await db.query('select roomlet_select_context(42,$1,2)',[b]);await db.query('select roomlet_note_chat_context(42,$1,2)',[b]);
 id=await queue(a,maker);p=await claim(id);assert.equal(p!.text,'Обычный ответ');assert.match(p!.context_title,/RL-00001/);assert.equal(p!.show_context,true);assert.equal(p?.needs_context,true);await finish(id,'sent',103);
 id=await queue(a,maker);assert.equal((await claim(id))?.text,'Обычный ответ');await finish(id,'sent',104);
 // Failed sends never advance displayed context/author; retry reuses the same UUID and body.
 id=await queue(b,owner);assert.equal((await claim(id))!.text,'Обычный ответ');await finish(id,'failed',null);
 await user(other);await assert.rejects(db.query('select roomlet_retry_chat($1)',[id]),/permission|required|access/i);await user(owner);await db.query('select roomlet_retry_chat($1)',[id]);await service();assert.equal((await claim(id))!.text,'Обычный ответ');await finish(id,'uncertain',null);
 await user(owner);await assert.rejects(db.query('select roomlet_retry_chat($1)',[id]),/Retry unavailable/);await service();
 id=await queue(a,maker);assert.equal((await claim(id))!.text,'Обычный ответ');await finish(id,'sent',105);
 // A newer selected context must not be overwritten by a late delivery receipt.
 id=await queue(a,maker);await claim(id);await db.query('select roomlet_select_context(42,$1,3)',[b]);await db.query('select roomlet_note_chat_context(42,$1,3)',[b]);await finish(id,'sent',106);
 id=await queue(b,maker);assert.equal((await claim(id))?.text,'Обычный ответ');await finish(id,'sent',107);
 const stranded=await queue(b,maker);await claim(stranded);await db.exec('reset role');await db.query("update conversation_messages set claimed_at=clock_timestamp()-interval '1 minute' where id=$1",[stranded]);await service();
 id=await queue(b,maker);assert.equal((await claim(id))!.text,'Обычный ответ');await finish(id,'sent',108);
 await user(owner);await assert.rejects(db.query('select roomlet_retry_chat($1)',[stranded]),/Retry unavailable/);await service();
 const photoId=await queue(b,maker,'Вложение');await db.exec('reset role');
 await db.query(`update conversation_messages set attachment='{"kind":"photo","file_id":"photo-reference","has_caption":false}'::jsonb where id=$1`,[photoId]);await service();
 assert.equal((await claim(photoId))?.text,'');await finish(photoId,'sent',109);
 await db.exec('reset role');const stored=(await db.query<{body:string;actor_id:string}>('select body,actor_id from conversation_messages where id=$1',[photoId])).rows[0];assert.equal(stored.body,'Вложение');assert.equal(stored.actor_id,maker);await service();
 await db.query('select roomlet_select_context(42,null,4)');await db.query('select roomlet_note_chat_context(42,null,4)');
 const received=(await db.query<{r:{id:string;payload:unknown;needs_topic:boolean}}> ("select roomlet_receive_chat(5,42,42,5,105,null,'Продолжим',null) r")).rows[0].r;assert.ok(received.id);assert.equal(received.needs_topic,true);
 assert.equal((await db.query<{r:{id:string}}>("select roomlet_receive_chat(5,42,42,5,105,null,'Продолжим',null) r")).rows[0].r.id,received.id);
 await db.exec('reset role');assert.equal((await db.query<{body:string}>('select body from conversation_messages where id=$1',[id])).rows[0].body,'Обычный ответ');
 const priv=(await db.query<{allowed:boolean}>("select has_function_privilege('authenticated','public.roomlet_receive_chat(bigint,bigint,bigint,bigint,bigint,bigint,text,jsonb)','execute') allowed")).rows[0];assert.equal(priv.allowed,false);
});

test('request timings contain operation names and durations, never message payloads or credentials',async()=>{
 let output='';await traceTelegram('menu',undefined,async()=>{
  await measuredFetch('supabase:roomlet_chat_status','https://example.test/SECRET',{headers:{authorization:'SECRET'},body:'PRIVATE'},async()=>Response.json({ok:true}));
 },s=>{output=s;});const log=JSON.parse(output);assert.equal(log.samples.length,1);assert.equal(log.action,'menu');assert.ok(log.total_ms>=0);assert.doesNotMatch(output,/SECRET|PRIVATE|example.test/);
});

test('master text and files stay plain; another discussion is identified only by its navigation button',async()=>{
 const plain={chat_id:42,text:'Да, конечно.\nПришлите пример.',conversation_id:'context-id',context_title:'RL-00001 · Миниатюра',show_context:false};
 assert.equal(chatDeliveryPayload(plain).reply_markup,undefined);
 const other=chatDeliveryPayload({...plain,show_context:true});assert.equal(other.text,plain.text);
 assert.deepEqual(other.reply_markup,{inline_keyboard:[[{text:plain.context_title,callback_data:'context:context-id'}]]});
 assert.equal(chatDeliveryPayload({...plain,chat_id:-1001,show_context:true}).reply_markup,undefined,'group format is not changed');
 const parsed=parseChatUpdate({update_id:7,message:{message_id:7,message_thread_id:8,chat:{id:-1001,type:'supergroup'},from:{id:5,is_bot:false},reply_to_message:{message_id:6},photo:[{file_id:'photo-reference'}]}})!;
 assert.equal(parsed.attachment?.has_caption,false);
 const sent:Record<string,unknown>[]=[];const transport:typeof fetch=async(_url,init)=>{sent.push(JSON.parse(String(init?.body)));return Response.json({ok:true,result:{message_id:10}});};
 await sendTelegramPayload('local',chatDeliveryPayload({...plain,text:'',attachment:parsed.attachment}),transport);
 assert.equal(sent[0].photo,'photo-reference');assert.equal('caption' in sent[0],false);assert.equal('reply_markup' in sent[0],false);
 await sendTelegramPayload('local',chatDeliveryPayload({...plain,text:'Вложение',attachment:{...parsed.attachment!,has_caption:true}}),transport);
 assert.equal(sent[1].caption,'Вложение','a real caption must not be stripped');
});
