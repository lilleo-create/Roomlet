import test from 'node:test';
import assert from 'node:assert/strict';
import {hasIndividualHours,setWorkingHours} from '../src/features/studio/schedule-controls.ts';
import {validateSection,type Schedule} from '../src/features/studio/settings-model.ts';
test('hours controls preserve saved windows, days off, reserve and timezone',()=>{
 const s:Schedule={timezone:'Europe/Moscow',buffer:47,days:Array.from({length:7},(_,i)=>({weekday:i+1,minutes:i<5?310:0,preferred_minutes:310,windows:[{start:'09:15',end:'18:45'}]}))};
 const snapshot=JSON.stringify(s);assert.equal(hasIndividualHours(s),false);
 const next=setWorkingHours(s,360);assert.equal(JSON.stringify(s),snapshot);assert.equal(next.buffer,47);assert.equal(next.timezone,s.timezone);assert.equal(next.days[5].minutes,0);assert.equal(next.days[5].preferred_minutes,310);assert.deepEqual(next.days[0].windows,s.days[0].windows);assert.equal(next.days[0].minutes,360);validateSection('schedule',next);
 const separate=setWorkingHours(s,240,2);assert.equal(hasIndividualHours(separate),true);assert.equal(separate.days[0].minutes,310);assert.equal(separate.days[1].minutes,240);assert.deepEqual(separate.days[1].windows,s.days[1].windows);
 assert.throws(()=>validateSection('schedule',setWorkingHours(s,1440)),/Интервалы/);
});
