import test from 'node:test';
import assert from 'node:assert/strict';
import {editableMinutes} from '../src/features/production/editor-model.ts';
test('editor availability returns own unworked minutes without freeing actual work or hiding overload',()=>{
 assert.equal(editableMinutes({free:90,overload:0},[]),90);
 assert.equal(editableMinutes({free:90,overload:0},[{minutes:120,actual_minutes:30}]),180);
 assert.equal(editableMinutes({free:0,overload:60},[{minutes:120,actual_minutes:30}]),30);
 assert.equal(editableMinutes({free:0,overload:180},[{minutes:120,actual_minutes:0}]),0);
 assert.equal(editableMinutes({free:15,overload:0},[{minutes:45,actual_minutes:60}]),15);
 assert.equal(editableMinutes({free:17,overload:0},[{minutes:61,actual_minutes:12}]),66);
});
import {combineCalendars,type CalendarData,type CapacityDay} from '../src/features/production/model.ts';
test('workshop calendar sums permitted makers without duplicating shared blocks',()=>{
 const day:CapacityDay={day:'2026-12-03',work:360,buffer:60,held:120,confirmed:0,appointments:30,free:150,overload:0,blocked:false};
 const block={id:'shared',start_date:'2026-12-10',end_date:'2026-12-10',reason:null};
 const calendar:CalendarData={days:[day],allocations:[],appointments:[],blocks:[block]};
 const combined=combineCalendars([calendar,{...calendar,days:[{...day,free:0,overload:45,blocked:true}]}]);
 assert.equal(combined.days[0].free,150);assert.equal(combined.days[0].overload,45);assert.equal(combined.days[0].work,720);assert.equal(combined.days[0].blocked,false);assert.equal(combined.blocks?.length,1);
});
