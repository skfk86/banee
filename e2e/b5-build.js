// اختبار الدفعة ٥ (خط البناء): APK التجربة بمفتاح التطبيق الثابت ورقم نسخة متزايد، وما بيولّد مفتاح جديد لتطبيق في المتجر مفتاحه مش في الجهاز،
// ومفتاح APK بيتحفظ بعد البناء، وتنبيه فشل الأيقونة، ورسالة الفشل من الخادم، و«التحديث الفوري» بعد بناء فعلي بس
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/b5-build';
fs.mkdirSync(OUT, { recursive: true });
const R = [], ok = (n, c, x) => R.push((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + x : ''));
(async () => {
  const b = await chromium.launch(), errors = [];
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, locale: 'ar', isMobile: true, hasTouch: true });
  await ctx.route(/gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'علوش', email: 'a@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);

  // ١) طلبات البناء: APK بمفتاح ورقم متزايد، والتطبيق المنشور بلا مفتاح في الجهاز يبني APK عادي بلا مفتاح جديد
  const r1 = await p.evaluate(async () => {
    const calls = [], metas = [];
    const oPoll = window.apkPoll; window.proxyMode = () => true; window.APK_POLL = ''; window.apkPoll = () => {};
    window.FB = window.FB || {}; FB.auth = { currentUser: { uid: 'u1' } };
    FB.f = { setDoc: (ref, d) => { if (d && d.owner) metas.push(d); return Promise.resolve(); } };
    window.fdoc = (...a) => a.join('/');
    const op = window.proxyCall; window.proxyCall = (b) => { calls.push(b); return Promise.resolve({ ok: true }); };
    const blob = new Blob(['zip']);
    const a1 = { id: 'k1', name: 'أ', signing: { k: 'ab'.repeat(32), kb: 'KB', vc: 4 } };
    await cloudApk(a1, blob, { mode: 'apk', appId: 'app.a', version: '1.2' }); APK_POLL = '';
    const a2 = { id: 'k2', name: 'ب' };
    await cloudApk(a2, blob, { mode: 'apk', appId: 'app.b' }); APK_POLL = '';
    const a3 = { id: 'k3', name: 'ج', playDone: true };
    await cloudApk(a3, blob, { mode: 'apk', appId: 'app.c' }); APK_POLL = '';
    window.proxyCall = op; window.apkPoll = oPoll;
    return { c: calls.map(x => ({ mode: x.mode, k: x.k ? x.k.length : 0 })), m: metas.map(x => ({ vc: x.vc, kb: !!x.kb })), b1: a1.apkBuild, b2k: a2.apkBuild && a2.apkBuild.k ? 64 : 0, b3k: a3.apkBuild && a3.apkBuild.k };
  });
  ok('APK test build uses the app key and the next version number', r1.c[0].mode === 'apk' && r1.c[0].k === 64 && r1.m[0].vc === 5 && r1.m[0].kb && r1.b1.vc === 5, JSON.stringify(r1));
  ok('first APK of a new app gets its own stable key', r1.c[1].k === 64 && r1.b2k === 64 && r1.m[1].vc === 1, JSON.stringify(r1));
  ok('a published app without its key here does not get a new key', r1.c[2].k === 0 && !r1.b3k && r1.m[2].vc === undefined, JSON.stringify(r1));

  // ٢) نهاية البناء: مفتاح APK بيتحفظ، وتنبيه الأيقونة، والتحديث الفوري بيتفتح بعد بناء فعلي
  const r2 = await p.evaluate(async () => {
    window.apkSlots = () => [document.getElementById('st-x') || (() => { const d = document.createElement('div'); d.id = 'st-x'; document.body.appendChild(d); return d; })()];
    const op = window.proxyCall; window.proxyCall = (b) => Promise.resolve(b.op === 'apkKeybox' ? { ok: true, keybox: 'NEWKB' } : { ok: true });
    const app = { id: 'f1', name: 'د', apkBuild: { id: 'b1', k: 'cd'.repeat(32), vc: 1, store: false } };
    S.apps.push(app);
    await apkFinish(app, 'b1', { state: 'ready', url: 'https://x/app.apk', files: { 'app.apk': 'https://x/app.apk' }, warn: ['icon_failed'] }, 1);
    window.proxyCall = op;
    const t = document.getElementById('st-x').textContent;
    return { signing: app.signing && { k: app.signing.k.length, kb: app.signing.kb, vc: app.signing.vc }, live: app.liveShipped, ready: /جاهز/.test(t), icon: /أيقونة/.test(t), url: app.apkBuild.url };
  });
  ok('the APK key is saved after the build, so the next APK installs over it', r2.signing && r2.signing.k === 64 && r2.signing.kb === 'NEWKB' && r2.signing.vc === 1 && r2.url, JSON.stringify(r2));
  ok('icon failure is shown to the owner', r2.ready && r2.icon, JSON.stringify(r2));
  ok('instant update unlocks only after a real build', r2.live === true, JSON.stringify(r2));

  // ٣) رسالة الفشل من الخادم بتظهر كما هي
  const r3 = await p.evaluate(async () => {
    const app = { id: 'f2', name: 'هـ', apkBuild: { id: 'b2' } }; S.apps.push(app);
    const op = window.proxyCall; window.proxyCall = () => Promise.resolve({ ok: true, state: 'failed', message: 'تعذّر بناء تطبيقك هذه المرة (خطأ أثناء التجميع). لم تُحتسب هذه المحاولة من حدك اليومي.' });
    const ot = window.setTimeout; window.setTimeout = (f) => ot(f, 0);
    apkPoll(app, 'b2', 1); await new Promise(r => ot(r, 300));
    window.setTimeout = ot; window.proxyCall = op;
    return document.getElementById('st-x').textContent;
  });
  ok('the server failure reason reaches the owner', /لم تُحتسب/.test(r3), r3.slice(0, 120));

  const own = errors.filter(e => !/firebase|Firebase|gstatic|fetch|network|Failed to fetch|ERR_/.test(e));
  ok('no page errors', own.length === 0, own.slice(0, 3).join(' | '));
  fs.writeFileSync(OUT + '/result.txt', R.join('\n') + '\n');
  console.log(R.join('\n'));
  await b.close();
})().catch(e => { fs.writeFileSync(OUT + '/result.txt', 'CRASH ' + e.stack); console.log('CRASH', e); });
