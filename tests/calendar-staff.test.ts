import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {commerceDb} from './helpers/commerce-db.ts';
test('Staff calendar: internal production and manual consultations share capacity without accounts',async t=>{
 const db=await commerceDb();t.after(()=>db.close());const owner=randomUUID();await db.query('insert into auth.users(id) values($1)',[owner]);await db.query("update profiles set role='owner' where id=$1",[owner]);
 await db.exec(`update workshop_settings set timezone='Europe/Moscow',buffer_minutes=60; update working_hours set minutes=360,windows='[{"start":"10:00","end":"16:00"}]';`);await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);await db.exec('set role authenticated');
 const day='2027-01-12',key=randomUUID(),rows=JSON.stringify([{day,minutes:270}]);
 const job=async()=>(await db.query<{id:string}>('select roomlet_internal_plan(null,$1,$2,270,$3,$4) id',['Новая коллекция',owner,rows,key])).rows[0].id;
 assert.equal(await job(),await job());const data={maker_id:owner,kind:'consultation',day,start:'10:00',duration:30,topic:'Обсудить комнату',client_name:'Анна',contact:'',order_id:null};
 const book=(value:object,key=randomUUID())=>db.query<{id:string}>('select roomlet_staff_appointment(null,$1,$2) id',[JSON.stringify(value),key]);const request=randomUUID();const appointment=(await book(data,request)).rows[0].id;assert.equal(appointment,(await book(data,request)).rows[0].id);
 await assert.rejects(book(data),/Slot unavailable/);await assert.rejects(book({...data,start:'11:00'}),/capacity/);
 const calendar=(await db.query<{v:{allocations:{title:string}[];appointments:unknown[]}}> ('select roomlet_calendar($1,$1,$2) v',[day,owner])).rows[0].v;assert.equal(calendar.allocations[0].title,'Новая коллекция');assert.equal(calendar.appointments.length,1);
 await db.query('select roomlet_staff_appointment($1,$2,$3)',[appointment,JSON.stringify({...data,start:'11:00',version:1}),randomUUID()]);
 await assert.rejects(db.query('select roomlet_staff_appointment($1,$2,$3)',[appointment,JSON.stringify({...data,start:'12:00',version:1}),randomUUID()]),{code:'40001'});
 await db.exec('reset role');assert.equal((await db.query('select id from auth.users')).rows.length,1);
 const stranger=randomUUID();await db.query('insert into auth.users(id,email_confirmed_at) values($1,now())',[stranger]);await db.query("select set_config('request.jwt.claim.sub',$1,false)",[stranger]);await db.exec('set role authenticated');
 await assert.rejects(db.query('select roomlet_move_slots($1,$2)',[appointment,day]),{code:'42501'});
 await assert.rejects(db.query("select roomlet_appointment_action($1,'cancel','{}',gen_random_uuid())",[appointment]),{code:'42501'});

});
