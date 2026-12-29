// حماية النقاط والقروش (مراجعة ٢٧ ديسمبر): تبديل الخطة، فترة السماح، مكافأة الإعلان، المعاينة، الإيقاف المؤقت، بصمة الجوال
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, openSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPairSync } from 'node:crypto';
import { startMock } from './mock-google.mjs';

const MOCK = 18841, PORT = 18842, BASE = 'http://127.0.0.1:' + PORT;
const persist = mkdtempSync(join(tmpdir(), 'banee-edge-sec-'));
const tok = uid => 'tok-' + uid + '-' + 'x'.repeat(120);
let mock, wr;
const ENV = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' };
const post = async body => (await fetch(BASE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
const d1 = sql => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'banee-edge', '--local', '--persist-to', persist, '--json', '--command', sql], { encoding: 'utf8', env: ENV, stdio: ['ignore', 'pipe', 'ignore'] }))[0].results;
const DAY = 864e5;
const sub = (uid, product) => ({
  subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE', latestOrderId: 'GPA.' + uid, externalAccountIdentifiers: { obfuscatedExternalAccountId: uid },
  lineItems: [{ productId: product, expiryTime: new Date(Date.now() + 30 * DAY).toISOString(), offerDetails: { basePlanId: 'monthly' } }]
});
const subscribe = (uid, product = 'banee_starter') => { const t = 'play-' + uid + '-' + 'p'.repeat(40); mock.state.subs[t] = sub(uid, product); return t; };
const askBody = (uid, extra) => ({ op: 'ask', idToken: tok(uid), role: 'builder', device: 'phone-' + uid + '-1234', contents: [{ role: 'user', parts: [{ text: 'ابنِ لي تطبيق' }] }], ...extra });
const bal = (uid, extra) => post({ op: 'balance', idToken: tok(uid), device: 'phone-' + uid + '-1234', ...extra });

before(async () => {
  try { await fetch(BASE + '/health'); throw new Error('port ' + PORT + ' already in use'); } catch (e) { if (/already in use/.test(e.message)) throw e; }
  mock = await startMock(MOCK);
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const sa = JSON.stringify({ client_email: 'test@sa.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
  writeFileSync('.dev.vars', "GEMINI_KEY=test-key\nGOOGLE_SA_JSON='" + sa + "'\n");
  execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'banee-edge', '--local', '--persist-to', persist], { stdio: 'ignore', env: ENV });
  const m = 'http://127.0.0.1:' + MOCK;
  wr = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', persist,
    '--var', 'IDT_BASE:' + m, '--var', 'GEMINI_BASE:' + m, '--var', 'PLAY_BASE:' + m, '--var', 'LEGACY_URL:' + m + '/legacy', '--var', 'FS_BASE:' + m, '--var', 'SSV_KEYS_URL:' + m + '/ssvkeys',
    '--var', 'OAUTH_TOKEN_URL:' + m + '/token', '--var', 'GH_API:' + m, '--var', 'GH_TOKEN:test-gh'],
    { stdio: ['ignore', openSync(join(persist, 'wrangler.log'), 'w'), openSync(join(persist, 'wrangler.log'), 'a')], env: ENV, detached: true });
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(BASE + '/health')).ok) return; } catch (e) {}
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('wrangler dev did not start, log: ' + join(persist, 'wrangler.log'));
});
after(() => { try { process.kill(-wr.pid, 'SIGTERM'); } catch (e) {} mock && mock.close(); });

test('switching to free and back does not reset a subscriber\'s monthly usage', async () => {
  mock.state.mode = 'ok';
  const t = subscribe('subflip');
  const a = await post(askBody('subflip', { planToken: t, planClaim: 'banee_starter', refresh: true }));
  assert.equal(a.ok, true, JSON.stringify(a));
  const used = a.credits.used;
  assert.ok(used > 0);
  const f = await bal('subflip');                       // طلب بلا رمز اشتراك = مجاني
  assert.equal(f.credits.plan, 'free');
  const b = await bal('subflip', { planToken: t, planClaim: 'banee_starter' });
  assert.equal(b.credits.plan, 'starter');
  assert.equal(b.credits.used, used, 'the paid usage comes back, it is not zero');
  // والعكس: استهلاك المجاني في نفس الفترة ما بيرجع صفر بعد مشوار للمدفوع
  const ff = await post(askBody('subflip'));
  assert.equal(ff.ok, true, JSON.stringify(ff));
  const freeUsed = ff.credits.used;
  await bal('subflip', { planToken: t, planClaim: 'banee_starter' });
  assert.equal((await bal('subflip')).credits.used, freeUsed);
});

