import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {commerceDb} from './helpers/commerce-db.ts';

test('Calendar: shared capacity, atomic appointments and production holds',async t=>{
 const db=await commerceDb();t.after(()=>db.close());
 assert.equal((await db.query<{mode:string}>("select provolatile as mode from pg_proc where oid='public.roomlet_calendar_people()'::regprocedure")).rows[0].mode,'v','PostgREST must use a writable transaction for the permission row lock');
 const owner=randomUUID(),admin=randomUUID(),buyer=randomUUID(),other=randomUUID(),maker=randomUUID();
 await db.query('insert into auth.users(id,email_confirmed_at) values ($1,now()),($2,now()),($3,now()),($4,now()),($5,now())',[owner,admin,buyer,other,maker]);
 await db.query("update profiles set role=case when id=$1 then 'owner' when id=$2 then 'admin' when id=$3 then 'maker' else 'customer' end",[owner,admin,maker]);
 await db.exec("update workshop_settings set timezone='Europe/Moscow',buffer_minutes=60;update working_hours set minutes=360;");
 const tomorrow=(await db.query<{day:string}>("select to_char((now() at time zone 'Europe/Moscow')::date+2,'YYYY-MM-DD') as day")).rows[0].day;
 async function user(id:string){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');}
 const config={enabled:true,maker_id:maker,duration:30,daily_limit:4,min_lead_minutes:0,windows:Array.from({length:7},(_,i)=>({weekday:i+1,start:'10:00',end:'16:00'})),pickup_windows:Array.from({length:7},(_,i)=>({weekday:i+1,start:'10:00',end:'16:00'}))};
 await user(owner);
 await db.query('select roomlet_save_booking_settings($1::jsonb)',[JSON.stringify(config)]);
 const day=async()=> (await db.query<{value:{free:number;appointments:number;held:number;confirmed:number;overload:number}}>('select roomlet_calendar_day($1::date,$2) value',[tomorrow,maker])).rows[0].value;
 await t.test('six hours minus buffer is five hours, customer sees only free slots',async()=>{
  assert.equal((await day()).free,300);
  await user(buyer);const slots=(await db.query<{value:{starts_at:string}[]}>('select roomlet_booking_slots($1::date,$2,$3) value',[tomorrow,'consultation',null])).rows[0].value;
  assert.ok(slots.length);assert.deepEqual(Object.keys(slots[0]).sort(),['ends_at','starts_at']);
 });
 let appointment='';
 await t.test('one slot is booked once, retry idempotent, competing customer rejected',async()=>{
  const slots=(await db.query<{value:{starts_at:string}[]}>('select roomlet_booking_slots($1::date,$2,$3) value',[tomorrow,'consultation',null])).rows[0].value;
  const key=randomUUID(),payload={kind:'consultation',starts_at:slots[0].starts_at,topic:'Обсудить миниатюру',contact:'@verified_contact'};
  const book=()=>db.query<{id:string}>('select roomlet_book_appointment($1,$2::jsonb) id',[key,JSON.stringify(payload)]);
  appointment=(await book()).rows[0].id;assert.equal((await book()).rows[0].id,appointment);
  await user(other);await assert.rejects(db.query('select roomlet_book_appointment($1,$2::jsonb)',[randomUUID(),JSON.stringify(payload)]),/Slot unavailable/);
  assert.equal((await db.query('select id from workshop_appointments')).rows.length,0);
  await assert.rejects(db.query('select roomlet_calendar_day($1::date,$2)',[tomorrow,maker]),{code:'42501'});
  await user(admin);assert.equal((await day()).free,270);
  await db.query('select roomlet_save_booking_settings($1::jsonb)',[JSON.stringify({...config,enabled:false})]);
  assert.equal((await db.query<{value:unknown[]}>('select roomlet_booking_slots($1::date,$2,$3) value',[tomorrow,'consultation',null])).rows[0].value.length,0);
  await db.query('select roomlet_save_booking_settings($1::jsonb)',[JSON.stringify(config)]);
  const ownSlots=(await db.query<{value:{starts_at:string}[]}>('select roomlet_move_slots($1,$2::date) value',[appointment,tomorrow])).rows[0].value;
  assert.ok(ownSlots.some(s=>new Date(s.starts_at).getTime()===new Date(payload.starts_at).getTime()),'own interval remains available for atomic moves');
  await db.exec('reset role');const j=randomUUID();await db.query("insert into production_jobs(id,assigned_to,stage,planned_minutes) values($1,$2,'assembly',300)",[j,maker]);
  await db.query("insert into production_allocations(job_id,maker_id,work_date,minutes,state) values($1,$2,$3,300,'confirmed')",[j,maker,tomorrow]);await user(admin);
  assert.equal((await day()).overload,30);assert.equal((await day()).free,0);
  assert.equal((await db.query<{value:unknown[]}>('select roomlet_booking_slots($1::date,$2,$3) value',[tomorrow,'consultation',null])).rows[0].value.length,0);
  await db.exec('reset role');await db.query("update production_allocations set state='released' where job_id=$1",[j]);await user(admin);
 });
 await t.test('past appointment cannot be moved out of historical workload',async()=>{
  await db.exec('reset role');const past=randomUUID();await db.query("insert into workshop_appointments(id,customer_id,maker_id,kind,topic,starts_at,ends_at,timezone) values($1,$2,$3,'consultation','Прошедшая запись',now()-interval '2 hours',now()-interval '90 minutes','Europe/Moscow')",[past,buyer,maker]);
  await user(buyer);const slots=(await db.query<{value:{starts_at:string}[]}>('select roomlet_booking_slots($1::date,$2,$3) value',[tomorrow,'consultation',null])).rows[0].value;
  await assert.rejects(db.query('select roomlet_appointment_action($1,$2,$3::jsonb,$4)',[past,'move',JSON.stringify({starts_at:slots[slots.length-1].starts_at}),randomUUID()]),/Appointment has started/);
  assert.equal((await db.query<{past:boolean}>('select starts_at<now() as past from workshop_appointments where id=$1',[past])).rows[0].past,true);
 });
 await t.test('failed move keeps original appointment, customer cannot finish another appointment',async()=>{
  await user(other);await assert.rejects(db.query('select roomlet_appointment_action($1,$2,$3::jsonb,$4)',[appointment,'cancel','{}',randomUUID()]),{code:'42501'});
  await user(buyer);await assert.rejects(db.query('select roomlet_appointment_action($1,$2,$3::jsonb,$4)',[appointment,'move',JSON.stringify({starts_at:tomorrow+'T01:00:00Z'}),randomUUID()]),/Slot unavailable/);
  assert.equal((await db.query<{status:string}>('select status from workshop_appointments where id=$1',[appointment])).rows[0].status,'confirmed');
  await db.query('select roomlet_appointment_action($1,$2,$3::jsonb,$4)',[appointment,'cancel','{}',randomUUID()]);
  await user(owner);assert.equal((await day()).free,300);
 });
});


test('Production: 12h allocation, expiry, paid protection and rollback',async t=>{
 const db=await commerceDb();t.after(()=>db.close());await db.exec("set time zone 'Europe/Moscow'");const owner=randomUUID(),maker=randomUUID(),buyer=randomUUID(),order=randomUUID(),item=randomUUID();
 await db.query('insert into auth.users(id,email_confirmed_at) values($1,now()),($2,now()),($3,now())',[owner,maker,buyer]);
 await db.query("update profiles set role=case when id=$1 then 'owner' when id=$2 then 'maker' else 'customer' end",[owner,maker]);
 await db.exec("update workshop_settings set timezone='Europe/Moscow',buffer_minutes=60;update working_hours set minutes=360");
 await db.query("insert into orders(id,customer_id,status,total_minor,currency,deposit_minor,terms) values($1,$2,'confirmed',10000,'RUB',5000,'{\"timezone\":\"Europe/Moscow\"}')",[order,buyer]);
 await db.query("insert into order_items(id,order_id,title_snapshot,kind,quantity,unit_price_minor) values($1,$2,'Проект','custom',1,10000)",[item,order]);
 const start=(await db.query<{d:string}>("select to_char(current_date+2,'YYYY-MM-DD') d")).rows[0].d;
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);await db.exec('set role authenticated');
 const proposal=(await db.query<{p:{day:string;minutes:number}[]}>('select roomlet_production_proposal($1,$2::date,$3,$4) p',[maker,start,720,null])).rows[0].p;
 assert.deepEqual(proposal.map(x=>x.minutes),[300,300,120]);
 const save=async(allocations=proposal,key=randomUUID())=>(await db.query<{id:string}>('select roomlet_plan_production($1,$2,$3,$4::jsonb,$5) id',[item,maker,720,JSON.stringify(allocations),key])).rows[0].id;
 const key=randomUUID(),job=await save(proposal,key);assert.equal(await save(proposal,key),job);
 assert.equal((await db.query<{v:number}>('select (roomlet_calendar_day($1::date,$2)->>\'free\')::int v',[start,maker])).rows[0].v,0);
 await assert.rejects(save([{day:start,minutes:721}]),/Allocation total/);
 await db.exec('reset role');await db.query("update production_allocations set expires_at=now()-interval '1 minute' where job_id=$1",[job]);await db.exec('set role authenticated');
 assert.equal((await db.query<{v:number}>('select (roomlet_calendar_day($1::date,$2)->>\'free\')::int v',[start,maker])).rows[0].v,300);
 await db.query('select roomlet_refresh_calendar()');
 assert.equal((await db.query<{state:string}>('select state from production_allocations where job_id=$1',[job])).rows[0].state,'released');
 await save();await db.query("select roomlet_order_action($1,'confirm',jsonb_build_object('ready_date',current_date+10,'handover_date',current_date+12),$2)",[order,randomUUID()]);
 await db.query('select roomlet_order_action($1,$2,$3::jsonb,$4)',[order,'payment',JSON.stringify({purpose:'product',kind:'receipt',amount_minor:5000}),randomUUID()]);
 assert.ok((await db.query<{state:string}>("select state from production_allocations where job_id=$1 and state<>'released'",[job])).rows.every(x=>x.state==='confirmed'));
 await assert.rejects(db.query("select roomlet_order_action($1,'ready','{}',$2)",[order,randomUUID()]),/Start manufacture/);
 await db.query("select roomlet_order_action($1,'start','{}',$2)",[order,randomUUID()]);
 assert.equal((await db.query<{status:string}>('select status from orders where id=$1',[order])).rows[0].status,'in_progress');
 await db.exec('reset role');await db.query("update production_allocations set expires_at=now()-interval '1 day' where job_id=$1",[job]);await db.exec('set role authenticated');
 await db.query('select roomlet_refresh_calendar()');assert.equal((await db.query<{v:number}>('select (roomlet_calendar_day($1::date,$2)->>\'free\')::int v',[start,maker])).rows[0].v,0);
 await assert.rejects(db.query('insert into blocked_periods(start_date,end_date) values($1::date,$1::date)',[start]),/scheduled|Production|Calendar/i);
  await db.exec('reset role');const worked=(await db.query<{id:string}>("update production_allocations set work_date=current_date where job_id=$1 and state='confirmed' and work_date=$2 returning id",[job,start])).rows[0].id;await db.exec('set role authenticated');
 await db.query('select roomlet_record_production($1,60,$2)',[worked,randomUUID()]);
 const move=(await db.query<{p:{day:string;minutes:number}[]}>('select roomlet_production_proposal($1,current_date,660,$2) p',[maker,job])).rows[0].p;
 assert.equal(move[0].minutes,240,'proposal must retain actual time when excluding the old plan');
 await db.query('select roomlet_plan_production($1,$2,720,$3::jsonb,$4)',[item,maker,JSON.stringify(move),randomUUID()]);
 assert.equal((await db.query<{n:number}>('select sum(actual_minutes)::int n from production_allocations where job_id=$1',[job])).rows[0].n,60);
 await db.query('select roomlet_order_action($1,$2,$3::jsonb,$4)',[order,'payment',JSON.stringify({purpose:'product',kind:'refund',amount_minor:5000}),randomUUID()]);
 await db.query('select roomlet_order_action($1,$2,$3::jsonb,$4)',[order,'cancel','{}',randomUUID()]);
 assert.equal((await db.query<{v:number}>('select (roomlet_calendar_day($1::date,$2)->>\'free\')::int v',[start,maker])).rows[0].v,300);
});
