import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {commerceDb} from './helpers/commerce-db.ts';
import {miniAppButton,miniDestination,miniStartPath,normalizeNoticeNavigation} from '../src/lib/telegram/navigation.ts';
import {parsePrivateInteraction} from '../src/lib/telegram/routing.ts';

test('Mini App routes round-trip through DM and group buttons, never treating navigation as authorization',()=>{
 const id=randomUUID(),origin='https://roomlet.example';
 for(const path of ['/catalog','/profile','/profile/settings','/profile/orders/'+id,'/profile/projects?project='+id,'/studio/orders/'+id,'/studio/projects#project-'+id]){
  const dm=miniAppButton('Открыть',path,origin,42)!;assert.equal(new URL(dm.web_app!.url).searchParams.get('next'),path);
  const group=miniAppButton('Открыть',path,origin,-1001)!;assert.equal(group.web_app,undefined);
  const parameter=new URL(group.url!).searchParams.get('startapp')!;assert.ok(parameter.length<=64);assert.equal(miniStartPath(parameter),path);
  assert.equal(miniDestination(path),path);
 }
 for(const bad of ['//evil.example','/api/telegram/session','/profile?next=https://evil.example','/studio/settings','/profile/orders/'+id+'/../../api'])assert.equal(miniAppButton('x',bad,origin,42),null);
 for(const bad of ['__proto__','toString','constructor','https://evil.example','order_bad'])assert.equal(miniStartPath(bad),null);
 const external={chat_id:42,text:'Оплата',reply_markup:{inline_keyboard:[[{text:'Оплатить',url:'https://yoomoney.ru/checkout/example'}]]}};
 assert.deepEqual(normalizeNoticeNavigation(external,origin),external);
 const callback={update_id:100,callback_query:{id:'test',data:'agree:a:'+id,from:{id:42,is_bot:false},message:{message_id:7,chat:{id:42,type:'private'},from:{is_bot:true}}}};
 assert.equal(parsePrivateInteraction(callback)?.messageId,7);
 assert.equal(parsePrivateInteraction({...callback,callback_query:{...callback.callback_query,message:{...callback.callback_query.message,chat:{id:-1001,type:'supergroup'}}}}),null);
 assert.equal(parsePrivateInteraction({...callback,callback_query:{...callback.callback_query,from:{id:43,is_bot:false}}}),null);
});

