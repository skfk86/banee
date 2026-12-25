// المحرك المدفوع للمشتركين (DeepSeek) وحماياته الأربعة: نقاط المشترك، سقف اليوم، الاحتياطي، الرجوع للمجاني
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, openSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMock } from './mock-google.mjs';
import { isPeak, dsCost } from '../src/paid.js';

const MOCK = 18811, PORT = 18812, BASE = 'http://127.0.0.1:' + PORT;
const persist = mkdtempSync(join(tmpdir(), 'banee-ds-'));
const tok = uid => 'tok-' + uid + '-' + 'x'.repeat(120);
let mock, wr;
const ENV = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' };
const post = async body => (await fetch(BASE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
const askBody = (uid, extra) => ({ op: 'ask', idToken: tok(uid), role: 'builder', contents: [{ role: 'user', parts: [{ text: 'ابنِ لي تطبيق' }] }], ...extra });
const d1 = sql => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'banee-edge', '--local', '--persist-to', persist, '--json', '--command', sql], { encoding: 'utf8', env: ENV, stdio: ['ignore', 'pipe', 'ignore'] }))[0].results;
const setCfg = obj => execFileSync('npx', ['wrangler', 'kv', 'key', 'put', 'cfg', JSON.stringify(obj), '--binding', 'CONFIG', '--local', '--persist-to', persist], { env: ENV, stdio: 'ignore' });

before(async () => {
  mock = await startMock(MOCK);
  writeFileSync('.dev.vars', 'GEMINI_KEY=test-key\nGROQ_KEY=gsk-test\nDEEPSEEK_KEY=ds-test\n');
  execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'banee-edge', '--local', '--persist-to', persist], { stdio: 'ignore', env: ENV });
  wr = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', persist,
    '--var', 'IDT_BASE:http://127.0.0.1:' + MOCK, '--var', 'GEMINI_BASE:http://127.0.0.1:' + MOCK, '--var', 'PLAY_BASE:http://127.0.0.1:' + MOCK, '--var', 'LEGACY_URL:http://127.0.0.1:' + MOCK + '/legacy',
    '--var', 'BASE_GROQ:http://127.0.0.1:' + MOCK + '/oai', '--var', 'DEEPSEEK_BASE:http://127.0.0.1:' + MOCK + '/ds'],
    { stdio: ['ignore', openSync(join(persist, 'wrangler.log'), 'w'), openSync(join(persist, 'wrangler.log'), 'a')], env: ENV, detached: true });
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(BASE + '/health')).ok) return; } catch (e) {}
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('wrangler dev did not start, log: ' + join(persist, 'wrangler.log'));
});
after(() => { try { process.kill(-wr.pid, 'SIGTERM'); } catch (e) {} mock && mock.close(); writeFileSync('.dev.vars', 'GEMINI_KEY=test-key\nGROQ_KEY=gsk-test\n'); });

test('price: peak hours and cache hits are priced from DeepSeek\'s table', () => {
  assert.equal(isPeak(new Date('2026-12-28T07:30:00Z')), true, 'Monday 07:30 UTC is peak');
  assert.equal(isPeak(new Date('2026-12-28T05:00:00Z')), false);
  assert.equal(isPeak(new Date('2026-12-26T08:00:00Z')), false, 'Saturday is off-peak');
  const u = { prompt_tokens: 200000, prompt_cache_hit_tokens: 100000, prompt_cache_miss_tokens: 100000, completion_tokens: 80000 };
  assert.equal(dsCost('deepseek-flash', u, new Date('2026-12-28T07:30:00Z')).usd.toFixed(4), '0.1266');
  assert.equal(dsCost('deepseek-flash', u, new Date('2026-12-28T12:00:00Z')).usd.toFixed(4), '0.0633');
});

test('subscriber gets the DeepSeek points of his plan (35% of net)', async () => {
  const r = await post({ op: 'balance', idToken: tok('proann') });
  assert.equal(r.credits.plan, 'pro'); assert.equal(r.credits.allowance, 6300);
});

