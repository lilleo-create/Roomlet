import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {commerceDb} from './helpers/commerce-db.ts';
import {canUseGuide, guides, visibleGuideSteps} from '../src/features/studio/guides/model.ts';

test('Studio guide steps follow the available anchors and role permissions', () => {
  const sections = new Set(['nav-today','nav-calendar','nav-orders','nav-products','nav-more']);
  const welcome = visibleGuideSteps('welcome', anchor => sections.has(anchor));
  assert.equal(welcome.length, 5);
  sections.delete('nav-orders');
  sections.delete('nav-products');
  assert.deepEqual(visibleGuideSteps('welcome', anchor => sections.has(anchor)).map(step => step.anchor),
    ['nav-today','nav-calendar','nav-more']);
  assert.equal(canUseGuide('orders','maker',['calendar']), false);
  assert.equal(canUseGuide('schedule','maker',['calendar']), true);
  assert.equal(canUseGuide('terms','maker',['customers']), true);
  assert.equal(canUseGuide('handover','maker',['customers']), false);
  assert.equal(canUseGuide('refund','admin',[]), false);
  assert.equal(canUseGuide('refund','owner',[]), true);
  assert.equal(canUseGuide('team','maker',['team']), false);
  assert.equal(Object.hasOwn(guides, 'analytics'), false);
  for (const guide of Object.values(guides)) {
    assert.ok(guide.instructions.length >= 3 && guide.instructions.length <= 5);
    assert.ok(guide.steps.length >= 2);
  }
});

test('Studio guide progress is independently upserted and private to a staff account', async t => {
  const db = await commerceDb();
  t.after(() => db.close());
  const [owner, admin, maker, customer] = Array.from({length: 4}, () => randomUUID());
  for (const [id, role] of [[owner,'owner'], [admin,'admin'], [maker,'maker'], [customer,'customer']]) {
    await db.query('insert into auth.users(id,email_confirmed_at) values ($1,now())', [id]);
    await db.query('update profiles set role=$2 where id=$1', [id,role]);
  }
  async function signIn(id: string) {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await db.exec('set role authenticated');
  }
  const read = () => db.query<{guide_id: string; status: string}>(
    'select guide_id,status from studio_guide_progress order by guide_id');
  const save = (user: string, guide: string, status: string) => db.query(
    'insert into studio_guide_progress (user_id,guide_id,status) values($1,$2,$3) on conflict (user_id,guide_id) do update set status=excluded.status',
    [user,guide,status]);
  await signIn(owner);
  await save(owner,'welcome','skipped');
  await save(owner,'today','completed');
  await save(owner,'welcome','completed');
  await assert.rejects(db.query('update studio_guide_progress set user_id=$1 where guide_id=$2', [maker,'today']), {code:'42501'});
  assert.deepEqual((await read()).rows, [
    {guide_id:'today',status:'completed'}, {guide_id:'welcome',status:'completed'},
  ]);
  for (const user of [admin,maker]) {
    await signIn(user);
    assert.deepEqual((await read()).rows, []);
    await assert.rejects(save(owner,'welcome','skipped'), {code:'42501'});
    await save(user,'welcome','skipped');
    assert.deepEqual((await read()).rows, [{guide_id:'welcome',status:'skipped'}]);
  }
  await signIn(customer);
  assert.deepEqual((await read()).rows, []);
  await assert.rejects(save(customer,'welcome','skipped'), {code:'42501'});
  await db.exec('reset role');
  await db.query("update profiles set role='customer' where id=$1", [maker]);
  await signIn(maker);
  assert.deepEqual((await read()).rows, []);
  await assert.rejects(save(maker,'welcome','completed'), {code:'42501'});
  await db.exec('reset role; set role anon');
  await assert.rejects(read(), {code:'42501'});
});
