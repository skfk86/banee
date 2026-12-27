// اختبار: أخطاء التطبيق المالي اللي بناه بانِي (عملة متضاربة، زر حفظ مقصوص، عنوان ووصف متزاحمين، اسم تبويب مقصوص)
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/agent-polish';
fs.mkdirSync(OUT, { recursive: true });
const R = [], ok = (n, c, x) => R.push((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + x : ''));
// شاشة بنفس أخطاء النموذج في لقطات علوش
const ADD = "App.screen({ id: 'add', route: '/', title: 'إضافة معاملة', icon: 'plus', nav: true, render() { return `<div style=\"display:flex;justify-content:space-between;gap:12px\"><h2>تسجيل معاملة مالية جديدة</h2><p class=\"muted\">أدخل تفاصيل الدخل أو المصروف بدقة</p></div><div class=\"field\"><label>المبلغ (ر.س)</label><input class=\"input\" placeholder=\"0.00\"></div><p id=\"sum\">${UI.money(15000)}</p><div style=\"display:flex;gap:10px;position:sticky;bottom:0\"><button class=\"btn ghost\" style=\"width:100%\">إلغاء</button><button class=\"btn\" id=\"save\"><i data-lucide=\"check\"></i>حفظ المعاملة</button></div>`; } });";
const CAT = "App.screen({ id: 'cats', route: '/cats', title: 'التصنيفات والميزانيات', icon: 'pie-chart', nav: true, render() { return `<div class=\"card\">الميزانية: ${UI.money(25000)}</div>`; } });";
const REP = "App.screen({ id: 'rep', route: '/rep', title: 'التقارير', icon: 'bar-chart-3', nav: true, render() { return `<div class=\"card\">التقارير</div>`; } });";
(async () => {
  const b = await chromium.launch(), errors = [];
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, locale: 'ar', timezoneId: 'Africa/Khartoum', isMobile: true, hasTouch: true });
  await ctx.route(/gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'علوش', email: 'a@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);
  const html = await p.evaluate(([a, c, r]) => {
    const plan = { name: 'مصاريفي', icon: 'wallet', summary: '', screens: [{ id: 'add', route: '/', title: 'إضافة معاملة', icon: 'plus', nav: true }, { id: 'cats', route: '/cats', title: 'التصنيفات والميزانيات', icon: 'pie-chart', nav: true }, { id: 'rep', route: '/rep', title: 'التقارير', icon: 'bar-chart-3', nav: true }] };
    const app = { id: 'fin1', name: 'مصاريفي', color: 'green', status: 'ready', ver: 1, date: Date.now(), chat: [], ck: { screens: { add: a, cats: c, rep: r }, plan } };
    return assemble(app, { cloud: true });
  }, [ADD, CAT, REP]);
  const ap = await ctx.newPage(); ap.on('pageerror', e => errors.push('app: ' + e.message));
  await ap.setContent(html, { waitUntil: 'domcontentloaded' }); await ap.waitForTimeout(2500);
  const m = await ap.evaluate(() => {
    const t = document.body.innerText, save = document.getElementById('save'), h2 = document.querySelector('.screen h2'), pp = h2 && h2.parentElement.querySelector('p');
    const navs = [...document.querySelectorAll('.nav-item > span')].map(s => ({ t: s.textContent, cut: s.scrollWidth > s.clientWidth + 1 }));
    return { rs: /ر\.س/.test(t), js: (t.match(/ج\.س/g) || []).length, saveW: save ? Math.round(save.getBoundingClientRect().width) : 0, saveCut: save ? save.scrollWidth > save.clientWidth + 1 : true,
      pBelow: h2 && pp ? pp.getBoundingClientRect().top >= h2.getBoundingClientRect().bottom - 2 : false, navs };
  });
  ok('one currency in the whole app (no ر.س in a ج.س app)', !m.rs && m.js >= 2, JSON.stringify(m));
  ok('save button not clipped next to a wide cancel button', m.saveW >= 120 && !m.saveCut, 'width ' + m.saveW);
  ok('title and description no longer crammed side by side', m.pBelow, JSON.stringify(m));
  ok('bottom tab labels short and not cut', m.navs.length === 3 && m.navs.every(n => !n.cut) && m.navs.some(n => n.t === 'التصنيفات'), JSON.stringify(m.navs));
  await ap.screenshot({ path: path.join(OUT, 'finance-add.png') });
  ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
  fs.writeFileSync(path.join(OUT, 'result.txt'), R.join('\n') + '\n');
  console.log(R.join('\n'));
  await b.close();
})();
