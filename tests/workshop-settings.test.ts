import test from 'node:test';
import assert from 'node:assert/strict';
import {capacity,validateSection,defaultBusiness} from '../src/features/studio/settings-model.ts';
test('мощность вычитает резерв только из активных дней и не уходит ниже нуля',()=>{
  assert.deepEqual(capacity([360,360,360,360,360,360,0],60),{work:2160,reserve:360,capacity:1800});
  assert.deepEqual(capacity([30,0,120,0,0,0,0],60),{work:150,reserve:90,capacity:60});
});
test('настройки не включают продажи и валидируют проценты, дни и контакты',()=>{
  assert.throws(()=>validateSection('orders',{...defaultBusiness.orders,enabled:true}));
  assert.throws(()=>validateSection('payment',{...defaultBusiness.payment,custom_percent:101}));
  assert.throws(()=>validateSection('communications',{...defaultBusiness.communications,email:'bad',telegram:'abc'}));
  assert.throws(()=>validateSection('schedule',{timezone:'Fake/Zone',buffer:60,days:[]}));
  assert.equal(validateSection('delivery',defaultBusiness.delivery).courier,true);
});
