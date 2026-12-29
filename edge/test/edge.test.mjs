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
  writeFileSync('.dev.vars', 'GEMINI_KEY=test-key\nGROQ_KEY=gsk-test\n');
  execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'banee-edge', '--local', '--persist-to', persist], { stdio: 'ignore', env: ENV });
  wr = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', persist,
    '--var', 'IDT_BASE:http://127.0.0.1:' + MOCK, '--var', 'GEMINI_BASE:http://127.0.0.1:' + MOCK, '--var', 'PLAY_BASE:http://127.0.0.1:' + MOCK, '--var', 'LEGACY_URL:http://127.0.0.1:' + MOCK + '/legacy', '--var', 'FS_BASE:http://127.0.0.1:' + MOCK, '--var', 'GH_API:http://127.0.0.1:' + MOCK, '--var', 'GH_TOKEN:test-gh', '--var', 'BASE_GROQ:http://127.0.0.1:' + MOCK + '/oai'], { stdio: ['ignore', openSync(join(persist, 'wrangler.log'), 'w'), openSync(join(persist, 'wrangler.log'), 'a')], env: ENV, detached: true });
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

test('unknown op is refused', async () => {
  const r = await post({ op: 'buildApk', idToken: tok('alice') });
  assert.equal(r.error.code, 'bad_request');
});

test('app key requests are refused like Code.gs', async () => {
  const r = await post({ op: 'fetch', appKey: 'abc' });
  assert.equal(r.error.code, 'own_server');
});

