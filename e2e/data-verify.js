// اختبار: بيانات المساعد (أداة seed) لازم توصل لقاعدة المعاينة، و«مُتحقَّق» ما يظهر لو ما وصلت
const { chromium } = require('playwright');
const path = require('path');
const SRC = path.resolve('www/sim.html');
(async () => {
  const b = await chromium.launch(), errors = [];
  const ctx = await b.newContext({ locale: 'ar' });
  await ctx.route(/gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('bonb', '1'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2000);
  const out = await p.evaluate(async () => {
    const R = [], ok = (name, cond, extra) => R.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : ''));
    // Firestore وهمي في الذاكرة
    const store = {}; let failIds = [];
    window.FB = { db: {}, auth: { currentUser: { uid: 'u1234567890abc' } }, f: {
      doc: (db, ...p) => p.join('/'), collection: (db, ...p) => p.join('/'),
      setDoc: (ref, data, o) => { const id = ref.split('/').pop(); if (failIds.indexOf(id) > -1) return Promise.resolve(); store[ref] = o && o.merge ? Object.assign({}, store[ref] || {}, data) : data; return Promise.resolve(); },
      getDocs: (col) => Promise.resolve({ docs: Object.keys(store).filter(k => k.indexOf(col + '/') === 0 && k.slice(col.length + 1).indexOf('/') < 0).map(k => ({ id: k.split('/').pop(), data: () => store[k] })) }),
      deleteDoc: (ref) => { delete store[ref]; return Promise.resolve(); } } };
    CLOUD = true;
    const mk = () => ({ id: 'a' + Math.random().toString(36).slice(2, 7), name: 'روضة', color: 'purple', ck: { screens: {}, plan: { name: 'روضة', screens: [], collections: [{ name: 'adhkar', fields: { text: '', cat: '' } }],
      seed: { adhkar: [{ id: 'm1', text: 'ذكر الصباح ١', cat: 'morning' }, { id: 'm2', text: 'ذكر الصباح ٢', cat: 'morning' }] } } } });
    const has = (app, id) => !!store['apps/' + app.cloudId + '/adhkar/' + id];

    // ١) أول مرة: كل البيانات تتكتب
    const a = mk(); await cloudSync(a);
    ok('first sync writes seed', has(a, 'm1') && has(a, 'm2'));
    // المستخدم عدّل عنصر في المعاينة
    store['apps/' + a.cloudId + '/adhkar/m1'].text = 'عدّلها المستخدم';
    // ٢) المساعد أضاف أذكار النوم بأداة seed بعد ما المجموعة اتعبّت (ده كان بيضيع قبل الإصلاح)
    a.ck.plan.seed.adhkar.push({ id: 's1', text: 'ذكر النوم ١', cat: 'sleep' }, { id: 's2', text: 'ذكر النوم ٢', cat: 'sleep' });
    await cloudSync(a);
    ok('new seed items reach preview db', has(a, 's1') && has(a, 's2'));
    ok('existing docs not overwritten', store['apps/' + a.cloudId + '/adhkar/m1'].text === 'عدّلها المستخدم');
    // ٣) المستخدم حذف عنصر في المعاينة: ما نرجّعه، لكن الجديد يتكتب
    delete store['apps/' + a.cloudId + '/adhkar/s1'];
    a.ck.plan.seed.adhkar.push({ id: 'p1', text: 'ذكر الصلاة', cat: 'prayer' });
    await cloudSync(a);
    ok('deleted item not re-added', !has(a, 's1'));
    ok('newest item added', has(a, 'p1'));

    // ٤) تطبيق قديم (قبل الإصلاح): مجموعة متعبّية بدون سجل ids، والبيانات الجديدة ناقصة في القاعدة
    const L = mk(); L.cloudId = 'u1234567890_' + L.id; L.cloudCols = ['adhkar'];
    store['apps/' + L.cloudId + '/adhkar/m1'] = { text: 'قديم' }; store['apps/' + L.cloudId + '/adhkar/m2'] = { text: 'قديم' };
    L.ck.plan.seed.adhkar.push({ id: 's1', text: 'ذكر النوم', cat: 'sleep' }, { id: 'h1', text: 'حديث', cat: 'hadith' });
    await cloudSync(L);
    ok('legacy app gets missing items', has(L, 's1') && has(L, 'h1'));
    ok('legacy app keeps old docs', store['apps/' + L.cloudId + '/adhkar/m1'].text === 'قديم');

    // ٥) شارة التحقق: لو العناصر ما وصلت، ما في «مُتحقَّق»
    const V = mk(); await cloudSync(V);
    let before = JSON.parse(JSON.stringify(V.ck.plan.seed));
    V.ck.plan.seed.adhkar.push({ id: 'x1', text: 'ذكر', cat: 'sleep' });
    failIds = ['x1'];
    const m = { role: 'ai', text: 'تمت إضافة الأذكار', verdict: { code: 'verified', label: 'مُتحقَّق ✓', cls: 'ok' } };
    await dataVerdict(V, m, before);
    ok('verdict drops when data missing', m.verdict.code === 'unverified', m.verdict.label);
    ok('message says data missing', /(ما وصلت|لم تصل)/.test(m.text));
    failIds = [];
    const m2 = { role: 'ai', text: 'تمت', verdict: { code: 'verified', label: 'مُتحقَّق ✓', cls: 'ok' } };
    before = JSON.parse(JSON.stringify(V.ck.plan.seed));
    V.ck.plan.seed.adhkar.push({ id: 'x2', text: 'ذكر', cat: 'sleep' });
    await dataVerdict(V, m2, before);
    ok('verdict stays when data landed', m2.verdict.code === 'verified', m2.verdict.label);

    // ٦) التطبيق المنشور: الجديد يتكتب، وتطبيق قديم بدون سجل ما نكتب فيه حاجة (صاحب التطبيق ممكن مسح عناصر بقصد)
    const N = mk(); N.hosted = true; let refused = false; await hostSync(N).catch(() => { refused = true; });
    ok('hosting: no new hosting for a new app', refused && !N.hostId);
    const H = mk(); H.hosted = true; H.hostId = 'u1234567890_' + H.id + 'p'; H.hostAt = Date.now(); await hostSync(H);
    H.ck.plan.seed.adhkar.push({ id: 'n1', text: 'جديد', cat: 'sleep' });
    await hostSync(H);
    ok('hosted: new item added', !!store['apps/' + H.hostId + '/adhkar/n1']);
    const H2 = mk(); H2.hostId = 'u1234567890_' + H2.id + 'p'; H2.hostCols = ['adhkar'];
    await hostSync(H2);
    ok('hosted legacy: nothing rewritten', !store['apps/' + H2.hostId + '/adhkar/m1']);
    return R;
  });
  out.forEach(l => console.log(l));
  console.log('page errors:', errors.length, errors.slice(0, 3).join(' | '));
  await b.close();
  if (out.some(l => /^FAIL/.test(l)) || errors.length) process.exit(1);
})();
