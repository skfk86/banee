// اختبار الدفعة ٣ (وكيل التخطيط والمحادثة): رد مكسور ما يتحسب «تم»، التفكير ما يظهر كرد، تنظيف الخطة،
// تعديل الخطة يرسل كل شيء ويطبّق الملف الإداري، مفسّر الطلبات الغامضة، طابور الرسائل، والتراجع الكامل
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/b3-agent';
fs.mkdirSync(OUT, { recursive: true });
const R = [], ok = (n, c, x) => R.push((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + x : ''));
(async () => {
  const b = await chromium.launch(), errors = [];
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, locale: 'ar', isMobile: true, hasTouch: true });
  await ctx.route(/gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'علوش', email: 'a@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);

  const mkApp = `({ id: 'ag1', name: 'متجر', status: 'ready', chat: [], color: 'blue', auth: 'no', versions: [],
    ck: { plan: { name: 'متجر', summary: 's', screens: [{ id: 'home', route: '/', title: 'الرئيسية', nav: true }], collections: [] }, screens: { home: "App.screen('/', function(){ return '<div>hi</div>'; });" } } })`;

  // ١) رد مكسور ثم done: الوكيل يطلب الإعادة بدل ما يعتبره «تم»، والتفكير ما يطلع كرد
  const r1 = await p.evaluate(async (mk) => {
    const app = eval(mk); S.apps = S.apps.filter(a => a.id !== 'ag1'); S.apps.push(app);
    const oa = window.ask; const seen = []; let i = 0;
    const replies = ['عذراً سأقوم بذلك {', '{"tool":"done","think":"تفكير داخلي سري","reply":"تمام، الشاشة سليمة"}'];
    window.ask = (k, role, input) => { seen.push(role); return Promise.resolve(role === 'editor' ? replies[Math.min(i++, replies.length - 1)] : '{}'); };
    let r; try { r = await chatAgent(app, 'k', 'هل الشاشة الرئيسية فيها مشكلة؟', null, {}); } catch (e) { r = { err: e.message }; }
    const b1 = { calls: i, reply: r.reply, err: r.err, bad: (r.log || []).some(h => /غير مفهوم/.test(h.call)) };
    // رد فيه think بس: ما يتعرض للمستخدم
    i = 0; replies.splice(0, 2, '{"tool":"done","think":"خطة داخلية لا تُعرض"}');
    try { r = await chatAgent(app, 'k', 'سؤال', null, {}); } catch (e) { r = { err: e.message }; }
    window.ask = oa;
    return Object.assign(b1, { thinkReply: r.reply || '' });
  }, mkApp);
  ok('broken JSON reply is retried, not taken as done', r1.calls >= 2 && r1.bad && /سليمة/.test(r1.reply || ''), JSON.stringify(r1));
  ok('internal think is never shown as the reply', !/داخلية|سري/.test(r1.thinkReply + (r1.reply || '')), JSON.stringify(r1.thinkReply));

  // ٢) تنظيف الخطة
  const r2 = await p.evaluate(() => {
    const plan = { roles: [{ id: 'buyer' }, { id: 'seller' }], screens: [
      { id: 'a', route: 'shop', title: 'x', nav: true, roles: ['buyer', 'ghost'] },
      { id: 'a', route: '/dup', title: 'تكرار معرّف' }, { id: 'b', route: '/shop', title: 'تكرار مسار' },
      { id: 'login', route: '/login' }, { id: 'c', route: '/c', roles: ['ghost'] },
      ...Array.from({ length: 12 }, (_, k) => ({ id: 'd' + k, route: '/d' + k, title: 'd' })),
      { id: 'n1', route: '/n1', nav: true }, { id: 'n2', route: '/n2', nav: true }
    ] };
    validatePlan({ auth: 'no', profile: { admin: 'no' } }, plan);
    return { ids: plan.screens.map(s => s.id), routes: plan.screens.map(s => s.route), roles: plan.screens[0].roles, cRoles: (plan.screens.find(s => s.id === 'c') || {}).roles, auth: plan.auth, noAdmin: plan.noAdmin, n: plan.screens.length };
  });
  const uniq = a => new Set(a).size === a.length;
  ok('plan cleanup: no duplicate ids or routes, home exists, no login', uniq(r2.ids) && uniq(r2.routes) && r2.routes.includes('/') && !r2.ids.includes('login'), JSON.stringify(r2));
  ok('plan cleanup: unknown roles removed, cap keeps nav screens', JSON.stringify(r2.roles) === '["buyer"]' && r2.cRoles === undefined && r2.n === 10 && r2.ids.includes('n1') && r2.ids.includes('n2'), JSON.stringify(r2));
  ok('plan cleanup: multi-role needs sign-in, admin profile applied', r2.auth === true && r2.noAdmin === true, JSON.stringify(r2));

  // ٣) تعديل المخطط: يرسل الخطة السابقة كاملة ويطبّق الملف الإداري (كانت ensureUserState داخل تعليق)
  const r3 = await p.evaluate(async () => {
    const app = { id: 'rv1', name: 'م', desc: 'متجر', auth: 'no', profile: { admin: 'no' }, status: 'plan', chat: [],
      ck: { plan: { name: 'م', screens: [{ id: 'home', route: '/', title: 'ر' }], statuses: { orders: ['new', 'done'] }, visibility: { orders: { customer: 'own' } }, adminEntry: 'button', roles: [{ id: 'customer' }, { id: 'driver' }] } } };
    S.apps = S.apps.filter(a => a.id !== 'rv1'); S.apps.push(app);
    let fb = document.getElementById('bp-fb'); if (!fb) { fb = document.createElement('textarea'); fb.id = 'bp-fb'; document.body.appendChild(fb); }
    fb.value = 'أضف شاشة سجل الطلبات';
    const oa = window.ask, ok0 = window.getKey; let req = '';
    window.getKey = () => 'k';
    window.ask = (k, role, input) => { if (role === 'planner') { req = String(input); return Promise.resolve(JSON.stringify({ name: 'م', roles: [{ id: 'customer' }, { id: 'driver' }], screens: [{ id: 'home', route: '/', title: 'ر', nav: true }, { id: 'home', route: '/x', title: 'مكرر' }, { id: 'log', route: '/log', title: 'السجل' }] })); } return Promise.resolve('{}'); };
    revisePlan('rv1'); await new Promise(r => setTimeout(r, 800));
    window.ask = oa; window.getKey = ok0;
    const pl = app.ck.plan;
    return { sentStatuses: /"statuses"/.test(req), sentVis: /"visibility"/.test(req), sentEntry: /"adminEntry"/.test(req), ids: pl.screens.map(s => s.id), auth: pl.auth, noAdmin: pl.noAdmin, members: (pl.collections || []).some(c => c.name === 'members') };
  });
  ok('plan revise sends the whole old plan (statuses, visibility, admin entry)', r3.sentStatuses && r3.sentVis && r3.sentEntry, JSON.stringify(r3));
  ok('plan revise cleans the new plan and applies profile + user state', JSON.stringify(r3.ids) === '["home","log"]' && r3.auth === true && r3.noAdmin === true && r3.members, JSON.stringify(r3));

  // ٤) الطلب الغامض: أفعال التعديل الواضحة ما تمر على المفسّر
  const r4 = await p.evaluate(() => ({
    clear: vagueMsg('عدّل لون الزر الرئيسي في صفحة المنتج إلى الأحمر الداكن'),
    clear2: vagueMsg('حسّن تصميم بطاقات المنتجات وخلي الصور أكبر والأسعار أوضح'),
    vague: vagueMsg('حسّنه'), broken: vagueMsg('الزر ما شغال'), problem: vagueMsg('في مشكلة في السلة')
  }));
  ok('clear edit requests skip the vague-request interpreter', !r4.clear && !r4.clear2 && r4.vague && r4.broken && r4.problem, JSON.stringify(r4));

  // ٥) الطابور: رسالتين ما تمسح وحدة التانية، الرسالة من الطابور ما تلمس خانة الكتابة، والإيقاف يمسح الطابور
  const r5 = await p.evaluate(async () => {
    const app = { id: 'q1', name: 'ط', status: 'ready', chat: [], ck: { plan: { name: 'ط', screens: [{ id: 'home', route: '/', title: 'ر' }] }, screens: { home: '' } } };
    S.apps = S.apps.filter(a => a.id !== 'q1'); S.apps.push(app); ST.id = 'q1'; ST.busy = true; ST.queued = [];
    const inp = document.getElementById('chat-in');
    inp.value = 'الأولى'; stSend(); inp.value = 'التانية'; stSend();
    const two = stQueue().map(x => x.msg);
    inp.value = 'بكتب لسه'; stSend('من الطابور');
    const kept = inp.value, three = stQueue().length;
    stStop(); const afterStop = stQueue().length;
    ST.busy = false; ST.id = null;
    return { two, kept, three, afterStop };
  });
  ok('two queued messages are both kept', JSON.stringify(r5.two) === '["الأولى","التانية"]', JSON.stringify(r5));
  ok('a queued send leaves the typing box alone', r5.kept === 'بكتب لسه' && r5.three === 3, JSON.stringify(r5));
  ok('stopping the agent clears the queue', r5.afterStop === 0, JSON.stringify(r5));

  // ٦) التراجع يرجّع الدخول وملف الإدارة كمان
  const r6 = await p.evaluate(() => {
    const app = { id: 'u1', name: 'ت', status: 'ready', chat: [], auth: 'yes', profile: { admin: 'no' }, color: 'blue',
      ck: { plan: { name: 'ت', auth: true, noAdmin: true, screens: [{ id: 'home', route: '/', title: 'ر' }] }, screens: { home: 'x' } },
      versions: [{ t: 1, label: 'قبل', ck: { plan: { name: 'ت', screens: [{ id: 'home', route: '/', title: 'ر' }] }, screens: { home: 'old' }, design: null }, color: 'blue', auth: 'no', profile: { admin: 'yes' } }] };
    S.apps = S.apps.filter(a => a.id !== 'u1'); S.apps.push(app); ST.id = 'u1';
    try { stUndo(); } catch (e) {}
    ST.id = null;
    return { auth: app.auth, admin: app.profile && app.profile.admin, code: app.ck.screens.home };
  });
  ok('undo restores sign-in and admin settings too', r6.auth === 'no' && r6.admin === 'yes' && r6.code === 'old', JSON.stringify(r6));

  // ٧) مثال المخطِّط: JSON واحد مقفول في الآخر، والخطة المقطوعة بتتعاد
  const r7 = await p.evaluate(() => ({ early: /"purpose":"\.\.\."\}\]\}\\n|"purpose":"\.\.\."\}\]\}\n/.test(ROLES.planner), closed: /"adminEntry":"tap\|button\|account"[^\n]*\n\}\n/.test(ROLES.planner) }));
  ok('planner example JSON keeps payments and adminEntry inside the object', !r7.early && r7.closed, JSON.stringify(r7));

  const own = errors.filter(e => !/firebase|Firebase|gstatic|fetch|network|Failed to fetch|ERR_/.test(e));
  ok('no page errors', own.length === 0, own.slice(0, 3).join(' | '));
  fs.writeFileSync(OUT + '/result.txt', R.join('\n') + '\n');
  console.log(R.join('\n'));
  await b.close();
})().catch(e => { fs.writeFileSync(OUT + '/result.txt', 'CRASH ' + e.stack); console.log('CRASH', e); });