test('grace period: a token never verified for this account gets nothing, and the plan is the stored one, not the claimed one', async () => {
  mock.state.playDown = true;
  const fake = 'fake-' + 'q'.repeat(60);
  const r = await bal('gracefake', { planToken: fake, planClaim: 'banee_business', refresh: true });
  assert.equal(r.credits.plan, 'free', 'a random token gets no grace');
  mock.state.playDown = false;
  const t = subscribe('gracereal', 'banee_starter');
  assert.equal((await bal('gracereal', { planToken: t, planClaim: 'banee_starter', refresh: true })).credits.plan, 'starter');
  mock.state.playDown = true;
  const g = await bal('gracereal', { planToken: t, planClaim: 'banee_business', refresh: true });
  assert.equal(g.credits.plan, 'starter', 'grace keeps the verified plan; claiming business does not upgrade it');
  mock.state.playDown = false;
});

test('ad reward: anonymous and unverified accounts get no points', async () => {
  const a = await post({ op: 'adReward', idToken: tok('anonad') });
  assert.equal(a.ok, false); assert.equal(a.error.code, 'anon');
  const u = await post({ op: 'adReward', idToken: tok('unvad') });
  assert.equal(u.ok, false); assert.equal(u.error.code, 'verify_email');
  const ok = await post({ op: 'adReward', idToken: tok('adok') });
  assert.equal(ok.ok, true);
});

test('only bought points pass the free-tier gates (ad or gift points do not)', async () => {
  mock.state.mode = 'ok';
  await bal('unvgift');
  d1("UPDATE users SET bonus = 500 WHERE uid = 'unvgift'");
  const r = await post(askBody('unvgift'));
  assert.equal(r.ok, false); assert.equal(r.error.code, 'verify_email');
  d1("UPDATE users SET bought = 1 WHERE uid = 'unvgift'");
  const r2 = await post(askBody('unvgift'));
  assert.equal(r2.ok, true, JSON.stringify(r2));
});

test('in-app AI preview follows the same gates as building', async () => {
  const r = await post({ op: 'appAsk', idToken: tok('anonprev'), appId: 'preview', prompt: 'مرحبا' });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'anon');
  const ok = await post({ op: 'appAsk', idToken: tok('prevok'), appId: 'preview', prompt: 'مرحبا', device: 'phone-prevok-1234' });
  assert.equal(ok.ok, true, JSON.stringify(ok));
});

test('a published-app ask goes through the free gates (no anonymous drain of the free budget)', async () => {
  // حساب مجهول ينشئ تطبيقاً باسمه ويسأل كأنه منشور: نفس حواجز المعاينة
  const a = await post({ op: 'appAsk', idToken: tok('anonpub'), appId: 'own-anonpub-1', prompt: 'مرحبا' });
  assert.equal(a.ok, false); assert.equal(a.error.code, 'anon');
  // مستخدم تاني على تطبيق بلا استضافة سارية: مرفوض
  const b = await post({ op: 'appAsk', idToken: tok('visitor1'), appId: 'own-alice-plain', prompt: 'مرحبا' });
  assert.equal(b.ok, false); assert.equal(b.error.code, 'no_app');
  // تطبيق مستضاف: يشتغل لمستخدميه
  await bal('alice');
  const c = await post({ op: 'appAsk', idToken: tok('visitor1'), appId: 'own-alice-host1', prompt: 'مرحبا' });
  assert.equal(c.ok, true, JSON.stringify(c));
});

test('cloud build and push registration need a signed-in, verified account', async () => {
  const a = await post({ op: 'apkBuild', idToken: tok('anonbuild'), id: 'aaaaaaaaaaaaaaaaaaab' });
  assert.equal(a.ok, false); assert.equal(a.error.code, 'anon');
  const u = await post({ op: 'apkBuild', idToken: tok('unvbuild'), id: 'aaaaaaaaaaaaaaaaaaab' });
  assert.equal(u.ok, false); assert.equal(u.error.code, 'verify_email');
  const f = await post({ op: 'fcmApp', idToken: tok('alice'), appId: 'own-alice-plain', packageName: 'com.test.squat' });
  assert.equal(f.ok, false, JSON.stringify(f));
});

test('the last point cannot be spent many times by parallel requests', async () => {
  await bal('lastpt');
  d1("UPDATE users SET used = 249.5 WHERE uid = 'lastpt'");
  const rs = await Promise.all([1, 2, 3, 4].map(() => post(askBody('lastpt'))));
  const okN = rs.filter(r => r.ok).length;
  assert.equal(okN, 1, JSON.stringify(rs.map(r => r.ok ? 'ok' : r.error.code)));
  assert.ok(rs.filter(r => !r.ok).every(r => r.error.code === 'no_credits'), JSON.stringify(rs.map(r => r.ok ? 'ok' : r.error.code)));
});