test('native agreement binds linked buyer, actual message and current version; duplicates do not mutate twice',async t=>{
 const db=await commerceDb();t.after(()=>db.close());const owner=randomUUID(),other=randomUUID();
 await db.query('insert into auth.users(id,email_confirmed_at) values($1,now()),($2,now())',[owner,other]);
 await db.query("update profiles set role='owner' where id=$1",[owner]);
 await db.query("insert into auth.identities(user_id,provider,provider_id) values($1,'custom:roomlet-telegram','tg:42'),($2,'custom:roomlet-telegram','tg:43')",[owner,other]);
 await db.query("select roomlet_configure_chat($1,-1001,'Workshop','roomlet_shop_bot',true)",[owner]);
 async function role(name:string,actor=owner){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[actor]);await db.exec('set role '+name);}
 await role('authenticated');
 const project=(await db.query<{id:string}>('select roomlet_payment_project_fixture($1) id',[randomUUID()])).rows[0].id;
 const offer=async(version:number)=>db.query("select roomlet_custom_action($1,'offer',$2,jsonb_build_object('deposit_percent',50,'price_minor',590000,'ready_date',(current_date+10)::text,'planned_minutes',60,'note','Подтверждённая версия','sketches','[]'::jsonb),$3)",[project,version,randomUUID()]);
 const callback=async(notice:string,action='accept',sender=42,message=7,update=100)=>(await db.query<{r:{state:string;id?:string}}>('select roomlet_telegram_agreement($1,$2,$3,$4,$5) r',[sender,notice,action,update,message])).rows[0].r;
 async function receipt(){await role('service_role');const n=(await db.query<{n:{id:string;proposal_payload:{notice_id:string;version:number}}}>('select roomlet_claim_notice() n')).rows[0].n;assert.ok(n?.proposal_payload);await db.query('select roomlet_save_agreement_receipt($1,42,7)',[n.id]);await db.query("select roomlet_finish_notice($1,'sent')",[n.id]);return n;}
 await offer(0);const first=await receipt();assert.equal(first.proposal_payload.notice_id,first.id);assert.equal(first.proposal_payload.version,1);
 assert.equal((await callback(first.id,'accept',43)).state,'unavailable');
 assert.equal((await callback(first.id,'accept',42,99)).state,'unavailable');
 assert.equal((await callback(first.id,'accept',44)).state,'unavailable');
 const changes=await callback(first.id,'changes');assert.equal(changes.state,'changes');assert.ok(changes.id);
 await db.exec('reset role');await db.exec('update roomlet_private.chat_config set enabled=false');await role('service_role');assert.equal((await callback(first.id)).state,'unavailable');await db.exec('reset role;update roomlet_private.chat_config set enabled=true');
 await db.exec('reset role');assert.equal((await db.query('select * from conversation_messages')).rows.length,0);assert.equal((await db.query('select * from roomlet_private.telegram_topics where conversation_id is not null')).rows.length,0);
 await db.query('update auth.users set banned_until=now()+interval \'1 hour\' where id=$1',[owner]);await role('service_role');assert.equal((await callback(first.id)).state,'unavailable');
 await db.exec('reset role');await db.query('update auth.users set banned_until=null where id=$1',[owner]);
 await role('authenticated');await offer(1);await role('service_role');assert.equal((await callback(first.id)).state,'stale');
 // The next offer receives its own Telegram message, not a forged callback message number.
 const second=(await db.query<{n:{id:string}}>('select roomlet_claim_notice() n')).rows[0].n;
 await db.query('select roomlet_save_agreement_receipt($1,42,8)',[second.id]);await db.query("select roomlet_finish_notice($1,'sent')",[second.id]);
 await role('authenticated');await assert.rejects(callback(second.id,'accept',42,8),{code:'42501'});await assert.rejects(db.query('select roomlet_private.claim_notice()'),{code:'42501'});await role('anon');await assert.rejects(callback(second.id,'accept',42,8),{code:'42501'});
 await role('service_role',other);assert.equal((await callback(second.id,'accept',42,8)).state,'accepted');
 assert.equal((await db.query<{id:string}>("select current_setting('request.jwt.claim.sub') id")).rows[0].id,other);
 assert.equal((await callback(second.id,'accept',42,8,102)).state,'accepted');
 await db.exec('reset role');assert.equal((await db.query('select * from custom_proposals where request_id=$1 and accepted_at is not null',[project])).rows.length,1);
 assert.equal((await db.query("select * from roomlet_private.chat_notices where project_id=$1 and (event_key like 'agreement-accepted:%' or body='Условия проекта согласованы')",[project])).rows.length,1);
 assert.equal((await db.query('select * from roomlet_private.calendar_receipts where request_id=$1',[second.id])).rows.length,1);
 // Existing disconnect protection cannot be bypassed by claiming a fabricated login session.
 await role('authenticated');await offer(2);await role('service_role');let third:{id:string}|null=null;
 for(let i=0;i<5;i++){const n=(await db.query<{n:{id:string;proposal_payload?:unknown}|null}>('select roomlet_claim_notice() n')).rows[0].n;if(n?.proposal_payload){third=n;break;}if(!n)break;await db.query("select roomlet_finish_notice($1,'sent')",[n.id]);}
 assert.ok(third);await db.query('select roomlet_save_agreement_receipt($1,42,9)',[third.id]);await db.query("select roomlet_finish_notice($1,'sent')",[third.id]);
 await db.exec('reset role');await db.query("insert into roomlet_private.identity_disconnects(identity_id,user_id,provider,provider_id,retained_identity,proof_session,expires_at,consumed_at) values($1,$2,'email','old',$3,$4,now(),now())",[randomUUID(),owner,randomUUID(),randomUUID()]);
 await role('service_role',other);assert.equal((await callback(third.id,'accept',42,9)).state,'unavailable');assert.equal((await db.query<{id:string}>("select current_setting('request.jwt.claim.sub') id")).rows[0].id,other);
});

