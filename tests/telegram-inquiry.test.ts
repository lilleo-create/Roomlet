import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {commerceDb} from './helpers/commerce-db.ts';
import {inquiryIdentity} from '../src/lib/telegram/inquiry.ts';
import {contextMenu,discussionButtons,projectMenu,parsePrivateInteraction} from '../src/lib/telegram/routing.ts';
import {parseChatUpdate} from '../src/lib/telegram/communications.ts';

test('project UI stays in Telegram; identity creation respects existing and detached accounts',async()=>{
 const origin='https://roomlet.example';assert.equal(contextMenu(origin).buttons[1][1].callback_data,'project_menu');
 assert.deepEqual(discussionButtons(origin,randomUUID()).map(r=>r.map(b=>b.text)),[['Посмотреть заказ','Другой заказ']]);
 assert.equal(projectMenu(origin).buttons[0][0].callback_data,'project_write');
 assert.ok(projectMenu(origin).buttons[1][0].web_app?.url.endsWith('%2Fcustom'));
 for(const [known,detached,consumed,expected] of [[true,false,false,true],[false,true,true,false],[false,false,false,false],[false,false,true,true]]){
  let created=0;const actual=await inquiryIdentity({known:async()=>known,detached:async()=>detached,consume:async()=>consumed,create:async()=>{created++;return true;}});
  assert.equal(actual,expected);assert.equal(created,!known&&!detached&&consumed?1:0);
 }
 const m={message_id:7,chat:{id:42,type:'private'},from:{id:42,is_bot:false},text:'Ответ',reply_to_message:{message_id:3}};
 assert.equal(parseChatUpdate({update_id:9,message:m})?.replyTo,3);
 assert.equal(parsePrivateInteraction({update_id:9,message:{...m,text:'Привет'}})?.action,null);
 assert.equal(parsePrivateInteraction({update_id:9,message:{...m,text:'/start custom'}})?.action,'project_menu');
});

