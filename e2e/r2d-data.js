// اختبار دفعة ج من المراجعة التانية (البيانات ومفتاح التوقيع): حزمة متجر بلا مفتاح محفوظ ما تتعلن جاهزة، الرفع ما يكتب فوق نسخة سحابية أحدث،
// السحب ما يستبدل مشروع اتفتح أثناء التنزيل، «نسخة الجهاز» ما تتكاثر مع التنزيل الفاشل، الحذف ينتشر بين الأجهزة، مفتاح الجهاز ما يضيع في السحب،
// تعديلات فترة انتهاء الاشتراك تتسجّل، وفي التطبيقات المبنية: امتلاء التخزين يتبلّغ، وDB.inc يزيد الرقم صح
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/r2d-data';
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

  // ١) حزمة متجر: انتهى انتظار ملف التوقيع وما وصل
  const k1 = await p.evaluate(async () => {
    const opc = window.proxyCall, ost = window.apkSt; const said = [];
    window.proxyCall = () => Promise.resolve({ ok: false });
    window.apkSt = (h, t) => said.push((t || '') + '|' + h);
    const app = { id: 'kk1', name: 'متجر', chat: [], apkBuild: { id: 'b1', store: true, k: 'abc', vc: 1, pkg: 'a.b' } };
    S.apps.push(app);
    await apkFinish(app, 'b1', { state: 'ready', url: 'u', files: { 'app.aab': 'x' } }, 70);
    window.proxyCall = opc; window.apkSt = ost; S.apps = S.apps.filter(a => a !== app);
    return { said, signing: !!app.signing, failed: !!(app.apkBuild && app.apkBuild.failed) };
  });
  ok('a store bundle whose signing key never arrived is not shown as ready', k1.said.length && /^err\|/.test(k1.said[k1.said.length - 1]) && /مفتاح التوقيع/.test(k1.said.join(' ')) && !/جاهزة/.test(k1.said.join(' ')) && !k1.signing && k1.failed, JSON.stringify(k1));

  // أدوات سحابة وهمية
  const mk = `(() => {
    window.__o = { cs: window.cloudSyncOn, fc: window.fcol, fd: window.fdoc, u: S.user, f: FB && FB.f, C: CLOUD };
    window.cloudSyncOn = () => true; window.fcol = (...a) => a.join('/'); window.fdoc = (...a) => a.join('/');
    S.user = { uid: 'u1', name: 'x' }; FB.auth = FB.auth || {}; window.__sets = []; window.__dels = [];
  })()`;
  const restore = `(() => { const o = window.__o; window.cloudSyncOn = o.cs; window.fcol = o.fc; window.fdoc = o.fd; S.user = o.u; FB.f = o.f; CLOUD = o.C; })()`;
  await p.evaluate(() => { window.FB = window.FB || {}; });

  // ٢) الرفع: السحابة اتغيّرت من جهاز تاني ← ما نكتب فوقها
  const k2 = await p.evaluate(async ([mk, restore]) => {
    eval(mk);
    let meta = { updatedAt: 999, v: 999, parts: 1 };
    FB.f = { getDoc: () => Promise.resolve({ exists: () => true, data: () => meta }), setDoc: (pth, d) => { __sets.push(pth); return Promise.resolve(); }, getDocs: () => Promise.resolve({ docs: [] }) };
    localStorage.setItem('bsync_' + ownerKey(), JSON.stringify({ s: { pp1: 100 }, d: {} }));
    S.apps.push({ id: 'pp1', name: 'قديم', chat: [] });
    cloudPush('pp1', '{"id":"pp1"}'); await new Promise(r => setTimeout(r, 400));
    const conflict = { writes: __sets.length, dirty: !!syncBook().d.pp1 };
    // نفس النسخة اللي نعرفها ← يرفع عادي
    meta = { updatedAt: 100, v: 100, parts: 1 }; __sets.length = 0;
    cloudPush('pp1', '{"id":"pp1","x":1}'); await new Promise(r => setTimeout(r, 400));
    const normal = __sets.length;
    S.apps = S.apps.filter(a => a.id !== 'pp1'); eval(restore);
    return { conflict, normal };
  }, [mk, restore]);
  ok('an old phone does not overwrite a newer cloud copy (marked for a safe sync instead)', k2.conflict.writes === 0 && k2.conflict.dirty, JSON.stringify(k2));
  ok('when the cloud copy is the one we know, the upload goes through', k2.normal >= 2, JSON.stringify(k2));

  // ٣) السحب: مشروع اتفتح أثناء التنزيل، تنزيل فاشل بلا نسخة زايدة، مفتاح الجهاز ما يضيع، والحذف من جهاز تاني
  const k3 = await p.evaluate(async ([mk, restore]) => {
    eval(mk);
    const J = o => JSON.stringify(o);
    const cloud = {
      op1: { meta: { updatedAt: 200, v: 200, parts: 1 }, parts: [{ id: '0', d: J({ id: 'op1', name: 'سحابة', chat: [] }), v: 200 }], slow: true },
      fl1: { meta: { updatedAt: 300, v: 300, parts: 1 }, fail: true },
      sg1: { meta: { updatedAt: 400, v: 400, parts: 1 }, parts: [{ id: '0', d: J({ id: 'sg1', name: 'بلا مفتاح', chat: [] }), v: 400 }] },
      dl1: { meta: { deleted: true, updatedAt: 500, v: 500, parts: 0 } }
    };
    FB.f = { getDoc: () => Promise.resolve({ exists: () => false }), setDoc: (pth, d) => { __sets.push(pth); return Promise.resolve(); },
      getDocs: pth => { const m = /apps\/(\w+)\/parts$/.exec(pth); if (m) { const c = cloud[m[1]]; if (c.fail) return Promise.reject(new Error('net')); const r = { docs: c.parts.map(x => ({ id: x.id, data: () => x })) }; return c.slow ? new Promise(res => setTimeout(() => { ST.id = 'op1'; res(r); }, 300)) : Promise.resolve(r); }
        return Promise.resolve({ docs: Object.keys(cloud).map(id => ({ id, data: () => cloud[id].meta })) }); } };
    S.apps = S.apps.filter(a => !/^(op1|fl1|sg1|dl1)$/.test(a.id) && !/نسخة الجهاز/.test(a.name));
    S.apps.push({ id: 'op1', name: 'مفتوح', chat: [], _t: 1 }, { id: 'fl1', name: 'تعديل', chat: [], _t: 1 }, { id: 'sg1', name: 'بمفتاح', chat: [], _t: 1, signing: { k: 'kk', kb: 'BOX', vc: 3 } }, { id: 'dl1', name: 'محذوف هناك', chat: [], _t: 1 });
    localStorage.setItem('bsync_' + ownerKey(), JSON.stringify({ s: { op1: 100, fl1: 100, sg1: 100, dl1: 100 }, d: { fl1: 1 } }));
    const keep = ST.id; ST.id = null;
    await cloudPull(); await cloudPull();
    const res = { op1: (findApp('op1') || {}).name, copies: S.apps.filter(a => /نسخة الجهاز/.test(a.name)).length, fl1: (findApp('fl1') || {}).name, sg1: findApp('sg1') && findApp('sg1').signing, sgName: (findApp('sg1') || {}).name, pushedSg: __sets.some(x => /apps\/sg1/.test(x)), dl1: !!findApp('dl1') };
    ST.id = keep;
    // الحذف هنا بيكتب شاهد حذف بدل ما يمسح الملخص
    __sets.length = 0; const tomb = []; FB.f.setDoc = (pth, d) => { tomb.push([pth, d]); return Promise.resolve(); }; FB.f.deleteDoc = () => Promise.resolve(); FB.f.getDocs = () => Promise.resolve({ docs: [] });
    CLOUD = true; S.apps.push({ id: 'del2', name: 'احذفني', chat: [] }); deleteApp('del2'); await new Promise(r => setTimeout(r, 300));
    res.tomb = tomb.some(t => /apps\/del2$/.test(t[0]) && t[1].deleted === true);
    S.apps = S.apps.filter(a => !/^(op1|fl1|sg1|dl1)$/.test(a.id) && !/نسخة الجهاز/.test(a.name));
    eval(restore); return res;
  }, [mk, restore]);
  ok('a project opened while its cloud copy downloads is not replaced', k3.op1 === 'مفتوح', JSON.stringify(k3));
  ok('a failed download makes no extra «نسخة الجهاز» copies', k3.copies === 0 && k3.fl1 === 'تعديل', JSON.stringify(k3));
  ok('the phone signing key survives a pull of a cloud copy without it, and is uploaded', k3.sgName === 'بلا مفتاح' && k3.sg1 && k3.sg1.kb === 'BOX' && k3.pushedSg, JSON.stringify(k3));
  ok('an app deleted on another phone is removed here too', !k3.dl1, JSON.stringify(k3));
  ok('deleting an app leaves a delete marker in the cloud', k3.tomb, JSON.stringify(k3));

  // ٤) تعديل والاشتراك منتهي: يتسجّل
  const k4 = await p.evaluate(([restore]) => {
    const o = { cs: window.cloudSyncOn, u: S.user, C: CLOUD }; window.cloudSyncOn = () => false; S.user = { uid: 'u1' }; CLOUD = true;
    localStorage.setItem('bsync_' + ownerKey(), JSON.stringify({ s: {}, d: {} }));
    syncDirty('ex1', true); const r = !!syncBook().d.ex1;
    window.cloudSyncOn = o.cs; S.user = o.u; CLOUD = o.C; return r;
  }, [restore]);
  ok('edits made while the subscription is paused are recorded for the next sync', k4);

  // ٥) تطبيق مبني: تخزين ممتلئ، وDB.inc
  const html = await p.evaluate((h) => {
    const plan = { name: 'مخزن', icon: 'box', summary: '', auth: false, collections: [{ name: 'items', fields: { name: 'string', stock: 'number' } }], seed: { items: [{ id: 'i1', name: 'قلم', stock: 5 }] }, screens: [{ id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true }] };
    return assemble({ id: 'r2d', name: 'مخزن', color: 'blue', status: 'ready', ver: 1, date: Date.now(), chat: [], ck: { screens: { home: h }, plan } }, {});
  }, HOME);
  const ap = await ctx.newPage(); ap.on('pageerror', e => errors.push('app: ' + e.message));
  const AF = path.resolve(OUT, 'app.html'); fs.writeFileSync(AF, html);
  await ap.goto('file://' + AF, { waitUntil: 'domcontentloaded' }); await ap.waitForTimeout(2500);
  const k5 = await ap.evaluate(async () => {
    await T.DB.inc('items', 'i1', 'stock', -2); await T.DB.inc('items', 'i1', 'stock', -1);
    const stock = (await T.DB.get('items', 'i1')).stock;
    const os = Storage.prototype.setItem; Storage.prototype.setItem = function(){ const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; };
    const r = T.Store.set('x', { big: 1 }); Storage.prototype.setItem = os;
    await new Promise(r2 => setTimeout(r2, 300));
    return { stock, ret: r, toast: (document.querySelector('.toast') || {}).textContent || '' };
  });
  try { fs.unlinkSync(AF); } catch (e) {}
  ok('DB.inc changes a number by the given amount', k5.stock === 2, JSON.stringify(k5));
  ok('a full phone storage is reported instead of losing data silently', k5.ret === false && /ممتلئة/.test(k5.toast), JSON.stringify(k5));

  ok('no page errors', !errors.length, errors.join(' | ').slice(0, 300));
  fs.writeFileSync(OUT + '/result.txt', R.join('\n') + '\n');
  console.log(R.join('\n'));
  await b.close();
  if (R.some(x => x.startsWith('FAIL'))) process.exit(1);
})().catch(e => { fs.writeFileSync(OUT + '/result.txt', 'CRASH ' + e.stack); console.log('CRASH', e); process.exit(1); });
