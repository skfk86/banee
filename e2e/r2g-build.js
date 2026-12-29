// اختبار دفعة و (خصوصية البناء السحابي): ملفات التطبيق المرفوعة تتمسح بعد البناء (نجح أو فشل) ويفضل سجل الملكية بلا ملف التوقيع،
// أول APK موقّع ينبّه إن النسخة القديمة لازم تتحذف، ورفع Play لتطبيق يحتاج إرسال يدوي للمراجعة يقول ذلك، وسير البناء ما يكشف المعرّف
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/r2g-build';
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
    window.apkSlots = () => [document.getElementById('st-x') || (() => { const d = document.createElement('div'); d.id = 'st-x'; document.body.appendChild(d); return d; })()];
    const oFB = window.FB; window.FB = window.FB || {}; const of = FB.f, oa = FB.auth, op = window.proxyCall, ofd = window.fdoc; const dels = [], sets = [];
    window.fdoc = function(){ return Array.prototype.join.call(arguments, '/'); };
    FB.auth = { currentUser: { uid: 'u1' } };
    FB.f = { deleteDoc: (pth) => { dels.push(pth); return Promise.resolve(); }, setDoc: (pth, d) => { sets.push([pth, d]); return Promise.resolve(); } };
    window.proxyCall = (q) => Promise.resolve(q.op === 'apkKeybox' ? { ok: true, keybox: 'NEWKB' } : { ok: true });
    // APK موقّع لأول مرة لتطبيق كانت له نسخ تجريبية قبل كده
    const app = { id: 'g1', name: 'ز', apkBuild: { id: 'b1', k: 'ab'.repeat(32), vc: 1, store: false, parts: 3, at: 5 } }; S.apps.push(app);
    await apkFinish(app, 'b1', { state: 'ready', url: 'https://x/app.apk', files: { 'app.apk': 'https://x/app.apk' } }, 1);
    await new Promise(x => setTimeout(x, 50));
    const t = document.getElementById('st-x').textContent;
    const res = { dels: dels.slice(), sets: sets.map(s => [s[0], Object.keys(s[1]).sort().join(',')]), uninstall: /احذفها أولاً/.test(t) };
    // بناء فاشل: الملفات تتمسح كمان
    dels.length = 0; sets.length = 0;
    const app2 = { id: 'g2', name: 'ح', apkBuild: { id: 'b2', parts: 2, at: 6 } }; S.apps.push(app2);
    window.proxyCall = () => Promise.resolve({ ok: true, state: 'failed', message: 'تعذّر بناء تطبيقك' });
    const ot = window.setTimeout; window.setTimeout = (fn) => { fn(); return 0; };
    try { apkPoll(app2, 'b2', 0); } catch (e) {}
    window.setTimeout = ot; await new Promise(x => setTimeout(x, 80));
    res.failDels = dels.slice();
    FB.f = of; FB.auth = oa; window.FB = oFB; window.proxyCall = op; window.fdoc = ofd; S.apps = S.apps.filter(a => a !== app && a !== app2);
    return res;
  });
  ok('after a build the uploaded parts are deleted', r.dels.length === 3 && r.dels.every(d => /^apk\/b1\/parts\/\d$/.test(d)), JSON.stringify(r));
  ok('the build record stays for the ownership check but keeps no files or encrypted key', r.sets.length === 1 && r.sets[0][0] === 'apk/b1' && r.sets[0][1] === 'createdAt,done,owner,parts', JSON.stringify(r.sets));
  ok('the first signed APK tells the owner to remove the old test copy first', r.uninstall, JSON.stringify(r));
  ok('a failed build also deletes the uploaded parts', r.failDels.length === 2, JSON.stringify(r.failDels));

  const src = fs.readFileSync('www/index.html', 'utf8');
  ok('Play upload that needs a manual send for review says so', /r\.review \?/.test(src) && /إرسال التغييرات للمراجعة/.test(src));
  const wf = fs.readFileSync('.github/workflows/cloud-apk.yml', 'utf8');
  ok('the public build run name no longer shows the build id', /run-name: apk \$\{\{ github\.event\.client_payload\.tag/.test(wf) && !/run-name: apk \$\{\{ github\.event\.client_payload\.id/.test(wf));
  ok('the build id is masked in all three jobs of the public log', (wf.match(/::add-mask::\$\(jq -r '\.client_payload\.id/g) || []).length === 3);
  ok('fetching the app parts retries on a network error', (wf.match(/--retry 4 --retry-all-errors/g) || []).length >= 2);
  const ops = fs.readFileSync('edge/src/ops.js', 'utf8');
  ok('the server sends a hashed run tag and retries a commit that Google will not send for review', /client_payload: k \? \{ id, mode, k, tag \}/.test(ops) && /changesNotSentForReview=true/.test(ops));

  ok('no page errors', !errors.length, errors.join(' | ').slice(0, 300));
  fs.writeFileSync(OUT + '/result.txt', R.join('\n') + '\n');
  console.log(R.join('\n'));
  await b.close();
  if (R.some(x => x.startsWith('FAIL'))) process.exit(1);
})().catch(e => { fs.writeFileSync(OUT + '/result.txt', 'CRASH ' + e.stack); console.log('CRASH', e); process.exit(1); });