test('explicit first-message inquiry, attachments, reply restoration and project conversion preserve one history',async t=>{
 const db=await commerceDb();t.after(()=>db.close());const owner=randomUUID(),buyer=randomUUID(),other=randomUUID();
 await db.query('insert into auth.users(id,email_confirmed_at) values($1,now()),($2,now()),($3,now())',[owner,buyer,other]);
 await db.query("update profiles set role=case when id=$1 then 'owner' else 'customer' end,display_name='Анна'",[owner]);
 await db.query("insert into auth.identities(user_id,provider,provider_id) values($1,'custom:roomlet-telegram','tg:42'),($2,'custom:roomlet-telegram','tg:43')",[buyer,other]);
 await db.exec("update workshop_settings set business_settings=jsonb_set(business_settings,'{orders}','{\"custom\":true}'::jsonb)");
 const service=()=>db.exec('reset role;set role service_role');
 const user=async(id:string)=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');};
 const ingest=(update:number,sender=42,reply:number|null=null,attachment:unknown=null,body='Идея миниатюры',message=update)=>db.query<{id:string|null}>('select roomlet_ingest_context_message($1,$2,$2,$3,$4,null,$5,$6::jsonb) id',[update,sender,message,reply,body,attachment?JSON.stringify(attachment):null]);
 await service();await db.query("select roomlet_configure_topics($1,-1001,'Workshop','roomlet_shop_bot',2)",[owner]);
 assert.equal((await ingest(1)).rows[0].id,null);
 await db.query('select roomlet_prepare_project(42,2)');
 assert.equal((await db.query<{n:unknown}>('select roomlet_claim_topic() n')).rows[0].n,null,'button creates no topic');
 await db.exec('reset role');assert.equal((await db.query('select id from custom_requests')).rows.length,0);await service();
 assert.equal((await ingest(3,42,null,null,'/start')).rows[0].id,null,'commands never create inquiries');
 const photo={kind:'photo',file_id:'ref',name:'photo',size:10};const first=(await ingest(4,42,null,photo)).rows[0].id!;assert.ok(first);
 assert.equal((await ingest(4,42,null,photo)).rows[0].id,first);
 assert.equal((await ingest(5,42,null,photo,'Идея миниатюры',4)).rows[0].id,first,'source-message replay also deduplicates');
 const receipt=(await db.query<{r:{starts_project:boolean;update_id:number}}>('select roomlet_chat_receipt($1) r',[first])).rows[0].r;assert.equal(receipt.starts_project,true);assert.equal(receipt.update_id,4);
 await db.exec('reset role');const project=(await db.query<{id:string;public_number:string;origin:string}>('select id,public_number,origin from custom_requests')).rows[0];assert.equal(project.public_number,'RP-00001');assert.equal(project.origin,'telegram');
 const c=(await db.query<{id:string}>('select id from conversations where project_id=$1',[project.id])).rows[0].id;assert.equal((await db.query('select id from custom_requests')).rows.length,1);await service();
 const topic=(await db.query<{r:{id:string;title:string}}>('select roomlet_claim_topic() r')).rows[0].r;assert.equal(topic.title,'RP-00001 · Анна');await db.query("select roomlet_finish_topic($1,'ready',8)",[topic.id]);
 await db.query('select roomlet_claim_chat_delivery($1)',[first]);await db.query("select roomlet_finish_chat_delivery($1,'sent',500)",[first]);
 await user(owner);const reply=(await db.query<{id:string}>("select roomlet_queue_chat_reply($1,'Расскажите подробнее',$2) id",[c,randomUUID()])).rows[0].id;await service();await db.query('select roomlet_claim_chat_delivery($1)',[reply]);await db.query("select roomlet_finish_chat_delivery($1,'sent',501)",[reply]);
 // /start resets only selection. Reply to a delivered message can restore it later.
 await db.query('select roomlet_select_context(42,null,6)');assert.equal((await ingest(7)).rows[0].id,null);
 const resumed=(await ingest(8,42,501)).rows[0].id;assert.ok(resumed);
 assert.equal((await ingest(9,43,501)).rows[0].id,null,'another identity cannot claim the replied conversation');
 assert.equal((await ingest(10,42,999)).rows[0].id,null,'unknown reply does not fall back to another selected order');
 await db.query('select roomlet_prepare_project(42,11)');await db.query('select roomlet_select_context(42,null,12)');assert.equal((await ingest(13)).rows[0].id,null,'back cancels pending intent, not history');
 // Existing project offer/accept/convert flow; a Telegram contact needs no invented phone/email.
 const date=(await db.query<{d:string}>("select to_char(current_date+30,'YYYY-MM-DD') d")).rows[0].d;
 const action=(name:string,version:number,data:unknown={})=>db.query<{id:string}>('select roomlet_custom_action($1,$2,$3,$4::jsonb,$5) id',[project.id,name,version,JSON.stringify(data),randomUUID()]);
 await user(owner);await action('offer',0,{price_minor:10000,ready_date:date,planned_minutes:60,note:'Согласованные детали',sketches:[]});await user(buyer);await action('accept',1);
 await user(owner);await assert.rejects(action('convert',1,{delivery:{method:'pickup',address:'',comment:''}}),/Sales are closed/);
 await db.exec('reset role;update workshop_settings set commerce_released=true');await user(owner);
 const order=(await action('convert',1,{delivery:{method:'pickup',address:'',comment:''}})).rows[0].id;
 await db.exec('reset role');await db.query("update orders set status='delivered' where id=$1",[order]);const after=(await db.query<{id:string;order_id:string}>('select id,order_id from conversations where project_id=$1',[project.id])).rows[0];assert.equal(after.id,c);assert.equal(after.order_id,order);
 assert.equal((await db.query<{thread_id:number}>('select thread_id from roomlet_private.telegram_topics where conversation_id=$1',[c])).rows[0].thread_id,8);
 await service();assert.ok((await ingest(14,42,501)).rows[0].id,'completed order remains discussable');
 await db.exec('reset role');assert.equal((await db.query('select id from custom_requests')).rows.length,1);assert.equal((await db.query('select id from conversation_messages where conversation_id=$1',[c])).rows.length,4);
});