test('a minute-rate block lifts by itself after an hour; a monthly-usage block stays', async () => {
  await bal('blk1'); await bal('blk2');
  const old = new Date(Date.now() - 2 * 3600e3).toISOString();
  d1("UPDATE users SET blocked = 1, blocked_at = '" + old + "', block_reason = 'min=41 hour=41 used=0' WHERE uid = 'blk1'");
  d1("UPDATE users SET blocked = 1, blocked_at = '" + old + "', block_reason = 'min=1 hour=1 used=70000', used = 70000 WHERE uid = 'blk2'");
  const a = await post(askBody('blk1'));
  assert.equal(a.ok, true, JSON.stringify(a));
  const b = await post(askBody('blk2'));
  assert.equal(b.ok, false); assert.equal(b.error.code, 'blocked');
});

test('free points stay on the first phone of the account: a new phone id does not open a fresh pool', async () => {
  mock.state.mode = 'ok';
  const a = await post(askBody('rot', { device: 'phone-rot-first' }));
  assert.equal(a.ok, true, JSON.stringify(a));
  const used = a.credits.used;
  const other = await post({ op: 'balance', idToken: tok('rot2'), device: 'phone-rot-first' });
  assert.equal(other.credits.remaining, 250 - used, 'a second account on the first phone shares the pool');
  const rotated = await post({ op: 'balance', idToken: tok('rot2'), device: 'phone-rot-second-x' });
  assert.equal(rotated.credits.remaining, 250 - used, 'changing the phone id keeps the first phone pool');
});

test('cloud build is off until it is wired in the app', async () => {
  const r = await post({ op: 'cloudBuild', idToken: tok('cb1'), app: { id: 'a1', desc: 'x' } });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'off');
});

test('cloud APK is ready only when app.apk is uploaded (the signing file goes first), and only to its owner', async () => {
  mock.state.releases = { aaaaaaaaaaaaaaaaaaac: ['keybox.enc'] };
  const part = await post({ op: 'apkStatus', idToken: tok('alice'), id: 'aaaaaaaaaaaaaaaaaaac' });
  assert.notEqual(part.state, 'ready', 'only the signing file so far: not ready yet');
  mock.state.releases.aaaaaaaaaaaaaaaaaaac = ['keybox.enc', 'app.aab', 'app.apk'];
  const done = await post({ op: 'apkStatus', idToken: tok('alice'), id: 'aaaaaaaaaaaaaaaaaaac' });
  assert.equal(done.state, 'ready'); assert.match(done.url, /app\.apk$/); assert.ok(done.files['keybox.enc']);
  const other = await post({ op: 'apkStatus', idToken: tok('mallory'), id: 'aaaaaaaaaaaaaaaaaaac' });
  assert.equal(other.ok, false, 'someone else cannot get the download links');
});

test('a failed cloud build gives the daily build back, and a GitHub hiccup is retried', async () => {
  const ids = ['bfbfbfbfbfbfbfbfbfb1', 'bfbfbfbfbfbfbfbfbfb2', 'bfbfbfbfbfbfbfbfbfb3', 'bfbfbfbfbfbfbfbfbfb4'];
  mock.state.ghFail = 1; // أول طلب لـ GitHub بيفشل مؤقتاً: الخادم يعيده
  const r1 = await post({ op: 'apkBuild', idToken: tok('alice'), id: ids[0] });
  assert.equal(r1.ok, true, 'a temporary GitHub error is retried once');
  assert.equal((await post({ op: 'apkBuild', idToken: tok('alice'), id: ids[1] })).ok, true);
  assert.equal((await post({ op: 'apkBuild', idToken: tok('alice'), id: ids[2] })).ok, true);
  const full = await post({ op: 'apkBuild', idToken: tok('alice'), id: ids[3] });
  assert.equal(full.ok, false); assert.equal(full.error.code, 'apk_day');
  mock.state.runs = [{ display_title: 'apk ' + ids[1], status: 'completed', conclusion: 'failure' }];
  const st = await post({ op: 'apkStatus', idToken: tok('alice'), id: ids[1] });
  assert.equal(st.state, 'failed'); assert.match(st.message, /لم تُحتسب/);
  await post({ op: 'apkStatus', idToken: tok('alice'), id: ids[1] }); // متابعة تانية لنفس البناء ما تردّ محاولة تانية
  assert.equal((await post({ op: 'apkBuild', idToken: tok('alice'), id: ids[3] })).ok, true, 'the failed build no longer counts');
  const again = await post({ op: 'apkBuild', idToken: tok('alice'), id: 'bfbfbfbfbfbfbfbfbfb5' });
  assert.equal(again.ok, false, 'only one build was given back');
  // فشل التجميع بيترد مرتين في اليوم بس (ملف ناقص متعمّد كان بيدي بناء بلا حد)
  mock.state.runs = [ids[0], ids[2]].map(x => ({ display_title: 'apk ' + x, status: 'completed', conclusion: 'failure' }));
  assert.match((await post({ op: 'apkStatus', idToken: tok('alice'), id: ids[0] })).message, /لم تُحتسب/, 'the second failed build is given back');
  const third = await post({ op: 'apkStatus', idToken: tok('alice'), id: ids[2] });
  assert.equal(third.state, 'failed'); assert.doesNotMatch(third.message, /لم تُحتسب/, 'a third failed build that day is not given back');
  mock.state.runs = [];
});

