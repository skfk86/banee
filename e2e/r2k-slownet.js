// اختبار الفتح مع شبكة بطيئة: لو ملف الحساب ما وصل من الخادم خلال ٥ ثواني، بانِي يفتح بآخر ملف محفوظ ومشاريع الجهاز تظهر،
// ولما يصل الملف يتحدّث في الخلفية. وأول دخول (بلا ملف محفوظ) ينتظر الخادم كالعادة
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/r2k-slownet';
fs.mkdirSync(OUT, { recursive: true });
const R = [], ok = (n, c, x) => R.push((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + x : ''));
(async () => {
  const b = await chromium.launch(), errors = [];
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, locale: 'ar', isMobile: true, hasTouch: true });
  await ctx.route(/gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'علوش', email: 'a@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);

  const r = await p.evaluate(async () => {
    const wait = ms => new Promise(x => setTimeout(x, ms));
    const oFB = window.FB, ofd = window.fdoc, oll = window.loadLocalApps, ocs = window.cloudSyncOn; let release = null;
    window.FB = { f: { getDoc: () => new Promise(res => { release = () => res({ exists: () => true, data: () => ({ name: 'علوش', plan: 'pro', appsLocal: true, fresh: 1 }) }); }), setDoc: () => Promise.resolve(), getDocs: () => Promise.resolve({ docs: [] }) } };
    window.fdoc = function(){ return Array.prototype.join.call(arguments, '/'); };
    window.loadLocalApps = () => Promise.resolve([{ id: 'loc-a', name: 'مشروع محلي', status: 'ready', chat: [], ck: { plan: { screens: [] }, screens: {} } }]);
    window.cloudSyncOn = () => false;
    localStorage.setItem('bprofile_c_u9', JSON.stringify({ name: 'علوش', plan: 'free', appsLocal: true }));
    const t0 = Date.now(); let done = false, doneAt = 0;
    const pr = loadCloud({ uid: 'u9', email: 'a@x.com', providerData: [] }).then(() => { done = true; doneAt = Date.now() - t0; });
    await wait(6500);
    const out = { opened: done, ms: doneAt, plan: S.profile && S.profile.plan, apps: (S.apps || []).map(a => a.id).join(',') };
    release(); await wait(300);
    out.after = S.profile && S.profile.plan; out.fresh = !!(S.profile && S.profile.fresh);
    out.cached = JSON.parse(localStorage.getItem('bprofile_c_u9') || '{}').plan;
    // أول دخول بلا ملف محفوظ: ينتظر الخادم
    localStorage.removeItem('bprofile_c_u8'); let done2 = false;
    loadCloud({ uid: 'u8', email: 'b@x.com', providerData: [] }).then(() => { done2 = true; });
    await wait(5800); out.firstWaits = !done2; release(); await wait(300); out.firstDone = done2;
    window.FB = oFB; window.fdoc = ofd; window.loadLocalApps = oll; window.cloudSyncOn = ocs;
    return out;
  });
  ok('on a slow network the app opens with the saved profile after about 5 seconds, with the device projects', r.opened && r.ms < 6500 && r.plan === 'free' && /loc-a/.test(r.apps), JSON.stringify(r));
  ok('when the profile arrives later it replaces the saved one in the background', r.after === 'pro' && r.fresh && r.cached === 'pro', JSON.stringify(r));
  ok('a first sign-in with nothing saved still waits for the server', r.firstWaits && r.firstDone, JSON.stringify(r));

  ok('no page errors', !errors.length, errors.join(' | ').slice(0, 300));
  fs.writeFileSync(OUT + '/result.txt', R.join('\n') + '\n');
  console.log(R.join('\n'));
  await b.close();
  if (R.some(x => x.startsWith('FAIL'))) process.exit(1);
})().catch(e => { fs.writeFileSync(OUT + '/result.txt', 'CRASH ' + e.stack); console.log('CRASH', e); process.exit(1); });
