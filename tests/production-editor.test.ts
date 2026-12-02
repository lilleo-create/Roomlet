import test from 'node:test';
import assert from 'node:assert/strict';
import {changeAllocation,paymentReservationExpired} from '../src/features/production/editor-model.ts';
test('changing one day keeps exact minutes and allocations in other weeks',()=>{
 const rows=[{day:'2026-12-03',minutes:65},{day:'2026-12-10',minutes:105}];
 assert.deepEqual(changeAllocation(rows,'2026-12-03',95,100),[{day:'2026-12-03',minutes:95},rows[1]]);
 assert.deepEqual(changeAllocation(rows,'2026-12-03',0,100),[rows[1]]);assert.equal(rows[0].minutes,65);
});
test('payment expiry explanation requires the actual cause, no current plan, and unpaid due date',()=>{
 const due='2026-12-02T18:00:00Z',now=Date.parse('2026-12-03T00:00:00Z');
 const expired={state:'released',expires_at:due,released_reason:'payment_timeout',updated_at:due};
 assert.equal(paymentReservationExpired([expired],due,0,now),true);
 assert.equal(paymentReservationExpired([{...expired,released_reason:null}],due,0,now),false);
 assert.equal(paymentReservationExpired([expired],null,0,now),false);
 assert.equal(paymentReservationExpired([expired],due,100,now),false);
 assert.equal(paymentReservationExpired([expired,{state:'confirmed',expires_at:null}],due,0,now),false);
 assert.equal(paymentReservationExpired([expired,{...expired,released_reason:null,updated_at:'2026-12-02T19:00:00Z'}],due,0,now),false);
});
