// اختبار شامل للـ Worker: يشغّل wrangler dev محلياً (D1 محلي) مقابل خادم Google وهمي
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, openSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMock } from './mock-google.mjs';

const MOCK = 18801, PORT = 18802, BASE = 'http://127.0.0.1:' + PORT;
const persist = mkdtempSync(join(tmpdir(), 'banee-edge-'));
const tok = uid => 'tok-' + uid + '-' + 'x'.repeat(120);
let mock, wr;
const ENV = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' };

const post = async body => (await fetch(BASE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
const askBody = (uid, extra) => ({ op: 'ask', idToken: tok(uid), role: 'builder', contents: [{ role: 'user', parts: [{ text: 'ابنِ لي تطبيق' }] }], ...extra });
const d1 = sql => execFileSync('npx', ['wrangler', 'd1', 'execute', 'banee-edge', '--local', '--persist-to', persist, '--json', '--command', sql], { encoding: 'utf8', env: ENV, stdio: ['ignore', 'pipe', 'ignore'] });

before(async () => {
  try { await fetch(BASE + '/health'); throw new Error('port ' + PORT + ' already in use: stop the old wrangler dev first'); } catch (e) { if (/already in use/.test(e.message)) throw e; }
  mock = await startMock(MOCK);
  writeFileSync('.dev.vars', 'GEMINI_KEY=test-key\n');
  execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'banee-edge', '--local', '--persist-to', persist], { stdio: 'ignore', env: ENV });
  wr = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', persist,
    '--var', 'IDT_BASE:http://127.0.0.1:' + MOCK, '--var', 'GEMINI_BASE:http://127.0.0.1:' + MOCK, '--var', 'PLAY_BASE:http://127.0.0.1:' + MOCK, '--var', 'LEGACY_URL:http://127.0.0.1:' + MOCK + '/legacy'], { stdio: ['ignore', openSync(join(persist, 'wrangler.log'), 'w'), openSync(join(persist, 'wrangler.log'), 'a')], env: ENV, detached: true });
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(BASE + '/health')).ok) return; } catch (e) {}
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('wrangler dev did not start, log: ' + join(persist, 'wrangler.log'));
});
after(() => { try { process.kill(-wr.pid, 'SIGTERM'); } catch (e) {} mock && mock.close(); });

test('health', async () => {
  const r = await (await fetch(BASE + '/health')).json();
  assert.equal(r.ok, true);
  assert.equal(r.gemini, 'set');
  const c = await (await fetch(BASE + '/health?check=1')).json();
  assert.equal(c.gemini, 'error_404');
});

test('CORS preflight', async () => {
  const r = await fetch(BASE, { method: 'OPTIONS' });
  assert.equal(r.status, 204);
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
});

test('bad token is rejected', async () => {
  const r = await post({ op: 'balance', idToken: 'nope'.repeat(40) });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'auth');
});

test('new user gets free balance with same fields as Code.gs', async () => {
  const r = await post({ op: 'balance', idToken: tok('alice') });
  assert.equal(r.ok, true);
  for (const k of ['planWhy', 'adsLeft', 'adPoints', 'plan', 'founder', 'no', 'allowance', 'used', 'bonus', 'remaining', 'blocked', 'refillAt', 'at']) assert.ok(k in r.credits, k);
  assert.equal(r.credits.plan, 'free'); assert.equal(r.credits.allowance, 250); assert.equal(r.credits.remaining, 250);
  assert.equal(r.credits.no, 1);
});

test('ask: free user forced to free model, server key sent, points charged', async () => {
  mock.state.mode = 'ok'; mock.state.calls.length = 0;
  const r = await post(askBody('alice', { model: 'gemini-3.8-flash' }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.model, 'gemini-3.5-flash-lite');
  assert.equal(mock.state.calls[0].key, 'test-key');
  assert.ok(mock.state.calls[0].body.generationConfig.maxOutputTokens <= 12000);
  // 1000 * 0.30 + 500 * 2.50 = 1550 / 1e6 دولار = 2.07 نقطة
  assert.equal(r.cost.points, 2);
  assert.equal(r.credits.used, 2);
  assert.equal(r.credits.remaining, 248);
});

test('fallback: per-day quota marks model dead and uses the next one', async () => {
  mock.state.mode = m => m === 'gemini-3.5-flash-lite' ? 'dayquota' : 'ok';
  const r = await post(askBody('alice'));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.model, 'gemini-3.1-flash-lite');
  mock.state.calls.length = 0;
  const r2 = await post(askBody('alice'));
  assert.equal(r2.model, 'gemini-3.1-flash-lite');
  assert.ok(!mock.state.calls.some(c => c.model === 'gemini-3.5-flash-lite'), 'dead model skipped');
});

