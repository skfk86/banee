// اختبار: سحابة بانِي ما بتستضيف تطبيقات منشورة جديدة (والقديمة لحدي ما تنتهي)، ورابط آخر بناء بيظهر في نافذة الاعتماد بعد الرجوع
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/no-hosting';
fs.mkdirSync(OUT, { recursive: true });
const R = [], ok = (n, c, x) => R.push((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + x : ''));
const SCR = "App.screen({ id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true, render() { return `<div class=\"card\">طلباتي</div>`; } });";
(async () => {
  const b = await chromium.launch(), errors = [];
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, locale: 'ar', isMobile: true, hasTouch: true });
  await ctx.route(/gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'علوش', email: 'a@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);
  const mk = (id, extra) => p.evaluate(([id, code, extra]) => {
    const app = Object.assign({ id, name: 'متجر علوش', color: 'green', status: 'ready', approved: true, approvedVer: 1, ver: 1, date: Date.now(), desc: 'متجر', chat: [],
      ck: { screens: { home: code }, plan: { name: 'متجر علوش', icon: 'store', summary: '', auth: true, collections: [{ name: 'orders', fields: { userId: 'string', total: 'number' } }], screens: [{ id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true }] } } }, extra || {});
    S.apps = S.apps.filter(a => a.id !== id); S.apps.unshift(app); saveApps(); return true;
  }, [id, SCR, extra]);
  // ١) تطبيق جديد: ما في خيار استضافة، والمنشور يحفظ على الجهاز
  await mk('nh1', { hosted: true });
  const a1 = await p.evaluate(() => { openStudio('nh1'); stAndroid(); const m = document.querySelector('.modal-bg.on') || document; const t = m.textContent; const html = assemble(stApp(), { cloud: true });
    return { box: !!document.getElementById('an-host'), local: /البيانات على جهاز كل مستخدم/.test(t), link: /اربط مشروع Firebase/.test(t), cloud: !/"cloud":\s*\{/.test(html), legacy: hostLegacy(stApp()) }; });
  ok('new app: no Banee-cloud hosting checkbox', !a1.box, JSON.stringify(a1));
  ok('new app: told data stays on each device, can link own Firebase', a1.local && a1.link, JSON.stringify(a1));
  ok('new app: exported app has no Banee cloud', a1.cloud && !a1.legacy, JSON.stringify(a1));
  await p.evaluate(() => { const e = document.querySelector('.modal-bg.on .an-cloud'); if (e) e.scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(500); await p.screenshot({ path: path.join(OUT, 'new-app.png') });
  // ٢) تطبيق اتنشر قبل الإيقاف: يفضل شغال لحدي ما تنتهي مدته، وبيوري التاريخ
  await p.evaluate(() => { document.querySelectorAll('.modal-bg.on').forEach(m => m.classList.remove('on')); });
  await mk('nh2', { hosted: true, hostId: 'shot_nh2p', hostOwner: 'shot', hostAt: Date.now() - 30 * 864e5 });
  const a2 = await p.evaluate(() => { openStudio('nh2'); stAndroid(); const t = (document.querySelector('.modal-bg.on') || document).textContent; const html = assemble(stApp(), { cloud: true });
    return { ends: /تنتهي/.test(t), legacy: hostLegacy(stApp()), cloud: /shot_nh2p/.test(html) }; });
  ok('old hosted app keeps working and shows end date', a2.ends && a2.legacy && a2.cloud, JSON.stringify(a2));
  await p.evaluate(() => { const e = document.querySelector('.modal-bg.on .an-cloud'); if (e) e.scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(500); await p.screenshot({ path: path.join(OUT, 'old-hosted.png') });
  const a3 = await p.evaluate(() => { const a = stApp(); a.hostUntil = Date.now() - 1000; const html = assemble(a, { cloud: true }); return { legacy: hostLegacy(a), cloud: /shot_nh2p/.test(html) }; });
  ok('after the end date: no Banee cloud in the exported app', !a3.legacy && !a3.cloud, JSON.stringify(a3));
  // ٣) رابط آخر بناء يظهر في نافذة الاعتماد بعد الرجوع
  await p.evaluate(() => { document.querySelectorAll('.modal-bg.on').forEach(m => m.classList.remove('on')); });
  await mk('nh3', { apkBuild: { id: 'abcdefghij0123456789', at: Date.now() - 3600e3, url: 'https://old.example/app.apk' } });
  const a4 = await p.evaluate(async () => {
    window.proxyMode = () => true; window.proxyCall = () => Promise.resolve({ ok: true, state: 'ready', url: 'https://new.example/app.apk', files: { 'app.apk': 'https://new.example/app.apk' } });
    openStudio('nh3'); stApproveOpen(); await new Promise(r => setTimeout(r, 600));
    const slot = document.querySelector('#ap-content [data-apk-slot]'); return { shown: slot && !slot.hidden, txt: slot ? slot.textContent : '', href: slot && slot.querySelector('a') ? slot.querySelector('a').href : '' };
  });
  ok('approved app shows the last build download link', a4.shown && /تحميل APK/.test(a4.txt) && /new\.example/.test(a4.href), JSON.stringify(a4));
  await p.screenshot({ path: path.join(OUT, 'approve-link.png') });
  const a5 = await p.evaluate(async () => { const a = stApp(); a.apkBuild.at = Date.now() - 9 * 864e5; stApproveOpen(); await new Promise(r => setTimeout(r, 300)); const slot = document.querySelector('#ap-content [data-apk-slot]'); return slot ? slot.textContent : ''; });
  ok('old link (over 7 days) explains instead of vanishing', /انتهت صلاحية/.test(a5), a5);
  const a6 = await p.evaluate(async () => { const a = stApp(); a.apkBuild.at = Date.now(); window.proxyCall = () => Promise.reject(new Error('net')); stApproveOpen(); await new Promise(r => setTimeout(r, 400)); const slot = document.querySelector('#ap-content [data-apk-slot]'); return slot ? slot.textContent : ''; });
  ok('no network: says so with a retry instead of vanishing', /تأكد من اتصالك/.test(a6) && /أعد المحاولة/.test(a6), a6);
  ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
  fs.writeFileSync(path.join(OUT, 'result.txt'), R.join('\n') + '\n');
  console.log(R.join('\n'));
  await b.close();
})();
