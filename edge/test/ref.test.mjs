// الدعوات بالنقاط والخطة السنوية: wrangler dev محلي مع حساب خدمة، وGoogle Play وهمي
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, openSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPairSync } from 'node:crypto';
import { startMock } from './mock-google.mjs';

const MOCK = 18821, PORT = 18822, BASE = 'http://127.0.0.1:' + PORT;
const persist = mkdtempSync(join(tmpdir(), 'banee-edge-ref-'));
const tok = uid => 'tok-' + uid + '-' + 'x'.repeat(120);
let mock, wr;
const ENV = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' };
const post = async body => (await fetch(BASE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
const d1 = sql => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'banee-edge', '--local', '--persist-to', persist, '--json', '--command', sql], { encoding: 'utf8', env: ENV, stdio: ['ignore', 'pipe', 'ignore'] }))[0].results;
const DAY = 864e5;
// اشتراك Google Play وهمي
const sub = (uid, o = {}) => ({
  subscriptionState: o.state || 'SUBSCRIPTION_STATE_ACTIVE',
  latestOrderId: 'GPA.' + uid,
  externalAccountIdentifiers: { obfuscatedExternalAccountId: uid },
  ...(o.test ? { testPurchase: {} } : {}),
  lineItems: [{ productId: o.product || 'banee_key', expiryTime: new Date(Date.now() + (o.days || 30) * DAY).toISOString(), offerDetails: { basePlanId: o.base || 'monthly' } }]
});
const subscribe = (uid, o) => { const t = 'play-' + uid + '-' + 'p'.repeat(40); mock.state.subs[t] = sub(uid, o); return t; };
const bal = (uid, planToken) => post({ op: 'balance', idToken: tok(uid), planToken, planClaim: planToken ? 'banee_key' : '', refresh: true });
const info = (uid, device) => post({ op: 'refInfo', idToken: tok(uid), device });
const claim = (uid, code, extra) => post({ op: 'refClaim', idToken: tok(uid), code, ...extra });
const backdate = uid => d1("UPDATE referrals SET qualified_at = " + (Date.now() - 4 * DAY) + " WHERE invitee = '" + uid + "'");

before(async () => {
  try { await fetch(BASE + '/health'); throw new Error('port ' + PORT + ' already in use'); } catch (e) { if (/already in use/.test(e.message)) throw e; }
  mock = await startMock(MOCK);
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const sa = JSON.stringify({ client_email: 'test@sa.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
  writeFileSync('.dev.vars', "GEMINI_KEY=test-key\nGOOGLE_SA_JSON='" + sa + "'\n");
  execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'banee-edge', '--local', '--persist-to', persist], { stdio: 'ignore', env: ENV });
  const m = 'http://127.0.0.1:' + MOCK;
  wr = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', persist,
    '--var', 'IDT_BASE:' + m, '--var', 'GEMINI_BASE:' + m, '--var', 'PLAY_BASE:' + m, '--var', 'LEGACY_URL:' + m + '/legacy', '--var', 'FS_BASE:' + m,
    '--var', 'OAUTH_TOKEN_URL:' + m + '/token', '--var', 'GH_API:' + m, '--var', 'GH_TOKEN:test-gh', '--test-scheduled'],
    { stdio: ['ignore', openSync(join(persist, 'wrangler.log'), 'w'), openSync(join(persist, 'wrangler.log'), 'a')], env: ENV, detached: true });
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(BASE + '/health')).ok) return; } catch (e) {}
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('wrangler dev did not start, log: ' + join(persist, 'wrangler.log'));
});
after(() => { try { process.kill(-wr.pid, 'SIGTERM'); } catch (e) {} mock && mock.close(); });

