// اختبار «ما الجديد» ورسالة التقييم: «ما الجديد» تظهر مرة بعد التحديث (لا عند أول تثبيت) ولها صف دائم في حسابي،
// ورسالة التقييم تظهر مرة واحدة فقط في عمر التطبيق، وأي ضغطة تخفيها نهائياً
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/r2i-whatsnew';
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
    const on = id => document.getElementById(id).classList.contains('on');
    const oc = window.Capacitor, ow = window.open; let opened = '';
    window.open = (u) => { opened = u; return null; };
    const nat = (build) => { window.Capacitor = { isNativePlatform: () => true, Plugins: { App: { getInfo: () => Promise.resolve({ version: '1.0.' + build, build: String(build) }) } } }; };
    const out = {};
    document.querySelectorAll('.modal-bg.on').forEach(m => m.classList.remove('on'));
    // أول تثبيت: ما في «ما الجديد»
    localStorage.removeItem('bseen_build'); nat(WHATS_NEW.v);
    out.fresh = await whatsNewCheck(); await wait(1500); out.freshOpen = on('wn-modal'); out.seenAfterFresh = localStorage.getItem('bseen_build');
    // تحديث من نسخة أقدم: تظهر مرة
    localStorage.setItem('bseen_build', String(WHATS_NEW.v - 3));
    out.upd = await whatsNewCheck(); await wait(1500); out.updOpen = on('wn-modal'); out.items = document.querySelectorAll('#wn-list li').length;
    closeModal('wn-modal'); await wait(300);
    out.again = await whatsNewCheck(); await wait(1500); out.againOpen = on('wn-modal');
    out.row = [...document.querySelectorAll('#s-prof .sitem')].some(x => /ما الجديد/.test(x.textContent));
    // التقييم: مرة واحدة فقط
    WN_SHOWN = false; localStorage.removeItem('brate_done'); localStorage.setItem('bfirst', String(Date.now() - 4 * 86400000)); localStorage.setItem('bwins', '2');
    out.rate1 = rateCheck(); await wait(2800); out.rateOpen = on('rate-modal');
    rateGo(true); await wait(300); out.rateClosed = !on('rate-modal'); out.opened = opened;
    out.rate2 = rateCheck(); await wait(2800); out.rateOpen2 = on('rate-modal');
    // قبل ٣ أيام: ما تظهر
    localStorage.removeItem('brate_done'); localStorage.setItem('bfirst', String(Date.now() - 3600000));
    out.early = rateCheck();
    window.Capacitor = oc; window.open = ow; WN_SHOWN = false;
    return out;
  });
  ok('first install does not show «what is new», only records the version', !r.fresh && !r.freshOpen && !!r.seenAfterFresh, JSON.stringify(r));
  ok('after an update «what is new» shows once with its notes', r.upd && r.updOpen && r.items >= 3 && !r.again && !r.againOpen, JSON.stringify(r));
  ok('«what is new» is always reachable from the account screen', r.row);
  ok('the rating message shows once, and any press hides it for good', r.rate1 && r.rateOpen && r.rateClosed && /play\.google\.com\/store\/apps\/details\?id=com\.alloush\.banee/.test(r.opened) && !r.rate2 && !r.rateOpen2, JSON.stringify(r));
  ok('the rating message does not show in the first days', !r.early);

  ok('no page errors', !errors.length, errors.join(' | ').slice(0, 300));
  fs.writeFileSync(OUT + '/result.txt', R.join('\n') + '\n');
  console.log(R.join('\n'));
  await b.close();
  if (R.some(x => x.startsWith('FAIL'))) process.exit(1);
})().catch(e => { fs.writeFileSync(OUT + '/result.txt', 'CRASH ' + e.stack); console.log('CRASH', e); process.exit(1); });
