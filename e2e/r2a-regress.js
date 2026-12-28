// اختبار دفعة أ من المراجعة التانية (تراجعات الدفعات السبعة): قصّ المحادثة ما يزيح أزرار الاستوديو، البحث عن التطبيق بمعرّف نصي أو رقمي،
// نتيجة read الأخيرة كاملة للوكيل، الإشعار يتقفل باللمس والخطأ ما يتمسح، الرسائل المنتظرة ما تضيع بالخروج،
// وفي التطبيقات المبنية: معرّفات البيانات الأولية نصوص، المقارنة > بين نص ورقم، حالة الطلب في الإدارة، ونافذة الدفع أثناء الإرسال
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/r2a-regress';
fs.mkdirSync(OUT, { recursive: true });
const R = [], ok = (n, c, x) => R.push((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + x : ''));
const BLOCK = /gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/;
const HOME = "window.T = { UI, Pay, DB, Store, App };\nApp.screen({ id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true, render() { return `<div class=\"card\">مرحبا</div>`; } });";
(async () => {
  const b = await chromium.launch(), errors = [];
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, locale: 'ar', timezoneId: 'Africa/Khartoum', isMobile: true, hasTouch: true });
  await ctx.route(BLOCK, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'علوش', email: 'a@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);

  // ١) قصّ المحادثة: المفتوحة في الاستوديو ما تتقص، والمقفولة تتقص لـ ١٥٠
  const tc = await p.evaluate(() => {
    const mk = id => ({ id, name: 'x', chat: Array.from({ length: 160 }, (_, i) => ({ role: i % 2 ? 'ai' : 'me', text: 'm' + i })) });
    const a = mk('tc1'), c = mk('tc2'), keep = ST.id; ST.id = 'tc1';
    trimChat(a); trimChat(c); ST.id = keep;
    return { open: a.chat.length, closed: c.chat.length };
  });
  ok('the chat open in the studio is not trimmed (message buttons keep their place)', tc.open === 160 && tc.closed === 150, JSON.stringify(tc));

  // ٢) findApp بمعرّف نصي لتطبيق معرّفه رقم (نسخة الجهاز والرفع المؤجّل)
  const fa = await p.evaluate(() => { const a = { id: 12345, name: 'نسخة', chat: [] }; S.apps.push(a); const r = { s: findApp('12345') === a, n: findApp(12345) === a }; S.apps = S.apps.filter(x => x !== a); return r; });
  ok('findApp finds an app whether its id is a number or text', fa.s && fa.n, JSON.stringify(fa));

  // ٣) الوكيل: نتيجة read الأخيرة ما تتقص لـ ٢٢٠٠ حرف
  const ch = await p.evaluate(() => {
    const big = 'سطر من الكود\n'.repeat(1300);
    const a = compactHistory([{ call: 'edit home', obs: 'تم' }, { call: 'read home', obs: big }], 6);
    const b2 = compactHistory([{ call: 'read home', obs: big }, { call: 'edit home', obs: big }], 6);
    return { read: a.length, other: b2.length, big: big.length };
  });
  ok('the agent sees the whole of its last read (long screens)', ch.read > ch.big - 100 && ch.other < 6000, JSON.stringify(ch));

  // ٤) الإشعار: يتقفل باللمس، والخطأ يبقى ظاهراً وما يمسحه إشعار بعده، ثم يظهر المنتظر
  const ts = await p.evaluate(async () => {
    document.querySelectorAll('.toast').forEach(t => t.remove()); _toastQ = []; _toastErrUntil = 0;
    toast('تعذّر الحفظ: مساحة الجهاز ممتلئة', 'err'); await new Promise(r => setTimeout(r, 300));
    const pe = getComputedStyle(document.querySelector('.toast')).pointerEvents;
    toast('تم الحفظ', 'suc'); toast('خطأ تاني', 'err'); await new Promise(r => setTimeout(r, 200));
    const during = document.querySelector('.toast').textContent;
    await new Promise(r => setTimeout(r, 4300));
    const after = document.querySelector('.toast') && document.querySelector('.toast').textContent;
    const t = document.querySelector('.toast'); t.click(); await new Promise(r => setTimeout(r, 400));
    const next = document.querySelector('.toast') && document.querySelector('.toast').textContent;
    return { pe, during, after, next };
  });
  ok('toasts can be tapped away', ts.pe === 'auto', JSON.stringify(ts));
  ok('an error stays until read, then the waiting toasts follow in order', /مساحة/.test(ts.during) && /تم الحفظ/.test(ts.after || '') && /خطأ تاني/.test(ts.next || ''), JSON.stringify(ts));

  // ٥) الرسائل المنتظرة لتطبيق مقفول ما تتلغى
  const q = await p.evaluate(async () => {
    S.apps.push({ id: 'qa1', name: 'تطبيق', chat: [] });
    const keep = ST.id; ST.id = null; ST.queued = [{ msg: 'أضف زراً', app: 'qa1' }];
    await new Promise(r => setTimeout(r, 2600));
    const n = stQueue().length; ST.queued = []; ST.id = keep; S.apps = S.apps.filter(x => x.id !== 'qa1');
    return { n, toast: (document.querySelector('.toast') || {}).textContent || '' };
  });
  ok('queued messages wait while their app is closed instead of being cancelled', q.n === 1 && !/ألغيت/.test(q.toast), JSON.stringify(q));

  // ٦) تطبيق مبني فيه بيانات أولية بمعرّفات رقمية وطلبات قديمة
  const html = await p.evaluate((h) => {
    const plan = { name: 'دوراتي', icon: 'book', summary: '', auth: false,
      payments: { methods: ['cod'], currency: 'ج.س' },
      collections: [{ name: 'courses', fields: { name: 'string', n: 'number' } }, { name: 'lessons', fields: { courseId: 'string', title: 'string' } }, { name: 'orders', fields: { userId: 'string', amount: 'number', status: 'string' } }],
      seed: { courses: [{ id: 1, name: 'جافاسكربت', n: 5 }, { id: 2, name: 'بايثون', n: 2 }], lessons: [{ courseId: 1, title: 'المتغيرات' }, { courseId: 2, title: 'الدوال' }] },
      screens: [{ id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true }] };
    const app = { id: 'r2a', name: 'دوراتي', color: 'blue', status: 'ready', ver: 1, date: Date.now(), chat: [], adminPin: '4321', ck: { screens: { home: h }, plan } };
    return assemble(app, {});
  }, HOME);
  const ap = await ctx.newPage(); ap.on('pageerror', e => errors.push('app: ' + e.message));
  const AF = path.resolve(OUT, 'app.html'); fs.writeFileSync(AF, html);
  await ap.goto('file://' + AF, { waitUntil: 'domcontentloaded' }); await ap.waitForTimeout(2500);
  try { fs.unlinkSync(AF); } catch (e) {}

  const db = await ap.evaluate(async () => {
    const ls = await T.DB.list('lessons', { where: ['courseId', '==', '1'] });
    const c = await T.DB.get('courses', '1');
    const gt = await T.DB.list('courses', { where: ['n', '>', '3'] });
    const gtn = await T.DB.list('courses', { where: ['n', '>', 3] });
    return { lessons: ls.map(x => x.title), course: c && c.name, gtText: gtn.length, gtStr: gt.length };
  });
  ok('seed ids are text, so a lesson matches its course from the route', db.lessons.length === 1 && db.lessons[0] === 'المتغيرات' && db.course === 'جافاسكربت', JSON.stringify(db));
  ok('number vs text comparison behaves like Firestore ("3" is not compared to 5)', db.gtText === 1 && db.gtStr === 0, JSON.stringify(db));

  // ٧) نافذة الدفع ما تتقفل أثناء الإرسال (كان الطلب يُعدّ ملغياً ثم يُحفظ)
  const pay = await ap.evaluate(async () => {
    const orig = T.DB.add; let release; T.DB.add = (...a) => new Promise(r => { release = () => r(orig(...a)); });
    const pr = T.Pay.checkout({ amount: 300, title: 'دورة' });
    document.querySelector('[data-act=pay]').click(); await new Promise(r => setTimeout(r, 100));
    document.getElementById('sheet').click(); T.UI.closeSheet(); await new Promise(r => setTimeout(r, 100));
    const stillOpen = !!document.getElementById('sheet');
    release(); const id = await Promise.race([pr, new Promise(r => setTimeout(() => r('HANG'), 3000))]);
    T.DB.add = orig;
    const o = (await T.DB.list('orders'))[0];
    return { stillOpen, id: typeof id === 'string' ? 'ok' : String(id), gone: !document.getElementById('sheet'), status: o && o.status };
  });
  ok('the payment sheet cannot be dismissed while the order is being sent', pay.stillOpen && pay.id === 'ok' && pay.gone, JSON.stringify(pay));

  // ٨) الإدارة بلا عقد حالات: القائمة فيها قيمة الطلب (pending) بالعربي، وقيمة قديمة تبقى مختارة
  const ad = await ap.evaluate(async () => {
    await T.DB.add('orders', { userId: 'u2', amount: 50, status: 'جديد' });
    T.Store.set('admin_pin', '4321'); T.App.go('/admin/orders'); await new Promise(r => setTimeout(r, 900));
    const items = [...document.querySelectorAll('#ad-items [data-act=ad-edit]')];
    const res = [];
    for (const it of items.slice(0, 2)) {
      it.click(); await new Promise(r => setTimeout(r, 400));
      const sel = document.getElementById('af-status');
      res.push(sel ? { v: sel.value, opts: [...sel.options].map(o => o.value + '=' + o.textContent) } : { err: 'no select' });
      T.UI.closeSheet(); await new Promise(r => setTimeout(r, 200));
    }
    return res;
  });
  const vals = ad.map(x => x.v);
  ok('admin keeps the current order status selected (the checkout value, or an old one)', vals.includes('confirmed') && vals.includes('جديد') && ad.some(x => (x.opts || []).some(o => o === 'pending=قيد الانتظار')), JSON.stringify(ad));

  const own = errors.filter(e => !/firebase|Firebase|gstatic|fetch|network|Failed to fetch|ERR_/.test(e));
  ok('no page errors', own.length === 0, own.slice(0, 3).join(' | '));
  fs.writeFileSync(OUT + '/result.txt', R.join('\n') + '\n');
  console.log(R.join('\n'));
  await b.close();
  process.exit(R.some(x => x.startsWith('FAIL')) ? 1 : 0);
})().catch(e => { fs.writeFileSync(OUT + '/result.txt', 'CRASH ' + e.stack); console.log('CRASH', e); process.exit(1); });
