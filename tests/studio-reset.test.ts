import test from 'node:test';
import assert from 'node:assert/strict';
import {studioSections,activeStudioSection} from '../src/features/studio/navigation.ts';
import {summarizeDays,zoneLabel,periodLabel} from '../src/features/production/presentation.ts';
test('Studio navigation keeps five destinations and more does not grant permissions',()=>{
 assert.deepEqual(studioSections('owner',[]),['today','calendar','orders','products','more']);
 assert.deepEqual(studioSections('admin',[]),['today','calendar','orders','products','more']);
 assert.deepEqual(studioSections('maker',['calendar']),['today','calendar','more']);
 assert.equal(activeStudioSection('team'),'more');assert.equal(activeStudioSection('settings'),'more');
});
test('Calendar summary counts reservations once, handles blocked days and overload',()=>{
 const s=summarizeDays([{day:'2026-12-01',work:360,buffer:60,held:60,confirmed:120,appointments:30,free:90,overload:0,blocked:false},{day:'2026-12-02',work:0,buffer:0,held:0,confirmed:0,appointments:0,free:0,overload:0,blocked:true}]);
 assert.deepEqual(s,{capacity:300,planned:210,held:60,free:90,overload:0,percent:70});
 assert.equal(summarizeDays([]).percent,0);assert.equal(zoneLabel('Europe/Moscow'),'МСК');
 assert.match(periodLabel('2026-12-28','2027-01-03'),/2026/);assert.match(periodLabel('2026-12-28','2027-01-03'),/2027/);
});
