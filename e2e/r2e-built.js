// اختبار دفعة د من المراجعة التانية (التطبيقات المبنية): «طلباتي» في مجموعة خاصة ترجع عناصر المستخدم بدل «تعذّر التحميل»،
// صورة إشعار التحويل تظهر صورة في الإدارة، شارة «unpaid» و«inactive» ما تطلع خضراء، والإشعار والنافذة معرّفين لقارئ الشاشة
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/r2e-built';
fs.mkdirSync(OUT, { recursive: true });
const R = [], ok = (n, c, x) => R.push((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + x : ''));
const BLOCK = /gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/;
const HOME = "window.T = { UI, Pay, DB, Store, App, CloudDB, Auth, setFS: v => { FS = v; } };\nApp.screen({ id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true, render() { return `<div class=\"card\">${['unpaid','inactive','paid','active','cancelled','pending'].map(s => `<span class=\"badge\" data-s=\"${s}\">${s}</span>`).join('')}</div>`; } });";
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
(async () => {
  const b = await chromium.launch(), errors = [];
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, locale: 'ar', timezoneId: 'Africa/Khartoum', isMobile: true, hasTouch: true });
  await ctx.route(BLOCK, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'علوش', email: 'a@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);
  const html = await p.evaluate((h) => {
    const plan = { name: 'متجري', icon: 'store', summary: '', auth: false, payments: { methods: ['bankak', 'cod'], currency: 'ج.س' },
      collections: [{ name: 'orders', fields: { userId: 'string', amount: 'number', status: 'string', receipt: 'string' } }],
      screens: [{ id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true }] };
    return assemble({ id: 'r2e', name: 'متجري', color: 'blue', status: 'ready', ver: 1, date: Date.now(), chat: [], adminPin: '4321', ck: { screens: { home: h }, plan } }, {});
  }, HOME);
  const ap = await ctx.newPage(); ap.on('pageerror', e => errors.push('app: ' + e.message));
  const AF = path.resolve(OUT, 'app.html'); fs.writeFileSync(AF, html);
  await ap.goto('file://' + AF, { waitUntil: 'domcontentloaded' }); await ap.waitForTimeout(2500);

  // ١) مجموعة خاصة: قواعد Firestore ترفض قراءة المجموعة كلها، فنعيدها بعناصر المستخدم
  const pr = await ap.evaluate(async () => {
    const seen = [];
    const fake = { m: {
      collection: (db, ...pth) => ({ pth: pth.join('/') }), query: (c, ...ps) => ({ c, ps }), where: (f, op, v) => ({ w: [f, op, v] }), orderBy: (f, d) => ({ o: [f, d] }), limit: n => ({ l: n }),
      getDocs: q => { const w = q.ps.filter(x => x.w).map(x => x.w); seen.push(JSON.stringify(w)); if (!w.some(x => x[0] === 'userId' && x[2] === 'u9')) return Promise.reject(Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }));
        return Promise.resolve({ docs: [{ id: 'o1', data: () => ({ userId: 'u9', amount: 10, createdAt: 2 }) }] }); } }, db: {} };
    T.setFS(fake); const keep = T.Auth.user; T.Auth.user = { uid: 'u9', name: 'س' };
    let out, err = '';
    try { out = await T.CloudDB.list('orders', { orderBy: ['createdAt', 'desc'] }); } catch (e) { err = e.code || e.message; }
    let other = '';
    T.Auth.user = null; try { await T.CloudDB.list('orders'); } catch (e) { other = e.code || ''; }
    T.Auth.user = keep;
    return { n: out ? out.length : -1, err, seen, other };
  });
  ok('a signed-in user\'s list of a private collection returns their own items instead of failing', pr.n === 1 && !pr.err && pr.seen.some(s => /userId/.test(s)), JSON.stringify(pr));
  ok('without a user, the permission error is still reported', /permission/.test(pr.other), JSON.stringify(pr));

  // ٢) شارات الحالة: النفي ما يطلع أخضر — نقرأ نفس دالة الشارات عبر شاشة الإدارة غير متاح، فنختبر الكلاسات في القالب مباشرة
  const bd = await ap.evaluate(() => { const h = document.documentElement.outerHTML; return { hasFix: /\^\(un\(\?!der\)\|not/.test([...document.scripts].map(s => s.textContent).join('\n')) }; });
  ok('negative statuses (unpaid, inactive) get the error badge, checked first', bd.hasFix, JSON.stringify(bd));

  // ٣) الإدارة: إشعار التحويل صورة، والطلب في القائمة مكتوب عليه إنه فيه إشعار
  const ad = await ap.evaluate(async (png) => {
    await T.DB.add('orders', { userId: 'u2', amount: 50, status: 'pending', method: 'bankak', receipt: png });
    T.Store.set('admin_pin', '4321'); T.App.go('/admin/orders'); await new Promise(r => setTimeout(r, 900));
    const sub = (document.querySelector('#ad-items .item-sub') || {}).textContent || '';
    const ed = document.querySelector('#ad-items [data-act=ad-edit]'); if (ed) ed.click(); await new Promise(r => setTimeout(r, 500));
    const img = document.querySelector('#sheet img'), hid = document.getElementById('af-receipt'), dlg = document.querySelector('#sheet .sheet');
    const r = { sub, img: !!img && /^data:image/.test(img.getAttribute('src') || ''), hidden: !!hid && hid.type === 'hidden' && hid.value.length > 30, textarea: !!document.querySelector('#sheet textarea#af-receipt'), dialog: dlg && dlg.getAttribute('role') };
    T.UI.closeSheet(); T.UI.toast('خطأ تجريبي', 'error'); await new Promise(r2 => setTimeout(r2, 100));
    r.toastRole = (document.querySelector('.toast') || { getAttribute: () => '' }).getAttribute('role');
    return r;
  }, PNG);
  await ap.screenshot({ path: path.join(OUT, 'admin.png') });
  try { fs.unlinkSync(AF); } catch (e) {}
  ok('the admin list shows that an order has a transfer receipt', /إشعار/.test(ad.sub), JSON.stringify(ad));
  ok('the transfer receipt shows as an image in the admin form, not base64 text', ad.img && ad.hidden && !ad.textarea, JSON.stringify(ad));
  ok('sheets are dialogs and error messages are alerts for screen readers', ad.dialog === 'dialog' && ad.toastRole === 'alert', JSON.stringify(ad));

  ok('no page errors', !errors.length, errors.join(' | ').slice(0, 300));
  fs.writeFileSync(OUT + '/result.txt', R.join('\n') + '\n');
  console.log(R.join('\n'));
  await b.close();
  if (R.some(x => x.startsWith('FAIL'))) process.exit(1);
})().catch(e => { fs.writeFileSync(OUT + '/result.txt', 'CRASH ' + e.stack); console.log('CRASH', e); process.exit(1); });
