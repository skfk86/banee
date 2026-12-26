// اختبار: بانِي لكل العرب — العملة ووسيلة التحويل حسب بلد المستخدم، والمهارات بلا ربط بالسودان
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/arab-region';
fs.mkdirSync(OUT, { recursive: true });
const R = [], ok = (n, c, x) => R.push((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + x : ''));
const SCR = "App.screen({ id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true, render() { return `<div class=\"card\"><b>كيكة الشوكولاتة</b><p>${UI.money(2500)}</p><button class=\"btn\" id=\"buy\">اشترِ الآن</button></div>`; }, mount() { document.getElementById('buy').onclick = () => Pay.checkout({ amount: 2500, title: 'كيكة الشوكولاتة', items: [] }); } });";
async function region(tz, name) {
  const b = await chromium.launch(), errors = [];
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, locale: 'ar', timezoneId: tz, isMobile: true, hasTouch: true });
  await ctx.route(/gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'علوش', email: 'a@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);
  const r = await p.evaluate(([code]) => {
    const plan = { name: 'حلويات علوش', icon: 'store', summary: '', screens: [{ id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true }], payments: { methods: ['bankak', 'cod'], currency: REGION.cur, bankakAccount: '0912345678', bankakName: 'علوش' } };
    const app = { id: 'rg1', name: 'حلويات علوش', color: 'pink', status: 'ready', ver: 1, date: Date.now(), chat: [], ck: { screens: { home: code }, plan } };
    S.apps = S.apps.filter(a => a.id !== app.id); S.apps.unshift(app); saveApps();
    const html = assemble(app, { cloud: true }), skill = BUILTIN_SKILLS.find(s => s.id === 'bankak-payments'), pack = (typeof PACKS !== 'undefined' ? PACKS : []).find(x => x.id === 'sudan-ready');
    const tpl = APP_TEMPLATE;
    return { region: REGION, label: payLabel(plan.payments), html, tplClean: !/ج\.س|بنكك/.test(tpl), skillTitle: skill.title, skillBody: skill.body,
      preset: (typeof IDEAS !== 'undefined' ? '' : ''), plannerHasCur: ROLES.planner ? ROLES.planner.indexOf('"currency":"' + REGION.cur + '"') > -1 : null };
  }, [SCR]);
  // نفتح التطبيق المبني نفسه ونضغط «اشترِ»
  const ap = await ctx.newPage(); ap.on('pageerror', e => errors.push('app: ' + e.message));
  await ap.setContent(r.html, { waitUntil: 'domcontentloaded' }); await ap.waitForTimeout(2500);
  let sheet = '';
  try { await ap.click('#buy', { timeout: 4000 }); await ap.waitForTimeout(800); sheet = await ap.evaluate(() => document.body.innerText); } catch (e) { sheet = 'ERR ' + e.message; }
  await ap.screenshot({ path: path.join(OUT, name + '-checkout.png') });
  await b.close();
  return { r, sheet, errors };
}
(async () => {
  const sd = await region('Africa/Khartoum', 'sudan'), eg = await region('Africa/Cairo', 'egypt'), sa = await region('Asia/Riyadh', 'saudi'), xx = await region('Europe/Berlin', 'other');
  ok('Sudan keeps بنكك and ج.س', sd.r.region.cur === 'ج.س' && /تحويل عبر بنكك/.test(sd.sheet) && /ج\.س/.test(sd.sheet), JSON.stringify(sd.r.region) + ' | ' + sd.sheet.slice(0, 200));
  ok('Egypt gets إنستاباي and ج.م', eg.r.region.cur === 'ج.م' && /تحويل عبر إنستاباي/.test(eg.sheet) && /ج\.م/.test(eg.sheet) && !/بنكك|ج\.س/.test(eg.sheet), eg.sheet.slice(0, 200));
  ok('Saudi gets ر.س and plain bank transfer', sa.r.region.cur === 'ر.س' && /تحويل بنكي/.test(sa.sheet) && /ر\.س/.test(sa.sheet) && !/بنكك|ج\.س/.test(sa.sheet), sa.sheet.slice(0, 200));
  ok('outside Arab zones: $ and bank transfer, no Sudan names', xx.r.region.cur === '$' && !/بنكك|ج\.س/.test(xx.sheet), xx.sheet.slice(0, 200));
  ok('app template has no Sudan-only currency or bank', sd.r.tplClean);
  ok('payment skill is region-neutral', !/بنكك/.test(sd.r.skillTitle) && /أي بلد عربي/.test(sd.r.skillBody), sd.r.skillTitle);
  ok('planner example uses the user currency', eg.r.plannerHasCur !== false, String(eg.r.plannerHasCur));
  [sd, eg, sa, xx].forEach((x, i) => ok('no page errors (' + ['sd', 'eg', 'sa', 'xx'][i] + ')', !x.errors.length, x.errors.slice(0, 3).join(' | ')));
  fs.writeFileSync(path.join(OUT, 'result.txt'), R.join('\n') + '\n');
  console.log(R.join('\n'));
})();