test('a build that never started does not count either', async () => {
  mock.state.ghFail = 2; // الطلب ومحاولته التانية فشلوا
  const r = await post({ op: 'apkBuild', idToken: tok('dispfail'), id: 'bgbgbgbgbgbgbgbgbgb1' });
  assert.equal(r.ok, false);
  for (const i of [2, 3, 4]) assert.equal((await post({ op: 'apkBuild', idToken: tok('dispfail'), id: 'bgbgbgbgbgbgbgbgbgb' + i })).ok, true, 'all 3 daily builds are still there');
});

test('before AdMob verification is set up, the final check after an ad still adds the points once', async () => {
  const n = await post({ op: 'adNonce', idToken: tok('adlegacy') });
  assert.equal(n.ok, true, JSON.stringify(n));
  assert.equal((await post({ op: 'adReward', idToken: tok('adlegacy'), nonce: n.nonce })).error.code, 'ad_pending');
  const f = await post({ op: 'adReward', idToken: tok('adlegacy'), nonce: n.nonce, final: true });
  assert.equal(f.ok, true, JSON.stringify(f)); assert.equal(f.added, 15);
  const again = await post({ op: 'adReward', idToken: tok('adlegacy'), nonce: n.nonce, final: true });
  assert.equal(again.already, true, 'the same ad is not paid twice');
});

test('ad points come only from a signed AdMob verification once it is live', async () => {
  const { generateKeyPairSync, sign } = await import('node:crypto');
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  mock.state.ssvKeys = [{ keyId: 7, base64: publicKey.export({ type: 'spki', format: 'der' }).toString('base64') }];
  const n = await post({ op: 'adNonce', idToken: tok('adssv') });
  assert.equal(n.ok, true, JSON.stringify(n)); assert.match(n.nonce, /^[0-9a-f]{24}$/);
  const pending = await post({ op: 'adReward', idToken: tok('adssv'), nonce: n.nonce });
  assert.equal(pending.error.code, 'ad_pending');
  const q = 'ad_network=5450213213286189855&ad_unit=1234&custom_data=' + n.nonce + '&key_id=7&reward_amount=1&reward_item=points&timestamp=' + Date.now() + '&transaction_id=tx' + Date.now() + '&user_id=adssv';
  const sg = sign('sha256', Buffer.from(q.slice(0, q.indexOf('&key_id')) + q.slice(q.indexOf('&key_id'))), { key: privateKey, dsaEncoding: 'der' }).toString('base64url');
  const bad = await fetch(BASE + '/admob-ssv?' + q + '&signature=' + sg.slice(0, -4) + 'AAAA&key_id=7');
  assert.equal(bad.status, 400, 'a forged signature is refused');
  const before = d1("SELECT bonus FROM users WHERE uid = 'adssv'")[0].bonus;
  const good = await fetch(BASE + '/admob-ssv?' + q + '&signature=' + sg + '&key_id=7');
  assert.equal(good.status, 200);
  assert.equal(d1("SELECT bonus FROM users WHERE uid = 'adssv'")[0].bonus - before, 15, 'points added by the verified callback');
  const done = await post({ op: 'adReward', idToken: tok('adssv'), nonce: n.nonce });
  assert.equal(done.ok, true, JSON.stringify(done));
  await fetch(BASE + '/admob-ssv?' + q + '&signature=' + sg + '&key_id=7'); // نفس النداء مرة تانية ما يضيف
  assert.equal(d1("SELECT bonus FROM users WHERE uid = 'adssv'")[0].bonus - before, 15, 'a replayed callback adds nothing');
  // بعد ما التحقق اشتغل: الطريقة القديمة بلا رمز ما بتضيف نقاط
  const old = await post({ op: 'adReward', idToken: tok('adssv2') });
  assert.equal(old.ok, false); assert.equal(old.error.code, 'update_app');
});
