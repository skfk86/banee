// اختبار: تجهيز مشروع أندرويد ما يعلّق لو الجهاز ضعيف، والحفظ على أندرويد على دفعات بدون فتح المشاركة براها، وزر نسخ رابط APK
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/download-fix';
fs.mkdirSync(OUT, { recursive: true });
const R = [], ok = (n, c, x) => R.push((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + x : ''));
const SCR = "App.screen({ id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true, render() { return `<div class=\"card\">مرحبا</div>`; } });";
(async () => {
  const b = await chromium.launch(), errors = [];
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, locale: 'ar', isMobile: true, hasTouch: true });
  await ctx.route(/gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'علوش', email: 'a@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);
  await p.evaluate(([code]) => {
    const app = { id: 'dl1', name: 'متجر علوش', color: 'green', status: 'ready', approved: true, approvedVer: 1, ver: 1, date: Date.now(), desc: 'متجر', chat: [],
      ck: { screens: { home: code }, plan: { name: 'متجر علوش', icon: 'store', summary: '', screens: [{ id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true }] } } };
    S.apps = S.apps.filter(a => a.id !== app.id); S.apps.unshift(app); saveApps();
  }, [SCR]);
  // ١) toBlob يرجّع null (جهاز ذاكرته ضيقة): زمان كان بيعلّق للأبد
  const r1 = await p.evaluate(async () => {
    const orig = HTMLCanvasElement.prototype.toBlob; HTMLCanvasElement.prototype.toBlob = function(cb){ setTimeout(() => cb(null), 5); };
    const t0 = Date.now(); let res, err;
    try { res = await Promise.race([projectImages(findApp('dl1')), new Promise((_, j) => setTimeout(() => j(new Error('HANG')), 20000))]); } catch (e) { err = e.message; }
    HTMLCanvasElement.prototype.toBlob = orig;
    return { n: res ? res.length : 0, png: res ? res.every(u => u[0] === 0x89 && u[1] === 0x50) : false, err, ms: Date.now() - t0 };
  });
  ok('weak device (toBlob null): images still made, no hang', r1.n === 5 && r1.png && !r1.err, JSON.stringify(r1));
  // ٢) لا toBlob ولا toDataURL: خطأ واضح بدل التعليق، والمقاس الكبير بيتجرّب أصغر
  const r2 = await p.evaluate(async () => {
    const o1 = HTMLCanvasElement.prototype.toBlob, o2 = HTMLCanvasElement.prototype.toDataURL, sizes = [];
    HTMLCanvasElement.prototype.toBlob = function(cb){ sizes.push(this.width); setTimeout(() => cb(null), 5); };
    HTMLCanvasElement.prototype.toDataURL = function(){ if (this.width > 2048) throw new Error('oom'); return o2.apply(this, arguments); };
    let res, err; try { res = await projectImages(findApp('dl1')); } catch (e) { err = e.message; }
    HTMLCanvasElement.prototype.toBlob = o1; HTMLCanvasElement.prototype.toDataURL = o2;
    return { n: res ? res.length : 0, err, tried: sizes.filter(x => x > 1100) };
  });
  ok('big splash falls back to a smaller size', r2.n === 5 && r2.tried.indexOf(2732) > -1 && r2.tried.indexOf(2048) > -1, JSON.stringify(r2));
  const r3 = await p.evaluate(async () => {
    const o1 = HTMLCanvasElement.prototype.toBlob, o2 = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toBlob = function(cb){ setTimeout(() => cb(null), 5); }; HTMLCanvasElement.prototype.toDataURL = function(){ throw new Error('oom'); };
    let err; try { await canvasBytes(drawIcon(findApp('dl1'), 512)); } catch (e) { err = e.message; }
    HTMLCanvasElement.prototype.toBlob = o1; HTMLCanvasElement.prototype.toDataURL = o2; return err || '';
  });
  ok('no memory at all: clear error instead of hanging', /ذاكرة الجهاز/.test(r3), r3);
  // ٣) أندرويد: الحفظ على دفعات، نسخة في المستندات، ولا مشاركة براها
  const r4 = await p.evaluate(async () => {
    const calls = [], store = {};
    window.Capacitor = { isNativePlatform: () => true, Plugins: {
      Filesystem: {
        writeFile: o => { calls.push(['write', o.directory, o.data.length]); store[o.path] = atob(o.data); return Promise.resolve({ uri: 'file:///c/' + o.path }); },
        appendFile: o => { calls.push(['append', o.data.length]); store[o.path] += atob(o.data); return Promise.resolve(); },
        getUri: o => Promise.resolve({ uri: 'file:///cache/' + o.path }),
        copy: o => { calls.push(['copy', o.toDirectory, o.to]); return Promise.resolve({ uri: 'file:///docs/' + o.to }); } },
      Share: { share: o => { calls.push(['share']); return Promise.resolve(); } } } };
    const big = new Uint8Array(1200000); for (let i = 0; i < big.length; i++) big[i] = (i * 7) & 255;
    const r = await saveFile('mtjr-android.zip', new Blob([big]));
    const got = store['exports/mtjr-android.zip'], same = got && got.length === big.length && [0, 393215, 393216, 1199999].every(i => got.charCodeAt(i) === big[i]);
    const toast = document.querySelector('.toast.file-saved'); const txt = toast ? toast.textContent : '';
    const shareBtn = toast && toast.querySelector('button');
    const autoShared = calls.some(c => c[0] === 'share');
    if (shareBtn) shareBtn.click(); await new Promise(z => setTimeout(z, 50));
    delete window.Capacitor;
    return { chunks: calls.filter(c => c[0] === 'write' || c[0] === 'append').length, same, copied: calls.some(c => c[0] === 'copy' && c[1] === 'DOCUMENTS'), autoShared, sharedOnTap: calls.some(c => c[0] === 'share'), txt, where: r.where };
  });
  ok('android: file written in chunks and byte-exact', r4.chunks >= 4 && r4.same, JSON.stringify(r4));
  ok('android: copy kept in Documents/Banee and user told where', r4.copied && /المستندات\/Banee/.test(r4.txt), r4.txt);
  ok('android: no share sheet opens by itself; share only on tap', !r4.autoShared && r4.sharedOnTap, JSON.stringify(r4));
  await p.waitForTimeout(300); await p.screenshot({ path: path.join(OUT, 'saved-android.png') });
  // ٤) فشل الحفظ: رسالة واضحة والزر ما يعلّق
  const r5 = await p.evaluate(async () => {
    window.Capacitor = { isNativePlatform: () => true, Plugins: { Filesystem: { writeFile: () => Promise.reject(new Error('No space left')), appendFile: () => Promise.resolve(), getUri: () => Promise.resolve({}), copy: () => Promise.resolve() } } };
    let failed = false; try { await saveFile('x.zip', new Blob([new Uint8Array(10)])); } catch (e) { failed = true; }
    const t = document.querySelector('.toast'); delete window.Capacitor; return { failed, txt: t ? t.textContent : '' };
  });
  ok('save failure: clear message', r5.failed && /تعذّر حفظ الملف/.test(r5.txt), JSON.stringify(r5));
  // ٥) زر «تحميل مشروع zip» كامل في المتصفح ينتهي ومايعلّق
  const r6 = await p.evaluate(async () => {
    openStudio('dl1'); stAndroid(); await new Promise(z => setTimeout(z, 300));
    stAndroidZip(false);
    for (let i = 0; i < 80 && ST.zipBusy; i++) await new Promise(z => setTimeout(z, 250));
    const g = document.getElementById('an-go'); return { busy: !!ST.zipBusy, btn: g ? g.textContent : '', zip: window._lastZip ? window._lastZip.size : 0 };
  });
  ok('zip export finishes (button not stuck)', !r6.busy && r6.zip > 1000 && /تم الحفظ/.test(r6.btn), JSON.stringify(r6));
  // ٦) رابط APK: زر نسخ الرابط لو التحميل وقف
  const r7 = await p.evaluate(async () => {
    document.querySelectorAll('.modal-bg.on').forEach(m => m.classList.remove('on'));
    const a = findApp('dl1'); a.apkBuild = { id: 'abcdefghij0123456789', at: Date.now(), url: 'https://old.example/app.apk' };
    window.proxyMode = () => true; window.proxyCall = () => Promise.resolve({ ok: true, state: 'ready', url: 'https://github.com/x/y/releases/download/apk-1/app.apk' });
    stApproveOpen(); await new Promise(z => setTimeout(z, 500));
    const slot = document.querySelector('#ap-content [data-apk-slot]'), cb = slot && slot.querySelector('button[data-u]');
    return { copyBtn: !!cb, u: cb ? cb.getAttribute('data-u') : '' };
  });
  ok('APK link has a copy-link fallback', r7.copyBtn && /app\.apk/.test(r7.u), JSON.stringify(r7));
  await p.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.remove()));
  await p.screenshot({ path: path.join(OUT, 'apk-link.png') });
  // ٧) البناء خلص وانت برّه التطبيق: الرابط يظهر طوالي لما ترجع (بدل ١٥ ثانية تحت «يبني…»)
  const r8 = await p.evaluate(async () => {
    document.querySelectorAll('.modal-bg.on').forEach(m => m.classList.remove('on'));
    const a = findApp('dl1'); a.apkBuild = { id: 'zzzzzzzzzz0123456789', at: Date.now() }; APK_POLL = '';
    window.proxyCall = () => Promise.resolve({ ok: true, state: 'ready', url: 'https://github.com/x/y/releases/download/apk-2/app.apk' });
    stApproveOpen(); await new Promise(z => setTimeout(z, 600));
    const slot = document.querySelector('#ap-content [data-apk-slot]'); return { txt: slot ? slot.textContent : '', url: a.apkBuild.url || '' };
  });
  ok('finished while away: link shows at once on return', /تحميل APK/.test(r8.txt) && /apk-2/.test(r8.url), JSON.stringify(r8));
  // ٨) صف «لوحة تطبيقاتي على الويب» وطريقة الدخول «من الموقع»: بس لصاحب تطبيق مستضاف قديماً ومدته باقية
  const r9 = await p.evaluate(() => {
    document.querySelectorAll('.modal-bg.on').forEach(m => m.classList.remove('on'));
    const a = findApp('dl1'); delete a.hosted; delete a.hostId; renderApps();
    const hidden1 = document.getElementById('web-dash').hidden;
    const box1 = adminEntryBox(a), entry1 = (a.adminEntry = 'web', adminEntryOf(a));
    a.hosted = true; a.hostId = 'shot_dl1p'; a.hostUntil = Date.now() + 100 * 864e5; renderApps();
    const hidden2 = document.getElementById('web-dash').hidden, sub = document.getElementById('web-dash-sub').textContent, box2 = adminEntryBox(a), entry2 = adminEntryOf(a);
    a.hostUntil = Date.now() - 1000; renderApps(); const hidden3 = document.getElementById('web-dash').hidden;
    delete a.hosted; delete a.hostId; delete a.hostUntil; delete a.adminEntry; renderApps();
    return { hidden1, web1: /من الموقع/.test(box1), entry1, hidden2, sub, web2: /من الموقع/.test(box2), entry2, hidden3 };
  });
  ok('web dashboard row hidden without a hosted app', r9.hidden1 && r9.hidden3, JSON.stringify(r9));
  ok('web dashboard row shown with end date for an old hosted app', !r9.hidden2 && /اربط Firebase/.test(r9.sub), JSON.stringify(r9));
  ok('admin entry «from the site» only for an old hosted app', !r9.web1 && r9.entry1 === 'tap' && r9.web2 && r9.entry2 === 'web', JSON.stringify(r9));
  ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
  fs.writeFileSync(path.join(OUT, 'result.txt'), R.join('\n') + '\n');
  console.log(R.join('\n'));
  await b.close();
})();