test('no credits: request refused before calling Gemini', async () => {
  d1("UPDATE users SET used = 250 WHERE uid = 'bob'");
  await post({ op: 'balance', idToken: tok('bob') });
  d1("UPDATE users SET used = 250 WHERE uid = 'bob'");
  mock.state.mode = 'ok'; mock.state.calls.length = 0;
  const r = await post(askBody('bob'));
  assert.equal(r.ok, false); assert.equal(r.error.code, 'no_credits');
  assert.equal(mock.state.calls.length, 0);
});

test('bonus points are used after plan allowance', async () => {
  d1("UPDATE users SET bonus = 100 WHERE uid = 'bob'");
  const r = await post(askBody('bob'));
  assert.equal(r.ok, true, JSON.stringify(r));
  // الموديل الاحتياطي (3.1-flash-lite) أرخص: 1000×0.25 + 500×1.5 = 0.001 دولار = 1.33 نقطة، تُخصم من الإضافي
  assert.equal(r.credits.used, 250);
  assert.equal(r.credits.bonus, 99);
});

test('abuse limit: more than 40 per minute blocks the account', async () => {
  d1("INSERT INTO users (uid, email, no, joined, bonus) VALUES ('carol', 'c', 99, 'x', 100000)");
  mock.state.mode = 'ok';
  let last;
  for (let i = 0; i < 42; i++) last = await post(askBody('carol'));
  assert.equal(last.ok, false); assert.equal(last.error.code, 'blocked');
  const b = await post({ op: 'balance', idToken: tok('carol') });
  assert.equal(b.credits.blocked, true);
});

test('Gemini busy everywhere returns busy, nothing charged', async () => {
  mock.state.mode = 'busy';
  const before = await post({ op: 'balance', idToken: tok('dave') });
  const r = await post(askBody('dave'));
  assert.equal(r.ok, false); assert.equal(r.error.code, 'busy');
  const after = await post({ op: 'balance', idToken: tok('dave') });
  assert.equal(after.credits.used, before.credits.used);
});

test('ops not moved yet answer not_here', async () => {
  const r = await post({ op: 'buildApk', idToken: tok('alice') });
  assert.equal(r.error.code, 'not_here');
});

test('deleteAccount removes the user row', async () => {
  const r = await post({ op: 'deleteAccount', idToken: tok('dave') });
  assert.equal(r.ok, true);
  const raw = d1("SELECT COUNT(*) AS n FROM users WHERE uid = 'dave'");
  const out = JSON.parse(raw.slice(raw.indexOf('[')));
  assert.equal(out[0].results[0].n, 0);
});

test('legacy: existing free user keeps used, bonus and number from Apps Script', async () => {
  const r = await post({ op: 'balance', idToken: tok('oldfree') });
  assert.equal(r.credits.no, 7); assert.equal(r.credits.used, 100); assert.equal(r.credits.bonus, 50);
  assert.equal(r.credits.remaining, 200);
  const again = await post({ op: 'balance', idToken: tok('oldfree') });
  assert.equal(again.credits.used, 100, 'not seeded twice');
});

test('legacy: subscriber plan comes from Apps Script', async () => {
  const r = await post({ op: 'balance', idToken: tok('oldpro') });
  assert.equal(r.credits.plan, 'pro'); assert.equal(r.credits.allowance, 8500); assert.equal(r.credits.used, 100);
});

test('legacy: topup verified by Apps Script adds points once', async () => {
  const r = await post({ op: 'topup', idToken: tok('oldfree'), productId: 'banee_credits_small', purchaseToken: 'p1' });
  assert.equal(r.ok, true); assert.equal(r.credits.bonus, 50 + 1360);
  const r2 = await post({ op: 'topup', idToken: tok('oldfree'), productId: 'banee_credits_small', purchaseToken: 'p1' });
  assert.equal(r2.already, true); assert.equal(r2.credits.bonus, 50 + 1360);
});

test('legacy: ad reward adds points and counts the ad', async () => {
  const r = await post({ op: 'adReward', idToken: tok('oldfree') });
  assert.equal(r.ok, true); assert.equal(r.credits.bonus, 50 + 1360 + 15); assert.equal(r.credits.adsLeft, 9);
});