let code;
test('refInfo: every user gets a stable 6-letter code, stats start at zero, claim is open for a new account', async () => {
  const r = await info('ana', 'dev-ana-phone-1');
  assert.equal(r.ok, true);
  assert.match(r.code, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.deepEqual(r.stats, { joined: 0, subscribed: 0, pending: 0, rewarded: 0, points: 0, month: 0 });
  assert.equal(r.claim.state, 'open');
  assert.equal(r.rules.points, 2000);
  assert.match(r.link, /details\?id=com\.alloush\.banee$/);
  code = r.code;
  assert.equal((await info('ana')).code, code);
});

test('refInfo binds the phone fingerprint once and never rebinds it (no fresh free credit per fake device)', async () => {
  await info('rebind', 'dev-rebind-phone-1');
  const d0 = d1("SELECT device FROM users WHERE uid = 'rebind'")[0].device;
  await info('rebind', 'dev-rebind-other-9');
  assert.ok(d0); assert.equal(d1("SELECT device FROM users WHERE uid = 'rebind'")[0].device, d0);
});

test('refClaim: own code, bad code and a second account on the same phone are refused', async () => {
  assert.equal((await claim('ana', code)).error.code, 'self');
  assert.equal((await claim('bob', 'ZZZZZZ')).error.code, 'bad_code');
  assert.equal((await claim('bob', '12')).error.code, 'bad_code');
  assert.equal((await claim('anatwo', code, { device: 'dev-ana-phone-1' })).error.code, 'same_device');
  assert.equal((await claim('anathree', code, { seen: ['ana'] })).error.code, 'same_device');
});

test('refClaim: friend links once (lowercase and spaces accepted), a second code is refused', async () => {
  const r = await claim('bob', ' ' + code.toLowerCase().slice(0, 3) + '-' + code.slice(3) + ' ', { device: 'dev-bob-phone' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.points, 500);
  assert.equal((await claim('bob', code)).error.code, 'already');
  const i = await info('ana');
  assert.equal(i.stats.joined, 1);
  assert.equal(i.list[0].state, 'joined');
  assert.equal(i.list[0].who, 'bo•••@test.dev');
  assert.equal((await info('bob')).claim.state, 'joined');
});

test('no points on joining: inviter earns nothing until the friend really subscribes', async () => {
  const before = (await bal('ana')).credits.bonus;
  await info('ana');
  assert.equal((await bal('ana')).credits.bonus, before);
});

test('friend subscribes: referral waits for the hold days, then both get points exactly once', async () => {
  const t = subscribe('bob');
  const b = await bal('bob', t);
  assert.equal(b.credits.plan, 'key');
  assert.equal(b.credits.cycle, 'month');
  assert.equal(d1("SELECT state FROM referrals WHERE invitee = 'bob'")[0].state, 'qualified');
  let i = await info('ana');
  assert.equal(i.stats.pending, 1);
  assert.equal(i.stats.points, 0);
  assert.ok(i.list[0].readyAt > Date.now());
  const anaBefore = (await bal('ana')).credits.bonus, bobBefore = (await bal('bob', t)).credits.bonus;
  backdate('bob');
  i = await info('ana');
  assert.equal(i.stats.rewarded, 1);
  assert.equal(i.stats.points, 2000);
  assert.equal(i.credits.bonus, anaBefore + 2000);
  assert.equal((await bal('bob', t)).credits.bonus, bobBefore + 500);
  assert.equal(d1("SELECT token FROM referrals WHERE invitee = 'bob'")[0].token, '', 'subscription token cleared after the check');
  await info('ana');
  assert.equal((await bal('ana')).credits.bonus, anaBefore + 2000, 'no double reward');
  assert.equal((await info('bob')).claim.points, 500);
});

test('subscribed user cannot enter a code afterwards', async () => {
  const t = subscribe('carl');
  await bal('carl', t);
  const r = await claim('carl', code, { planToken: t });
  assert.equal(r.error.code, 'already_sub');
});

test('refund before the hold ends: referral is rejected, nobody gets points', async () => {
  assert.equal((await claim('dina', code)).ok, true);
  const t = subscribe('dina');
  await bal('dina', t);
  mock.state.subs[t].subscriptionState = 'SUBSCRIPTION_STATE_EXPIRED';
  const anaBefore = (await bal('ana')).credits.bonus;
  backdate('dina');
  const i = await info('ana');
  assert.equal(i.credits.bonus, anaBefore);
  assert.equal(i.list.find(x => x.state === 'rejected').why, 'not_paid');
});

test('Play test purchases never earn referral points', async () => {
  assert.equal((await claim('eve', code)).ok, true);
  const t = subscribe('eve', { test: true });
  await bal('eve', t);
  assert.deepEqual(d1("SELECT state, why FROM referrals WHERE invitee = 'eve'")[0], { state: 'rejected', why: 'test_purchase' });
});

test('a code can only be entered in the first 14 days of an account', async () => {
  await bal('fred');
  d1("UPDATE users SET joined = '" + new Date(Date.now() - 20 * DAY).toISOString() + "' WHERE uid = 'fred'");
  assert.equal((await claim('fred', code)).error.code, 'too_late');
});

test('monthly cap: over the cap the friend still gets the gift but the inviter does not', async () => {
  const month = new Date().toISOString().slice(0, 7);
  const rows = Array.from({ length: 20 }, (_, n) => "('fake" + n + "', 'gina', 'XXXXXX', 'rewarded', '" + month + "-01T00:00:00Z', 2000, '" + month + "-01T00:00:00Z')").join(', ');
  d1('INSERT INTO referrals (invitee, inviter, code, state, rewarded_at, points, at) VALUES ' + rows);
  const g = await info('gina');
  assert.equal(g.stats.month, 20);
  assert.equal((await claim('hana', g.code)).ok, true);
  const t = subscribe('hana');
  await bal('hana', t);
  const ginaBefore = (await bal('gina')).credits.bonus, hanaBefore = (await bal('hana', t)).credits.bonus;
  backdate('hana');
  const i = await info('gina');
  assert.equal(i.credits.bonus, ginaBefore);
  assert.equal((await bal('hana', t)).credits.bonus, hanaBefore + 500);
  assert.equal(d1("SELECT state FROM referrals WHERE invitee = 'hana'")[0].state, 'capped');
});

test('yearly plan: recognised from the base plan, welcome bonus once, points refill monthly not yearly', async () => {
  const t = subscribe('ivan', { product: 'banee_pro', base: 'yearly', days: 365 });
  const r = await bal('ivan', t);
  assert.equal(r.credits.plan, 'pro');
  assert.equal(r.credits.cycle, 'year');
  assert.equal(r.credits.allowance, 8500);
  assert.equal(r.credits.bonus, 3000);
  assert.equal((await bal('ivan', t)).credits.bonus, 3000, 'welcome bonus only once');
  const p = d1("SELECT period FROM users WHERE uid = 'ivan'")[0].period;
  assert.match(p, /^y:.*:\d{4}-\d{2}$/);
});

test('yearly referral gives the inviter the bigger reward', async () => {
  const k = await info('kim');
  assert.equal((await claim('leo', k.code)).ok, true);
  const t = subscribe('leo', { base: 'yearly', days: 365 });
  await bal('leo', t);
  backdate('leo');
  const i = await info('kim');
  assert.equal(i.stats.points, 6000);
  assert.equal(i.list[0].yearly, true);
});

test('deleting the invitee account removes an unrewarded referral', async () => {
  const m = await info('mia');
  assert.equal((await claim('ned', m.code)).ok, true);
  assert.equal((await post({ op: 'deleteAccount', idToken: tok('ned') })).ok, true);
  assert.equal(d1("SELECT COUNT(*) AS n FROM referrals WHERE invitee = 'ned'")[0].n, 0);
});

test('a subscription the server cannot activate is logged with its reason', async () => {
  const t = subscribe('olga', { state: 'SUBSCRIPTION_STATE_EXPIRED' });
  const r = await bal('olga', t);
  assert.equal(r.credits.plan, 'free');
  const log = d1("SELECT role FROM usage_log WHERE uid = 'olga' AND model = 'PLAN_CHECK'");
  assert.equal(log[0].role, 'state:SUBSCRIPTION_STATE_EXPIRED');
});

test('cancelled subscription stays paid until expiry, and the app is told it will not renew', async () => {
  const t = subscribe('cara', { days: 2 });
  mock.state.subs[t].subscriptionState = 'SUBSCRIPTION_STATE_CANCELED';
  const r = await bal('cara', t);
  assert.equal(r.ok, true);
  assert.equal(r.credits.plan, 'key');
  assert.equal(r.credits.renew, false);
  assert.ok(r.credits.until > Date.now() && r.credits.until < Date.now() + 3 * DAY);
  // بعد تاريخ الانتهاء: يرجع مجاني
  mock.state.subs[t].lineItems[0].expiryTime = new Date(Date.now() - DAY).toISOString();
  const r2 = await bal('cara', t);
  assert.equal(r2.credits.plan, 'free');
  assert.equal(r2.credits.until, 0);
});

test('active auto-renewing subscription reports renew=true with its expiry', async () => {
  const t = subscribe('dina', { days: 20 });
  mock.state.subs[t].lineItems[0].autoRenewingPlan = { autoRenewEnabled: true };
  const r = await bal('dina', t);
  assert.equal(r.credits.plan, 'key');
  assert.equal(r.credits.renew, true);
  assert.ok(r.credits.until > Date.now() + 19 * DAY);
});

test('a points pack refunded on Google Play takes its points back once (daily sweep)', async () => {
  mock.state.products = { 'vp-1': 1 };
  const t = await post({ op: 'topup', idToken: tok('voidy'), productId: 'banee_credits_small', purchaseToken: 'vp-1' });
  assert.equal(t.ok, true, JSON.stringify(t)); assert.equal(t.added, 1360);
  const b0 = d1("SELECT bonus FROM users WHERE uid = 'voidy'")[0].bonus;
  mock.state.voided = [{ purchaseToken: 'vp-1' }];
  await fetch(BASE + '/__scheduled'); await fetch(BASE + '/__scheduled');
  const b1 = d1("SELECT bonus FROM users WHERE uid = 'voidy'")[0].bonus;
  assert.equal(b0 - b1, 1360, 'deducted exactly once');
  mock.state.voided = []; mock.state.products = {};
});