test('subscriber builds on DeepSeek Flash, charged at the real cost, spend counted', async () => {
  const r = await post(askBody('proann', { provider: 'groq' }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.provider, 'deepseek'); assert.equal(r.model, 'deepseek-flash'); assert.equal(r.providerName, 'DeepSeek');
  assert.equal(mock.state.ds[0].auth, 'Bearer ds-test');
  assert.equal(r.data.candidates[0].content.parts[0].text, 'مرحبا من deepseek-flash', 'reasoning not shown as the answer');
  const usd = dsCost('deepseek-flash', { prompt_tokens: 200000, prompt_cache_hit_tokens: 100000, prompt_cache_miss_tokens: 100000, completion_tokens: 80000 }).usd;
  assert.equal(r.cost.points, Math.round(usd / 0.00075));
  const c = d1("SELECT key, value FROM counters WHERE key LIKE 'paid%'");
  assert.ok(Math.abs(c.find(x => x.key === 'paid:total').value - usd) < 1e-9);
  assert.ok(c.some(x => x.key.startsWith('paidday:')));
});

test('strong mode uses DeepSeek Pro', async () => {
  const r = await post(askBody('proann', { tier: 'pro' }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.model, 'deepseek-v4-pro'); assert.equal(r.providerName, 'DeepSeek Pro');
});

test('free users never touch the paid key', async () => {
  mock.state.ds.length = 0;
  const r = await post(askBody('freebo'));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.notEqual(r.provider, 'deepseek'); assert.equal(mock.state.ds.length, 0);
});

test('images go to Gemini (DeepSeek cannot read them), free of points', async () => {
  mock.state.ds.length = 0;
  const before = (await post({ op: 'balance', idToken: tok('proann') })).credits.used;
  const r = await post(askBody('proann', { contents: [{ role: 'user', parts: [{ text: 'قيّم' }, { inline_data: { mime_type: 'image/jpeg', data: 'AAAA' } }] }] }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.provider, 'gemini'); assert.equal(r.paidFallback, undefined); assert.equal(mock.state.ds.length, 0);
  assert.equal(r.credits.used, before);
});

test('daily ceiling reached: subscriber continues on the free engines, no points taken', async () => {
  setCfg({ PAID_DAILY_USD: 0.0001 });
  mock.state.ds.length = 0;
  const before = (await post({ op: 'balance', idToken: tok('proann') })).credits.used;
  const r = await post(askBody('proann'));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.notEqual(r.provider, 'deepseek'); assert.equal(r.paidFallback, 'cap'); assert.equal(mock.state.ds.length, 0);
  assert.equal(r.credits.used, before);
});

test('subscriber out of points: keeps building on the free engines instead of stopping', async () => {
  setCfg({});
  d1("UPDATE users SET used = 6300 WHERE uid = 'probob'");
  await post({ op: 'balance', idToken: tok('probob') });
  d1("UPDATE users SET used = 6300 WHERE uid = 'probob'");
  const r = await post(askBody('probob'));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.notEqual(r.provider, 'deepseek'); assert.equal(r.paidFallback, 'points');
});

test('reserve reached: paid engine stops, alert logged, health and /providers show it', async () => {
  setCfg({ PAID_RESERVE_USD: 1000 });
  const r = await post(askBody('proann'));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.paidFallback, 'low');
  assert.equal(d1("SELECT COUNT(*) AS n FROM usage_log WHERE model = 'PAID_LOW'")[0].n, 1);
  await post(askBody('proann'));
  assert.equal(d1("SELECT COUNT(*) AS n FROM usage_log WHERE model = 'PAID_LOW'")[0].n, 1, 'once a day');
  const h = await (await fetch(BASE + '/health')).json();
  assert.equal(h.paid, 'low');
  const st = await (await fetch(BASE + '/providers')).json();
  assert.deepEqual(st.paid, { name: 'DeepSeek', state: 'low' });
  assert.ok(!JSON.stringify(st).includes('ds-test') && !JSON.stringify(h).includes('ds-test'), 'no secrets');
});

test('PAID_OFF switches back to the old path and old points without a deploy', async () => {
  setCfg({ PAID_OFF: true });
  const r = await post({ op: 'balance', idToken: tok('procat') });
  assert.equal(r.credits.allowance, 8500);
  mock.state.ds.length = 0;
  const a = await post(askBody('procat'));
  assert.equal(a.ok, true, JSON.stringify(a)); assert.equal(mock.state.ds.length, 0);
});

test('DeepSeek balance empty (402): falls back now and pauses the paid engine', async () => {
  setCfg({});
  mock.state.dsMode = 'empty'; mock.state.ds.length = 0;
  const r = await post(askBody('procat'));
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.paidFallback, 'error');
  const r2 = await post(askBody('procat'));
  assert.equal(r2.paidFallback, 'empty'); assert.equal(mock.state.ds.length, 1, 'no second call to DeepSeek');
  assert.equal(d1("SELECT COUNT(*) AS n FROM usage_log WHERE model = 'PAID_EMPTY'")[0].n, 1);
  mock.state.dsMode = 'ok';
});