test('delivery acceptance shares web and native guard, preserves product terms, and safely retires original keyboards',async t=>{
 const db=await commerceDb();t.after(()=>db.close());const owner=randomUUID(),other=randomUUID();
 await db.query('insert into auth.users(id,email_confirmed_at) values($1,now()),($2,now())',[owner,other]);await db.query("update profiles set role='owner' where id=$1",[owner]);
 await db.query("insert into auth.identities(user_id,provider,provider_id) values($1,'custom:roomlet-telegram','tg:42')",[owner]);await db.query("select roomlet_configure_chat($1,-1001,'Workshop','roomlet_shop_bot',true)",[owner]);
 async function user(id=owner){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');}
 await user();const id=(await db.query<{id:string}>("select roomlet_payment_fixture('ready',$1) id",[randomUUID()])).rows[0].id;
 await db.query('select roomlet_payment_delivery($1,70000)',[id]);await db.query('select roomlet_payment_delivery($1,70000)',[id]);
 const row=(await db.query<{delivery_proposal_version:number;terms_version:number}>('select delivery_proposal_version,terms_version from orders where id=$1',[id])).rows[0];assert.equal(row.delivery_proposal_version,1);assert.equal(row.terms_version,1);
 await assert.rejects(db.query("select roomlet_payment_reserve($1,'receipt','delivery',null,null,$2)",[id,randomUUID()]),/Delivery acceptance/);
 await user(other);await assert.rejects(db.query('select roomlet_delivery_accept($1,1,$2)',[id,randomUUID()]),{code:'42501'});
 await db.exec('reset role;set role service_role');const n=(await db.query<{n:{id:string;proposal_payload:{kind:string}}}>('select roomlet_claim_notice() n')).rows[0].n;assert.equal(n.proposal_payload.kind,'delivery');await db.query('select roomlet_save_agreement_receipt($1,42,20)',[n.id]);await db.query("select roomlet_finish_notice($1,'sent')",[n.id]);
 await user();const key=randomUUID();await db.query('select roomlet_delivery_accept($1,1,$2)',[id,key]);await db.query('select roomlet_delivery_accept($1,1,$2)',[id,key]);
 await db.exec('reset role;set role service_role');const e=(await db.query<{e:{notice_id:string;lease:string;text:string}}> ('select roomlet_claim_agreement_edit() e')).rows[0].e;assert.equal(e.notice_id,n.id);assert.match(e.text,/доставки подтверждена/);
 await db.query('select roomlet_finish_agreement_edit($1,$2,true,false,60)',[e.notice_id,e.lease]);await db.query('select roomlet_finish_agreement_edit($1,$2,false,false,60)',[e.notice_id,randomUUID()]);assert.equal((await db.query<{e:unknown}>('select roomlet_claim_agreement_edit() e')).rows[0].e,null);
 await user();await db.query('select roomlet_payment_delivery($1,80000)',[id]);
 await assert.rejects(db.query('select roomlet_delivery_accept($1,1,$2)',[id,randomUUID()]),/Proposal changed/);
 await db.exec('reset role;set role service_role');const native=(await db.query<{n:{id:string}}> ('select roomlet_claim_notice() n')).rows[0].n;
 await db.query('select roomlet_save_agreement_receipt($1,42,21)',[native.id]);await db.query("select roomlet_finish_notice($1,'sent')",[native.id]);
 assert.equal((await db.query<{r:{state:string}}>("select roomlet_telegram_agreement(42,$1,'accept',300,21) r",[native.id])).rows[0].r.state,'accepted');
 await user();await db.query("select roomlet_payment_reserve($1,'receipt','delivery',null,null,$2)",[id,randomUUID()]);
 assert.equal((await db.query<{v:number}>('select terms_version v from orders where id=$1',[id])).rows[0].v,1);
});

test('order callbacks use the existing proposal mutation and never confirm an expired offer',async t=>{
 const db=await commerceDb();t.after(()=>db.close());const owner=randomUUID();
 await db.query('insert into auth.users(id,email_confirmed_at) values($1,now())',[owner]);await db.query("update profiles set role='owner' where id=$1",[owner]);
 await db.query("insert into auth.identities(user_id,provider,provider_id) values($1,'custom:roomlet-telegram','tg:42')",[owner]);await db.query("select roomlet_configure_chat($1,-1001,'Workshop','roomlet_shop_bot',true)",[owner]);
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);await db.exec('set role authenticated');
 const id=(await db.query<{id:string}>("select roomlet_payment_fixture('made_to_order',$1) id",[randomUUID()])).rows[0].id;
 await db.exec('reset role');await db.query("update orders set workflow_kind='made',proposal_state='discussion' where id=$1",[id]);await db.exec('set role authenticated');
 await db.query("select roomlet_order_proposal($1,'offer',0,jsonb_build_object('deposit_percent',25,'price_minor',600000,'ready_date',(current_date+10)::text,'note','Сделать витрину шире','sketches','[]'::jsonb),$2)",[id,randomUUID()]);
 await db.exec('reset role;set role service_role');const n=(await db.query<{n:{id:string}}> ('select roomlet_claim_notice() n')).rows[0].n;await db.query('select roomlet_save_agreement_receipt($1,42,30)',[n.id]);await db.query("select roomlet_finish_notice($1,'sent')",[n.id]);
 await db.exec('reset role');await db.query('update custom_proposals set ready_date=current_date-1 where order_id=$1',[id]);await db.exec('set role service_role');
 assert.equal((await db.query<{r:{state:string}}>("select roomlet_telegram_agreement(42,$1,'accept',400,30) r",[n.id])).rows[0].r.state,'stale');
 await db.exec('reset role');await db.query('update custom_proposals set ready_date=current_date+10 where order_id=$1',[id]);await db.exec('set role service_role');
 assert.equal((await db.query<{r:{state:string}}>("select roomlet_telegram_agreement(42,$1,'accept',401,30) r",[n.id])).rows[0].r.state,'accepted');
 await db.exec('reset role');const o=(await db.query<{total_minor:number;deposit_minor:number;proposal_state:string;terms_version:number}>('select * from orders where id=$1',[id])).rows[0];assert.equal(o.proposal_state,'accepted');assert.equal(Number(o.total_minor),600000);assert.equal(Number(o.deposit_minor),150000);assert.equal(o.terms_version,2);
 assert.equal((await db.query("select * from order_events where order_id=$1 and kind='terms_accepted'",[id])).rows.length,1);
});
