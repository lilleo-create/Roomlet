import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {commerceDb} from './helpers/commerce-db.ts';
import {canUseGuide, guideConfig, guideHelpHref, guideProgressWrite, guides, resolveGuideReplay, shouldOfferWelcome, visibleGuideSteps} from '../src/features/studio/guides/model.ts';

test('Only a first Studio visit offers onboarding; failures and earlier guides never trigger it again', () => {
  assert.equal(shouldOfferWelcome({},false),true);
  assert.equal(shouldOfferWelcome({},true),false);
  assert.equal(shouldOfferWelcome(null,false),false);
  assert.equal(shouldOfferWelcome({welcome:'skipped'},false),false);
  assert.equal(shouldOfferWelcome({welcome:'completed'},false),false);
  assert.equal(shouldOfferWelcome({today:'completed'},false),false);
});

test('Studio guide steps follow the available anchors and role permissions', () => {
  const sections = new Set(['nav-today','nav-calendar','nav-orders','nav-products','nav-more']);
  const welcome = visibleGuideSteps('welcome', anchor => sections.has(anchor));
  assert.equal(welcome.length, 5);
  sections.delete('nav-orders');
  sections.delete('nav-products');
  assert.deepEqual(visibleGuideSteps('welcome', anchor => sections.has(anchor)).map(step => step.anchor),
    ['nav-today','nav-calendar','nav-more']);
  assert.equal(canUseGuide('orders','maker',['calendar']), false);
  assert.equal(canUseGuide('schedule','maker',['calendar']), false);
  assert.equal(canUseGuide('calendar','maker',['calendar']), true);
  assert.equal(canUseGuide('manufacture','maker',['calendar']), true);
  assert.equal(canUseGuide('manufacture','maker',['orders']), false);
  assert.equal(guideHelpHref('manufacture','maker',['calendar']), '/studio/calendar');
  assert.equal(guideHelpHref('manufacture','maker',['calendar','orders']), '/studio/orders');
  assert.match(guideConfig('manufacture','maker',['calendar']).instructions[0],/внутреннее задание/);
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

test('Overview steps leave later project conversion and conversation replies eligible', () => {
  const available = new Set(['orders-tabs','orders-groups','projects-heading','projects-list',
    'messages-inbox','messages-heading','messages-telegram']);
  const steps = (id: Parameters<typeof visibleGuideSteps>[0]) => visibleGuideSteps(id, key => available.has(key));
  assert.deepEqual(steps('orders'), []);
  assert.deepEqual(steps('projects'), []);
  assert.equal(steps('messages').length, 3);
  assert.deepEqual(steps('projects-conversion'), []);
  assert.deepEqual(steps('messages-reply'), []);
  available.add('orders-next');
  available.add('projects-proposal');
  available.add('projects-convert');
  available.add('projects-handover');
  available.add('messages-dialogue');
  available.add('messages-reply');
  assert.equal(steps('orders').length, 3);
  assert.ok(steps('projects').some(step => step.anchor === 'projects-proposal'));
  assert.ok(steps('projects').every(step => step.anchor !== 'projects-convert'));
  assert.deepEqual(steps('projects-conversion').map(step => step.anchor), ['projects-handover','projects-convert']);
  assert.deepEqual(steps('messages-reply').map(step => step.anchor), ['messages-dialogue','messages-reply']);
});

test('Explicit replays use current permissions and leave no pending state when a target is missing', () => {
  const available = new Set(['orders']);
  const canStart = (id: Parameters<typeof canUseGuide>[0]) => available.has(id);
  assert.deepEqual(resolveGuideReplay('refund','owner',[],canStart), {id:'refund',ready:false});
  assert.deepEqual(resolveGuideReplay('orders','owner',[],canStart), {id:'orders',ready:true});
  assert.equal(resolveGuideReplay('refund','admin',[],canStart), undefined);
  assert.equal(resolveGuideReplay('orders','maker',['calendar'],canStart), undefined);
  assert.equal(resolveGuideReplay('analytics','owner',[],canStart), undefined);
  assert.equal(resolveGuideReplay(null,'owner',[],canStart), undefined);
});

test('Guide write is bound to the rendered account as well as current permissions', () => {
  const oldAccount = randomUUID();
  const newAccount = randomUUID();
  const signedIn = {user:{id:newAccount},role:'owner',permissions:[]};
  assert.equal(guideProgressWrite(signedIn,oldAccount,'welcome','completed'), undefined);
  assert.deepEqual(guideProgressWrite(signedIn,newAccount,'welcome','completed'), {
    user_id:newAccount,guide_id:'welcome',status:'completed',
  });
  assert.equal(guideProgressWrite({...signedIn,role:'maker'},newAccount,'refund','skipped'), undefined);
  assert.equal(guideProgressWrite(signedIn,newAccount,'welcome','opened'), undefined);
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
