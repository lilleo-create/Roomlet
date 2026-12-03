import test from 'node:test';
import assert from 'node:assert/strict';
import {copyPaymentLink} from '../src/lib/payments/copy.ts';

test('payment link copy settles when clipboard permission never resolves',async()=>{
 assert.equal(await copyPaymentLink('https://example.test/pay',{writeText:()=>new Promise<void>(()=>{})},10),false);
});
test('payment link copy reports only confirmed writes and handles denied access',async()=>{
 let copied='';
 assert.equal(await copyPaymentLink('https://example.test/pay',{writeText:async text=>{copied=text;}},10),true);
 assert.equal(copied,'https://example.test/pay');
 assert.equal(await copyPaymentLink(copied,{writeText:async()=>{throw Error('NotAllowedError');}},10),false);
});
