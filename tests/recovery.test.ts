import test from 'node:test';
import assert from 'node:assert/strict';
import {sealRecovery,readRecovery,recoveryError,passwordValid,recoveryUnavailable} from '../src/features/profile/recovery.ts';
test('recovery proof is bound to the verified account/session and expires',()=>{
  const proof=sealRecovery({user:'user',session:'session',expires:2000},'server-secret');
  assert.ok(readRecovery(proof,'server-secret','user','session',1000));
  assert.equal(readRecovery(proof,'server-secret','other','session',1000),null);
  assert.equal(readRecovery(proof,'server-secret','user','other',1000),null);
  assert.equal(readRecovery(proof,'wrong','user','session',1000),null);
  assert.equal(readRecovery(proof,'server-secret','user','session',2000),null);
});
test('Auth ambiguous expiry is not misrepresented as a known used token',()=>{
  assert.match(recoveryError('otp_expired'),/истекла.*использована/);
  assert.match(recoveryError('bad_code_verifier'),/браузер/);
  assert.match(recoveryError('invalid'),/недействительна/);
  assert.equal(passwordValid(''),false);assert.equal(passwordValid('short'),false);
  assert.equal(passwordValid('sufficient-password'),true);assert.equal(passwordValid('x'.repeat(129)),false);
  assert.equal(recoveryUnavailable({status:0,name:'AuthRetryableFetchError'}),true);
  assert.equal(recoveryUnavailable({status:503}),true);
  assert.equal(recoveryUnavailable({status:400}),false);
});
