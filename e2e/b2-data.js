// اختبار الدفعة ٢ (فقدان البيانات والتعليق): رد بيعلّق في النص، حفظ فاشل يتعاد، مزامنة بلا كتابة فوق شغل الجهاز،
// بناء مقطوع يرجع للطابور، مفتاح المتجر ما يضيع لو ملف التوقيع اتأخر، وحماية مفتاح الرفع في جهاز جديد، ورموز الخادم الجديدة
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/b2-data';
fs.mkdirSync(OUT, { recursive: true });
const R = [], ok = (n, c, x) => R.push((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + x : ''));
(async () => {
  const b = await chromium.launch(), errors = [];
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, locale: 'ar', isMobile: true, hasTouch: true });
  await ctx.route(/gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'علوش', email: 'a@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);

  // ١) الرد وصلت رؤوسه وجسمه علّق: لازم يرجع خطأ بعد المهلة بدل التعليق للأبد
  const r1 = await p.evaluate(async () => {
    window.FB = window.FB || {}; FB.auth = { currentUser: { uid: 'u1', getIdToken: () => Promise.resolve('tok') } };
    const of = window.fetch;
    window.fetch = (url, o) => Promise.resolve(new Response(new ReadableStream({ start(c) {
      c.enqueue(new TextEncoder().encode('{"ok":tr')); // جزء من الرد، وبعده ما في شيء
      if (o && o.signal) o.signal.addEventListener('abort', () => { try { c.error(new DOMException('aborted', 'AbortError')); } catch (e) {} });
    } }), { status: 200 }));
    const t0 = Date.now(); let res;
    try { await Promise.race([proxyCall({ op: 'balance' }), new Promise((_, j) => setTimeout(() => j(new Error('HANG')), 45000))]); res = 'resolved'; }
    catch (e) { res = e.name + ':' + e.message; }
    window.fetch = of;
    return { res, s: Math.round((Date.now() - t0) / 1000) };
  });
  ok('stalled reply body times out instead of hanging forever', r1.res !== 'resolved' && !/HANG/.test(r1.res) && r1.s >= 20 && r1.s < 40, JSON.stringify(r1));

  // ٢) حفظ فشل (المساحة ممتلئة): المحاولة الجاية تكتبه تاني
  const r2 = await p.evaluate(async () => {
    const op = LDB.put, puts = []; let first = true;
    LDB.put = (k, v) => { puts.push(k); if (first && /sv1/.test(k)) { first = false; const e = new Error('full'); e.name = 'QuotaExceededError'; return Promise.reject(e); } return op.call(LDB, k, v); };
    S.apps.unshift({ id: 'sv1', name: 'حفظ', status: 'ready', date: Date.now(), chat: [] }); saveApps();
    await new Promise(r => setTimeout(r, 11000));
    LDB.put = op;
    return puts.filter(k => /sv1/.test(k)).length;
  });
  ok('failed save on the phone is written again', r2 >= 2, 'writes=' + r2);

  // ٣) المزامنة: نسخة سحابية أحدث والجهاز عنده تعديل ما اترفع = نسختين، وأجزاء من نسختين ما بتتقبل، والمشروع الشغال ما يتلمس
  const r3 = await p.evaluate(async () => {
    const ocs = window.cloudSyncOn, ofc = window.fcol, ofd = window.fdoc, os = S.user;
    window.cloudSyncOn = () => true; window.fcol = (...a) => a.join('/'); window.fdoc = (...a) => a.join('/');
    S.user = { uid: 'u1', name: 'x' };
    const sets = [];
    const cloud = {
      c1: { meta: { updatedAt: 200, v: 200, parts: 1 }, parts: [{ id: '0', d: JSON.stringify({ id: 'c1', name: 'من السحابة', status: 'ready', chat: [] }), v: 200 }] },
      c2: { meta: { updatedAt: 300, v: 300, parts: 2 }, parts: [{ id: '0', d: '{"id":"c2","name":"خليط', v: 300 }, { id: '1', d: '"}', v: 299 }] },
      c3: { meta: { updatedAt: 400, v: 400, parts: 1 }, parts: [{ id: '0', d: JSON.stringify({ id: 'c3', name: 'سحابة', chat: [] }), v: 400 }] },
      c4: { meta: { updatedAt: 500, v: 500, parts: 1 }, parts: [] }
    };
    FB.f = { getDocs: path => { const m = /apps\/(\w+)\/parts$/.exec(path); if (m) return Promise.resolve({ docs: cloud[m[1]].parts.map(x => ({ id: x.id, data: () => x })) });
      return Promise.resolve({ docs: Object.keys(cloud).map(id => ({ id, data: () => cloud[id].meta })) }); }, setDoc: (pth, d) => { sets.push(pth); return Promise.resolve(); } };
    S.apps = S.apps.filter(a => !/^c\d/.test(a.id));
    S.apps.push({ id: 'c1', name: 'تعديل الجهاز', status: 'ready', chat: [], _t: 1 }, { id: 'c2', name: 'الجهاز', status: 'ready', chat: [], _t: 1 },
      { id: 'c3', name: 'يبني', status: 'building', chat: [], _t: 1 }, { id: 'c4', name: 'جهاز فقط', status: 'ready', chat: [], _t: 1 });
    SAVED.c4 = JSON.stringify({ id: 'c4', name: 'جهاز فقط' });
    localStorage.setItem('bsync_' + ownerKey(), JSON.stringify({ s: { c1: 100, c2: 100, c3: 100, c4: 500 }, d: { c1: 1, c4: 1 } }));
    await cloudPull();
    const names = S.apps.map(a => a.name);
    const res = { c1: (findApp('c1') || {}).name, copy: names.filter(n => /نسخة الجهاز/.test(n)), c2: (findApp('c2') || {}).name, c3: (findApp('c3') || {}).name, pushedC4: sets.some(x => /apps\/c4/.test(x)) };
    window.cloudSyncOn = ocs; window.fcol = ofc; window.fdoc = ofd; S.user = os;
    S.apps = S.apps.filter(a => !/^c\d/.test(a.id) && !/نسخة الجهاز/.test(a.name));
    return res;
  });
  ok('cloud newer + unsynced phone edit: phone copy kept as «نسخة الجهاز», cloud version loaded', r3.c1 === 'من السحابة' && r3.copy.length === 1 && /تعديل الجهاز/.test(r3.copy[0]), JSON.stringify(r3));
  ok('parts from two different versions are refused (phone copy stays)', r3.c2 === 'الجهاز', JSON.stringify(r3));
  ok('a project that is building is not overwritten', r3.c3 === 'يبني', JSON.stringify(r3));
  ok('phone edit that never reached the cloud is pushed on the next sync', r3.pushedC4, JSON.stringify(r3));

  // ٤) بناء وقف لأن أندرويد قفل التطبيق: يرجع للطابور بدل «فشل»
  const r4 = await p.evaluate(() => {
    const oq = window.queueTick; window.queueTick = () => {};
    S.apps.unshift({ id: 'bi1', name: 'مقطوع', status: 'building', steps: [{ state: 'cur' }], chat: [] });
    fixInterrupted(); const a = findApp('bi1'); window.queueTick = oq;
    const r = { status: a.status, resume: !!a.resumeAt, step: a.steps[0].state };
    S.apps = S.apps.filter(x => x.id !== 'bi1'); return r;
  });
  ok('interrupted build goes back to the queue (waiting), not failed', r4.status === 'waiting' && r4.resume && r4.step === '', JSON.stringify(r4));

  // ٥) حزمة المتجر جاهزة لكن ملف التوقيع لسه ما وصل: نستنى ونحفظ المفتاح لما يوصل (حتى لو جات النتيجة بعد الرجوع للتطبيق)
  const r5 = await p.evaluate(async () => {
    const opc = window.proxyCall, opl = window.apkPoll, polls = []; let kb = '';
    window.proxyCall = b => Promise.resolve(b.op === 'apkKeybox' ? { ok: true, keybox: kb } : { ok: true });
    window.apkPoll = (app, id, n) => polls.push(n);
    const app = { id: 'st1', name: 'متجر', chat: [], apkBuild: { id: 'K1', store: true, k: 'kk', vc: 1, pkg: 'a.b' } };
    S.apps.unshift(app);
    await apkFinish(app, 'K1', { state: 'ready', url: 'u', files: {} }, 1);
    const early = { polls: polls.length, signing: !!app.signing, url: app.apkBuild.url || '' };
    kb = 'KEYBOX'; await apkFinish(app, 'K1', { state: 'ready', url: 'u', files: {} }, 2);
    const late = { signing: app.signing && app.signing.kb === 'KEYBOX' && app.signing.k === 'kk' && app.signing.vc === 1, url: app.apkBuild.url };
    window.proxyCall = opc; window.apkPoll = opl; S.apps = S.apps.filter(x => x.id !== 'st1');
    return { early, late };
  });
  ok('store build: missing signing file means keep waiting, not «ready» without the key', r5.early.polls === 1 && !r5.early.signing && !r5.early.url, JSON.stringify(r5));
  ok('store build: signing key saved once it arrives', r5.late.signing && r5.late.url === 'u', JSON.stringify(r5));

  // ٦) التطبيق اترفع للمتجر قبل كده ومفتاحه مش في الجهاز: ما نبني بمفتاح جديد
  const r6 = await p.evaluate(async () => {
    const opc = window.proxyCall, ost = window.apkSt, calls = [], msgs = [];
    window.proxyCall = b => { calls.push(b.op); return Promise.resolve({ ok: true }); }; window.apkSt = m => msgs.push(m);
    window.FB = window.FB || {}; FB.auth = { currentUser: { uid: 'u1', getIdToken: () => Promise.resolve('t') } };
    const opm = window.proxyMode; window.proxyMode = () => true;
    await cloudApk({ id: 'nd1', name: 'x', playDone: Date.now() }, new Blob(['x']), { mode: 'store', appId: 'a.b' });
    window.proxyCall = opc; window.apkSt = ost; window.proxyMode = opm;
    return { calls, msg: msgs.join(' ') };
  });
  ok('published app with no signing key on this phone: store build refused with a clear message', r6.calls.length === 0 && /مفتاح توقيع/.test(r6.msg), JSON.stringify(r6));

  // ٧) رموز الخادم الجديدة: سقف اليوم يستنى في الطابور، والطلب الكبير رسالة واضحة
  const r7 = await p.evaluate(async () => {
    const opc = window.proxyCall, out = {};
    for (const code of ['daily_cap', 'too_big', 'blocked']) {
      window.proxyCall = () => Promise.resolve({ ok: false, error: { code, message: 'رسالة الخادم' } });
      try { await askProxy('builder', 'مرحبا', false); out[code] = 'resolved'; } catch (e) { out[code] = { wait: !!e.wait, msg: e.message }; }
    }
    window.proxyCall = opc; return out;
  });
  ok('daily_cap waits in the queue (has a resume time)', r7.daily_cap && r7.daily_cap.wait, JSON.stringify(r7));
  ok('too_big and blocked give their own clear messages', r7.too_big && /أكبر من الحد/.test(r7.too_big.msg) && r7.blocked && /أُوقف حسابك/.test(r7.blocked.msg), JSON.stringify(r7));

  ok('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  fs.writeFileSync(OUT + '/result.txt', R.join('\n') + '\n');
  console.log(R.join('\n'));
  await b.close();
  process.exit(R.some(x => x.startsWith('FAIL')) ? 1 : 0);
})();
