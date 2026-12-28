// اختبار الدفعة ٤ (جودة التطبيقات المبنية): التاريخ بلا «Invalid Date»، حارس التخطيط داخل النوافذ السفلية، الدفع بلا تسجيل دخول
// وخيار واحد مختار ووعد ما بيعلّق، حالة لوحة الإدارة من عقد البيانات، إعادة المحاولة بدل الهيكل الرمادي، ونفس سلوك المعاينة والسحابة
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/b4-apps';
fs.mkdirSync(OUT, { recursive: true });
const R = [], ok = (n, c, x) => R.push((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + x : ''));
const HOME = "window.T = { UI, Pay, DB, Store, App, Data: typeof Data !== 'undefined' ? Data : null };\nApp.screen({ id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true, render() { return `<div class=\"card\">مرحبا</div>`; } });";
const FAIL = "App.screen({ id: 'bad', route: '/bad', title: 'بيانات', icon: 'list', nav: true, render() { return `<div class=\"section\"><div id=\"lst\" class=\"list\">${UI.skeleton(3)}</div></div>`; }, async mount(el) { await new Promise(r => setTimeout(r, 50)); throw new Error('network'); } });";
(async () => {
  const b = await chromium.launch(), errors = [];
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, locale: 'ar', timezoneId: 'Africa/Khartoum', isMobile: true, hasTouch: true });
  await ctx.route(/gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'علوش', email: 'a@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);
  const html = await p.evaluate(([h, f]) => {
    const plan = { name: 'متجري', icon: 'store', summary: '', auth: false,
      payments: { methods: ['cod', 'bankak'], currency: 'ج.س' },
      collections: [{ name: 'orders', fields: { userId: 'string', userName: 'string', amount: 'number', title: 'string', items: 'array', method: 'string', receipt: 'string', status: 'string' } }],
      statuses: { orders: ['new', 'accepted', 'done', 'cancelled'] },
      screens: [{ id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true }, { id: 'bad', route: '/bad', title: 'بيانات', icon: 'list', nav: true }] };
    const app = { id: 'b4a', name: 'متجري', color: 'green', status: 'ready', ver: 1, date: Date.now(), chat: [], adminPin: '4321', ck: { screens: { home: h, bad: f }, plan } };
    return assemble(app, {});
  }, [HOME, FAIL]);
  const ap = await ctx.newPage(); ap.on('pageerror', e => errors.push('app: ' + e.message));
  // من ملف (مش setContent): صفحة about:blank ما فيها localStorage، فالحفظ كان بيضيع بصمت
  const AF = path.resolve(OUT, 'app.html'); fs.writeFileSync(AF, html);
  await ap.goto('file://' + AF, { waitUntil: 'domcontentloaded' }); await ap.waitForTimeout(2500);
  try { fs.unlinkSync(AF); } catch (e) {}

  // ١) التواريخ
  const d = await ap.evaluate(() => { const U = T.UI; return { none: U.date(undefined), bad: U.date('abc'), time: U.time(null), ts: U.date({ seconds: 1700000000 }), two: U.ago(Date.now() - 2 * 86400000 - 5000), one: U.ago(Date.now() - 3600 * 1000 - 5000), old: U.ago(Date.now() - 90 * 86400000), fut: U.ago(Date.now() + 5 * 86400000), agoBad: U.ago('') }; });
  ok('dates: missing or bad dates show a dash, never Invalid Date', d.none === '—' && d.bad === '—' && d.time === '—' && d.agoBad === '—' && /2023/.test(d.ts), JSON.stringify(d));
  ok('ago: natural Arabic (يومين، ساعة) and a date for old or future', d.two === 'منذ يومين' && d.one === 'منذ ساعة' && !/منذ/.test(d.old) && !/منذ/.test(d.fut), JSON.stringify(d));

  // ٢) حارس التخطيط داخل النافذة السفلية: زر الحفظ ما يتقص جنب زر عريض
  const g = await ap.evaluate(() => { const s = T.UI.sheet('<h3>إضافة</h3><div style="display:flex;gap:10px"><button class="btn btn-ghost" style="width:100%">إلغاء</button><button class="btn btn-primary" id="sv">حفظ المعاملة الجديدة</button></div>'); const sv = s.querySelector('#sv'); const r = { w: Math.round(sv.getBoundingClientRect().width), cut: sv.scrollWidth > sv.clientWidth + 1 }; T.UI.closeSheet(); return r; });
  ok('layout guard works inside bottom sheets (save button not clipped)', g.w >= 120 && !g.cut, JSON.stringify(g));

  // ٣) نافذة التأكيد: القفل من الخلفية يرجّع false بدل ما يعلّق
  const c = await ap.evaluate(async () => { const pr = T.UI.confirm('متأكد؟'); document.getElementById('sheet').click(); return await Promise.race([pr, new Promise(r => setTimeout(() => r('HANG'), 1500))]); });
  ok('confirm closed from the backdrop resolves false', c === false, String(c));

  // ٤) الدفع: خيار واحد مختار، القفل يرجّع null، والطلب بلا تسجيل دخول ينجح
  const pay = await ap.evaluate(async () => {
    const pr = T.Pay.checkout({ amount: 500, title: 'قميص' });
    const picked = document.querySelectorAll('#pm .choice.picked').length, pm = (document.querySelector('#pm .choice.picked') || {}).dataset;
    document.getElementById('sheet').click();
    const closed = await Promise.race([pr, new Promise(r => setTimeout(() => r('HANG'), 1500))]);
    const pr2 = T.Pay.checkout({ amount: 700, title: 'حذاء' });
    document.querySelector('[data-act=pay]').click();
    const id = await Promise.race([pr2, new Promise(r => setTimeout(() => r('HANG'), 3000))]);
    const orders = await T.DB.list('orders');
    return { picked, first: pm && pm.m, closed, id: typeof id === 'string' ? 'ok' : String(id), n: orders.length, uid: orders[0] && orders[0].userId, status: orders[0] && orders[0].status };
  });
  ok('checkout: exactly one payment method is selected', pay.picked === 1 && pay.first === 'cod', JSON.stringify(pay));
  ok('checkout: closing the sheet returns null instead of hanging', pay.closed === null, JSON.stringify(pay));
  ok('checkout works in an app without sign-in (device id)', pay.id === 'ok' && pay.n === 1 && !!pay.uid && pay.status === 'new', JSON.stringify(pay));

  // ٥) لوحة الإدارة: الحالة تتكتب بقيمة العقد (accepted) وتتعرض بالعربي
  const ad = await ap.evaluate(async () => {
    T.Store.set('admin_pin', '4321'); T.App.go('/admin/orders'); await new Promise(r => setTimeout(r, 900));
    const edit = document.querySelector('#ad-items [data-act=ad-edit]'); if (edit) edit.click(); await new Promise(r => setTimeout(r, 400));
    const sel = document.getElementById('af-status');
    if (!sel) return { err: 'no select', html: (document.querySelector('#ad-items') || {}).innerHTML?.slice(0, 200) };
    const opts = [...sel.options].map(o => [o.value, o.textContent]);
    sel.value = 'accepted'; document.querySelector('.sheet [data-r="1"]').click(); await new Promise(r => setTimeout(r, 600));
    const o = (await T.DB.list('orders'))[0];
    return { opts, saved: o.status, shown: (document.querySelector('#ad-items .item-sub') || {}).textContent };
  });
  ok('admin panel writes the contract status value and shows the Arabic label', ad.saved === 'accepted' && ad.opts && ad.opts.some(x => x[0] === 'accepted' && x[1] !== 'accepted') && /مقبول/.test(ad.shown || ''), JSON.stringify(ad));

  // ٦) فشل التحميل: زر «أعد المحاولة» بدل الهيكل الرمادي للأبد
  const rt = await ap.evaluate(async () => { T.App.go('/bad'); await new Promise(r => setTimeout(r, 800)); return { sk: document.querySelectorAll('.screen .sk-card').length, retry: !!document.querySelector('.screen [data-act=__retry]') }; });
  ok('failed load shows a retry button instead of endless skeletons', rt.sk === 0 && rt.retry, JSON.stringify(rt));

  // ٧) المعاينة زي السحابة: مقارنة صارمة ("5" ما تساوي 5)
  const st = await ap.evaluate(async () => { await T.DB.add('items', { n: 5 }); const a = await T.DB.list('items', { where: ['n', '==', '5'] }); const b2 = await T.DB.list('items', { where: ['n', '==', 5] }); return { str: a.length, num: b2.length }; });
  ok('preview filter is strict like the cloud database', st.str === 0 && st.num === 1, JSON.stringify(st));

  await ap.screenshot({ path: path.join(OUT, 'app.png') });
  const own = errors.filter(e => !/firebase|Firebase|gstatic|fetch|network|Failed to fetch|ERR_|live-swap/.test(e));
  ok('no page errors', own.length === 0, own.slice(0, 3).join(' | '));
  fs.writeFileSync(path.join(OUT, 'result.txt'), R.join('\n') + '\n');
  console.log(R.join('\n'));
  await b.close();
})().catch(e => { fs.writeFileSync(OUT + '/result.txt', 'CRASH ' + e.stack); console.log('CRASH', e); });