test('deleteAccount wipes the email but keeps usage and blocks (no free refill by deleting)', async () => {
  d1("UPDATE users SET used = 42, blocked = 1, block_reason = 'manual', ad_n = 5 WHERE uid = 'dave'");
  const r = await post({ op: 'deleteAccount', idToken: tok('dave') });
  assert.equal(r.ok, true);
  const raw = d1("SELECT email, used, blocked, ad_n FROM users WHERE uid = 'dave'");
  const row = JSON.parse(raw.slice(raw.indexOf('[')))[0].results[0];
  assert.equal(row.email, ''); assert.equal(row.used, 42); assert.equal(row.blocked, 1); assert.equal(row.ad_n, 5);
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

test('newApp: free user gets one new app a day', async () => {
  const c = await post({ op: 'newApp', idToken: tok('erin') });
  assert.equal(c.ok, true); assert.equal(c.left, 1);
  const k = await post({ op: 'newApp', idToken: tok('erin'), commit: true });
  assert.equal(k.ok, true); assert.equal(k.left, 0);
  const n = await post({ op: 'newApp', idToken: tok('erin') });
  assert.equal(n.ok, false); assert.equal(n.error.code, 'app_day');
});

test('adReward: native limits, second ad right away is too fast', async () => {
  const a = await post({ op: 'adReward', idToken: tok('erin') });
  assert.equal(a.ok, true); assert.equal(a.added, 15);
  const b = await post({ op: 'adReward', idToken: tok('erin') });
  assert.equal(b.ok, false); assert.equal(b.error.code, 'too_fast');
});

test('fetch: private and non-https addresses are refused', async () => {
  for (const url of ['http://example.com', 'https://127.0.0.1/x', 'https://10.0.0.1', 'https://localhost/a', 'https://metadata.google.internal/']) {
    const r = await post({ op: 'fetch', idToken: tok('erin'), url });
    assert.equal(r.error && r.error.code, 'bad_url', url);
  }
});

test('regApp, report and clientErr are stored', async () => {
  const r = await post({ op: 'regApp', idToken: tok('erin'), appId: 'app1', name: 'x' });
  assert.equal(r.ok, true); assert.equal(r.appKey.length, 24);
  assert.equal((await post({ op: 'report', idToken: tok('erin'), appId: 'app1', text: 'رد غلط' })).ok, true);
  assert.equal((await post({ op: 'clientErr', idToken: tok('erin'), where: 'js', msg: 'boom' })).ok, true);
  const raw = d1("SELECT (SELECT COUNT(*) FROM reports) AS r, (SELECT COUNT(*) FROM client_errors) AS e, (SELECT COUNT(*) FROM app_keys) AS k");
  const row = JSON.parse(raw.slice(raw.indexOf('[')))[0].results[0];
  assert.deepEqual([row.r, row.e, row.k], [1, 1, 1]);
});

test('appAsk preview is charged to the owner', async () => {
  mock.state.mode = 'ok';
  const before = await post({ op: 'balance', idToken: tok('erin') });
  const r = await post({ op: 'appAsk', idToken: tok('erin'), appId: 'preview', prompt: 'مرحبا' });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.match(r.text, /مرحبا من/);
  const after = await post({ op: 'balance', idToken: tok('erin') });
  assert.ok(after.credits.remaining < before.credits.remaining);
});

test('apkBuild: owner checked in Firestore, build dispatched to GitHub', async () => {
  const bad = await post({ op: 'apkBuild', idToken: tok('alice'), id: 'xaaaaaaaaaaaaaaaaaaa' });
  assert.equal(bad.ok, false);
  const r = await post({ op: 'apkBuild', idToken: tok('alice'), id: 'aaaaaaaaaaaaaaaaaaab' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(mock.state.gh.at(-1).client_payload.id, 'aaaaaaaaaaaaaaaaaaab');
  const st = await post({ op: 'apkStatus', idToken: tok('alice'), id: 'aaaaaaaaaaaaaaaaaaab' });
  assert.equal(st.state, 'building');
});

test('without the Google service account, push goes to Apps Script for now', async () => {
  const r = await post({ op: 'push', idToken: tok('alice'), appId: 'app1', title: 'hi' });
  assert.equal(r.forwarded, 'push');
  assert.equal(mock.state.legacy.at(-1), 'push');
});

test('Play link: stored here, old links still read from Apps Script', async () => {
  const st = await post({ op: 'playStatus', idToken: tok('alice') });
  assert.equal(st.email, 'legacy@sa.iam.gserviceaccount.com');
  const bad = await post({ op: 'playLink', idToken: tok('alice'), key: '{}' });
  assert.equal(bad.error.code, 'bad_key');
});

// ═════ المحركات المجانية المتعددة ═════
test('providers: user picks Groq, reply converted to Gemini shape and charged', async () => {
  mock.state.mode = 'ok'; mock.state.oai.length = 0;
  const r = await post(askBody('erin', { provider: 'groq' }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.provider, 'groq'); assert.equal(r.fellBack, false);
  assert.equal(r.model, 'openai/gpt-oss-120b', 'picked from GET /models by preference');
  assert.equal(r.data.candidates[0].content.parts[0].text, 'مرحبا من openai/gpt-oss-120b', 'think block removed');
  assert.equal(mock.state.oai[0].auth, 'Bearer gsk-test');
  assert.equal(mock.state.oai[0].body.messages[0].role, 'user');
  assert.ok(r.cost.points >= 1);
});

test('providers: JSON mode and system instruction are passed to OpenAI-style providers', async () => {
  mock.state.oai.length = 0;
  const r = await post(askBody('erin', { provider: 'groq', systemInstruction: { parts: [{ text: 'أنت مخطط' }] }, generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 99999 } }));
  assert.equal(r.ok, true, JSON.stringify(r));
  const b = mock.state.oai[0].body;
  assert.deepEqual(b.messages[0], { role: 'system', content: 'أنت مخطط' });
  assert.deepEqual(b.response_format, { type: 'json_object' });
  assert.ok(b.max_tokens <= 12000);
});

test('providers: images skip providers that cannot see them', async () => {
  mock.state.mode = 'ok'; mock.state.oai.length = 0; mock.state.calls.length = 0;
  const r = await post(askBody('erin', { provider: 'groq', contents: [{ role: 'user', parts: [{ text: 'قيّم' }, { inline_data: { mime_type: 'image/jpeg', data: 'AAAA' } }] }] }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.provider, 'gemini'); assert.equal(mock.state.oai.length, 0);
});

test('providers: per-minute limit on the picked provider moves on right away', async () => {
  mock.state.mode = m => /qwen|gpt-oss/.test(m) ? 'minute' : 'ok';
  const r = await post(askBody('frank', { provider: 'groq' }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.notEqual(r.provider, 'groq'); assert.equal(r.fellBack, true);
});

test('providers: when every Gemini model is out for the day, auto continues on Groq and /providers shows it', async () => {
  mock.state.mode = m => /^gem/.test(m) ? 'dayquota' : 'ok';
  await new Promise(r => setTimeout(r, 46000)); // انتهاء تهدئة الدقيقة من الاختبار السابق
  const r = await post(askBody('gina'));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.provider, 'groq'); assert.equal(r.fellBack, false);
  const st = await (await fetch(BASE + '/providers')).json();
  assert.equal(st.ok, true);
  const g = st.providers.find(p => p.id === 'gemini'), c = st.providers.find(p => p.id === 'groq');
  assert.equal(g.state, 'out'); assert.ok(g.back > Date.now());
  assert.equal(c.state, 'ok'); assert.equal(st.auto, 'groq');
  assert.ok(!JSON.stringify(st).includes('gsk-test') && !JSON.stringify(st).includes('test-key'), 'no secrets');
});

test('providers: everything out for the day gives the free-server message', async () => {
  mock.state.mode = 'dayquota';
  const r = await post(askBody('gina'));
  assert.equal(r.ok, false); assert.equal(r.error.code, 'free_day');
  assert.ok(r.error.retryAt > Date.now(), 'tells the app when the free quota comes back, so the build can wait in the queue');
  mock.state.mode = 'ok';
});

test('anonymous account gets no free points (stops farming free AI with many anonymous accounts)', async () => {
  const r = await post(askBody('anon1'));
  assert.equal(r.ok, false); assert.equal(r.error.code, 'anon');
  const named = await post({ op: 'balance', idToken: tok('henry') });
  assert.equal(named.ok, true); assert.ok(named.credits.remaining > 0, 'a signed-in account still gets its free points');
});

test('email+password account that did not verify its email gets no free points', async () => {
  const b = await post({ op: 'balance', idToken: tok('unv1') });
  assert.equal(b.credits.needVerify, true);
  const r = await post(askBody('unv1'));
  assert.equal(r.ok, false); assert.equal(r.error.code, 'verify_email');
});

test('free points are one pool per phone: a second account on the same phone shares it', async () => {
  mock.state.mode = 'ok';
  d1("DELETE FROM counters WHERE key LIKE 'dead:%' OR key LIKE 'pdead:%' OR key LIKE 'freeday:%' OR key LIKE 'free:%' OR key LIKE 'day:%'");
  const dev = 'phone-abc-12345';
  const r = await post(askBody('deva', { device: dev }));
  assert.equal(r.ok, true, JSON.stringify(r));
  const used = r.credits.used;
  assert.ok(used > 0);
  const b = await post({ op: 'balance', idToken: tok('devb'), device: dev });
  assert.equal(b.credits.remaining, 250 - used);
  assert.equal(b.credits.shared, true);
  const c = await post({ op: 'balance', idToken: tok('devc'), device: 'other-phone-999' });
  assert.equal(c.credits.remaining, 250);
});
