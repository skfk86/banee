// اختبار: زر «أعتمد هذه النسخة» يعتمد فعلاً، الأزرار تقول «الوكيل شغال» أثناء الشغل، مسار تفكير الوكيل، وفحص المعلومات الناقصة والحواف
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/agent-busy';
fs.mkdirSync(OUT, { recursive: true });
const R = [], ok = (n, c, x) => R.push((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + x : ''));
const SCR = `App.screen({ id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true, render() { return \`<div class="card"><div class="row"><span>الميزانية:</span><b></b></div><div class="row"><span>المنفق:</span><b>0 ج.س</b></div><p>آخر عملية: null</p><div style="margin-inline-start:-60px;background:var(--primary-soft)">شريط يطلع برّه البطاقة</div></div>\`; }, async mount(el) {} });`;
(async () => {
  const b = await chromium.launch(), errors = [];
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, locale: 'ar', isMobile: true, hasTouch: true });
  await ctx.route(/gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'سارة', email: 'sara@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);
  const r1 = await p.evaluate((code) => {
    const app = { id: 'ab1', name: 'ميزانيتي الذكية', color: 'green', status: 'ready', approved: false, date: Date.now(), desc: 'تطبيق', chat: [{ role: 'me', text: 'كبّر خط العناوين' }],
      ck: { screens: { home: code }, plan: { name: 'ميزانيتي الذكية', icon: 'wallet', summary: '', collections: [], screens: [{ id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true }] } } };
    S.apps.unshift(app); saveApps(); openStudio('ab1'); stTab('chat');
    stApproveOpen(); const opened = document.getElementById('approve-modal').classList.contains('on');
    const btn = [...document.querySelectorAll('#ap-content button')].find(x => /أعتمد هذه النسخة/.test(x.textContent)); if (btn) btn.click();
    return { opened, hadBtn: !!btn, approved: app.approved, top: document.getElementById('st-approve').textContent.trim() };
  }, SCR);
  ok('approve modal opens', r1.opened);
  ok('«أعتمد هذه النسخة» approves', r1.hadBtn && r1.approved === true, JSON.stringify(r1));
  ok('top button shows معتمد', /معتمد/.test(r1.top), r1.top);
  // أثناء شغل الوكيل
  const r2 = await p.evaluate(() => {
    document.querySelectorAll('.modal-bg.on').forEach(m => m.classList.remove('on'));
    const app = stApp(); app.approved = false;
    ST.busy = true; ST.busyAt = 0; ST.stage = 'يفهم طلبك'; stTrail(ST.stage); stChat();
    stTrail('يقرأ شاشة الرئيسية'); stTrail('يعدّل خط العناوين'); ST.stage = 'يعدّل خط العناوين';
    document.getElementById('chat-stage').textContent = ST.stage;
    const ab = document.getElementById('st-approve');
    stApproveOpen();
    const t = document.querySelector('.toast, #toast'); 
    return { busyCls: ab.classList.contains('is-busy'), label: ab.textContent.trim(), modal: document.getElementById('approve-modal').classList.contains('on'), toast: t ? t.textContent : '', steps: document.querySelectorAll('#chat-trail .th-step').length, time: (document.getElementById('chat-time') || {}).textContent };
  });
  ok('approve shows the busy label while busy', r2.busyCls && /(الوكيل شغال|المساعد يعمل)/.test(r2.label), r2.label);
  ok('pressing approve while busy explains (no silent)', !r2.modal && /(الوكيل لسه شغال|المساعد ما زال يعمل)/.test(r2.toast), r2.toast);
  ok('thinking trail shows finished steps', r2.steps === 2, String(r2.steps));
  await p.waitForTimeout(2200);
  const t2 = await p.evaluate(() => document.getElementById('chat-time').textContent);
  ok('thinking timer runs', /[١٢٣]/.test(t2), t2);
  await p.screenshot({ path: path.join(OUT, 'busy-light.png') });
  await p.evaluate(() => applyTheme('dark')); await p.waitForTimeout(400);
  await p.screenshot({ path: path.join(OUT, 'busy-dark.png') });
  await p.evaluate(() => applyTheme('light'));
  const r3 = await p.evaluate(() => { ST.busy = false; stChat(); const ab = document.getElementById('st-approve'); return { cls: ab.classList.contains('is-busy'), label: ab.textContent.trim() }; });
  ok('buttons back to normal after agent finishes', !r3.cls && /اعتماد/.test(r3.label), r3.label);
  // فحص المعلومات الناقصة والحواف على شاشة فيها العيوب دي
  const html = await p.evaluate(() => assemble(stApp(), {}));
  const notes = await p.evaluate(async (h) => { const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;left:-10000px;top:0;width:360px;height:780px;border:0'; document.body.appendChild(f);
    f.srcdoc = h; await new Promise(r => f.onload = r); await new Promise(r => setTimeout(r, 1500));
    const d = f.contentDocument, el = d.querySelector('.screen') || d.body; const out = dataGaps(f.contentWindow, el).concat(designAudit(f.contentWindow, d, el)); f.remove(); return out; }, html);
  console.log('notes:', notes.join(' | '));
  ok('catches label with no value', notes.some(n => /معلومة ناقصة: «الميزانية:»/.test(n)));
  ok('label with value not flagged', !notes.some(n => /«المنفق:»/.test(n)));
  ok('catches raw null', notes.some(n => /null/.test(n)));
  ok('catches element outside card edge', notes.some(n => /برّه حافة البطاقة/.test(n)));
  // فهم الطلب المبهم
  const vi = await p.evaluate(async () => {
    const app = stApp(); app.ck.runtime = { home: ['تصميم: العنوان "التصنيفات والميزانيات" مقطوع بنقاط ولا يظهر كاملاً'] };
    const v = [vagueMsg('في مشكلة في الصفحة دي'), vagueMsg('التصميم مزدحم شوية'), vagueMsg('ما بيحفظ'), vagueMsg('أضف شاشة جديدة للإعدادات'), vagueMsg('عدّل', [{}])];
    let seen = '';
    const real = window.ask; window.ask = (k, role, input) => { seen = role + '|' + input; return Promise.resolve(JSON.stringify({ problem: 'عنوان صفحة الرئيسية مقطوع بنقاط', expected: 'العنوان يظهر كاملاً', screens: ['home', 'nope'], evidence: ['الفحص: العنوان مقطوع'], confidence: 0.8 })); };
    const j = await interpretMsg(app, 'k', 'العنوان فيه مشكلة');
    window.ask = (k, role, input) => Promise.resolve(JSON.stringify({ problem: 'x', expected: 'y', confidence: 0.1 }));
    const low = await interpretMsg(app, 'k', 'مشكلة');
    window.ask = real;
    return { v, role: seen.split('|')[0], hasIssues: /مقطوع بنقاط/.test(seen), screens: j && j.screens, low, msg: withInterp('العنوان فيه مشكلة', j) };
  });
  ok('vague messages detected', JSON.stringify(vi.v) === '[true,true,true,false,false]', JSON.stringify(vi.v));
  ok('interpreter sees measured issues', vi.role === 'interpreter' && vi.hasIssues);
  ok('interpreter keeps only real screens', JSON.stringify(vi.screens) === '["home"]', JSON.stringify(vi.screens));
  ok('low confidence ignored', vi.low === null);
  ok('agent gets precise problem + expected', /المتوقع بعد الإصلاح: العنوان يظهر كاملاً/.test(vi.msg) && /@home/.test(vi.msg));
  // القطع الجاهزة على شاشة ٣٦٠
  const COMP = "App.screen({ id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true, render() { return UI.head('التصنيفات والميزانيات', 'ميزانيات الأقسام ومتابعة المنفق', '<button class=\"btn btn-primary\" data-act=\"add\"><i data-lucide=\"plus\"></i>إضافة تصنيف</button>') + UI.stats([['إجمالي الدخل', UI.money(0), 'wallet'], ['إجمالي المصروف', UI.money(0), 'receipt'], ['الميزانية', UI.money(330000), 'pie-chart'], ['الصافي', '', 'scale']]) + UI.actions([{ label: 'إضافة مصروف', icon: 'plus-circle', act: 'exp' }, { label: 'تسجيل دخل', icon: 'arrow-down-left', act: 'inc', kind: 'outline' }]) + ['المصروفات اليومية والطوارئ الشهرية', 'الفواتير والخدمات', 'المواد الغذائية'].map((n, i) => UI.card({ icon: 'shopping-bag', title: n, meta: [['الميزانية', UI.money(15000)], ['المنفق', i === 1 ? '' : UI.money(0)]], progress: .3, actions: [{ icon: 'pencil', act: 'edit', id: 'c' + i }, { icon: 'trash-2', act: 'del', id: 'c' + i, danger: true }] })).join(''); }, async mount(el) {} });";
  const chtml = await p.evaluate((code) => { const a = stApp(); a.ck.screens.home = code; return assemble(a, {}); }, COMP);
  fs.writeFileSync(path.join(OUT, 'comp.html'), chtml);
  const cp = await ctx.newPage(); cp.on('pageerror', e => errors.push('comp: ' + e.message));
  await cp.goto('file://' + path.resolve(OUT, 'comp.html')); await cp.waitForTimeout(1500);
  await cp.screenshot({ path: path.join(OUT, 'components.png') });
  const cm = await cp.evaluate(() => {
    const t = document.querySelector('.page-head .title'), cards = [...document.querySelectorAll('.x-card')], over = (a, b) => { const x = a.getBoundingClientRect(), y = b.getBoundingClientRect(); return Math.min(x.right, y.right) - Math.max(x.left, y.left) > 2 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 2; };
    return { cut: t.scrollWidth > t.clientWidth + 2, acts: [...document.querySelectorAll('.x-actions .btn')].map(b => Math.round(b.getBoundingClientRect().height)),
      hit: cards.some(c => [...c.querySelectorAll('.xc-acts button')].some(b => over(b, c.querySelector('.item-title')))),
      dash: [...document.querySelectorAll('.kv b')].some(b => b.textContent === '—'), statDash: [...document.querySelectorAll('.stat b')].some(b => b.textContent === '—'),
      out: [...document.querySelectorAll('.screen *')].some(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1); }) };
  });
  console.log('comp:', JSON.stringify(cm));
  ok('components: title not cut', !cm.cut);
  ok('components: action buttons one line', cm.acts.length === 2 && cm.acts.every(h => h <= 50), cm.acts.join(','));
  ok('components: card actions never cover title', !cm.hit);
  ok('components: empty value shows —', cm.dash && cm.statDash);
  ok('components: nothing outside screen', !cm.out);
  // بنية التطبيق تختلف: لوحة إدارة، محلي/سحابة، دخول، دفع
  const pf = await p.evaluate(() => {
    const a = normProfile({ admin: 'yes', storage: 'cloud', auth: 'required', payments: [] }, 'تطبيق ميزانية شخصية بدون لوحة تحكم ويشتغل بدون نت');
    const b = normProfile({ admin: 'yes', storage: 'cloud', auth: 'required', payments: ['cod', 'paypal'] }, 'متجر عطور والدفع ببنكك');
    const plan = { name: 'x', screens: [{ id: 'home', route: '/', title: 'الرئيسية', nav: true }], roles: [{ id: 'u', approve: true }, { id: 's', approve: true }], collections: [{ name: 'notes', fields: {} }], payments: { methods: ['cod'] } };
    const app = { id: 'pf1', name: 'x', color: 'green', profile: a, ck: { plan, screens: { home: "App.screen({ id: 'home', route: '/', title: 'الرئيسية', render(){ return '<p>x</p>'; } });" } } };
    applyProfile(app, plan);
    const html = assemble(app, {});
    // إجابة سؤال بنية في نافذة الأسئلة تغيّر القرار
    RQ = { desc: 'تطبيق دروس', key: 'PROXY', ans: { 0: [0] }, data: { summary: 's', profile: normProfile({ admin: 'no', storage: 'cloud', auth: 'optional' }, 'تطبيق دروس'), questions: [{ q: 'لوحة إدارة؟', key: 'admin', options: ['أيوة', 'لا'], values: ['yes', 'no'] }] } };
    const realRun = window.runBuild; let made = null; window.runBuild = (ap) => { made = ap; };
    try { rqStart(); } catch (e) { return { err: e.message }; } window.runBuild = realRun;
    if (made) { S.apps = S.apps.filter(x => x !== made); saveApps(); }
    return { a, b, noAdmin: plan.noAdmin, local: plan.local, auth: plan.auth, roles: plan.roles.length, approve: plan.roles.every(r => !r.approve), hosted: app.hosted, metaAdmin: /"admin":\s*null/.test(html), madeAdmin: made && made.profile.admin, brief: made && made.brief };
  });
  console.log('profile:', JSON.stringify(pf).slice(0, 600));
  ok('explicit «بدون لوحة تحكم» wins', pf.a && pf.a.admin === 'no');
  ok('explicit «بدون نت» → local, no sign-in', pf.a && pf.a.storage === 'local' && pf.a.auth === 'none');
  ok('payments: only supported + «ببنكك» added', pf.b && JSON.stringify(pf.b.payments) === '["cod","bankak"]', pf.b && JSON.stringify(pf.b.payments));
  ok('plan follows profile (no admin, local, no auth)', pf.noAdmin && pf.local && pf.auth === false && pf.roles === 1 && pf.approve && pf.hosted === false);
  ok('built app has no admin panel', pf.metaAdmin);
  ok('answer to architecture question sets decision', pf.madeAdmin === 'yes', String(pf.madeAdmin));
  ok('brief carries architecture decisions for planner', /قرارات البنية/.test(pf.brief || '') && /لوحة الإدارة: نعم/.test(pf.brief || ''));
  // شعارات الإضافات والمهارات
  await p.evaluate(() => { document.querySelectorAll('.modal-bg.on').forEach(m => m.classList.remove('on')); try { closeStudio(); } catch (e) {} localStorage.setItem('bmcp', JSON.stringify([{ id: 'supabase', name: 'Supabase', url: 'https://mcp.supabase.com/mcp', tools: [{ name: 'list_tables', d: '' }] }, { id: 'custom', name: 'خادمي', url: 'https://mcp.example.com/mcp', tools: [] }])); openMcp(); });
  await p.waitForTimeout(900);
  await p.screenshot({ path: path.join(OUT, 'mcp.png') });
  const lg = await p.evaluate(() => ({ brands: document.querySelectorAll('#mcp-modal .mcp-logo.brand use').length, missing: [...document.querySelectorAll('#mcp-modal use')].filter(u => !document.querySelector(u.getAttribute('href'))).map(u => u.getAttribute('href')) }));
  ok('MCP shows official logos', lg.brands >= 7, String(lg.brands));
  ok('every logo symbol exists', !lg.missing.length, lg.missing.join(','));
  await p.evaluate(() => { document.querySelectorAll('.modal-bg.on').forEach(m => m.classList.remove('on')); openSkills('skills'); }); await p.waitForTimeout(1200);
  await p.screenshot({ path: path.join(OUT, 'skills.png') });
  const sk = await p.evaluate(() => { const u = [...document.querySelectorAll('#skills-modal .skx-ico use')].map(x => x.getAttribute('href')); return { n: u.length, distinct: new Set(u).size, missing: u.filter(h => !document.querySelector(h)) }; });
  ok('skills get distinct icons', sk.n >= 10 && sk.distinct >= 10, sk.n + '/' + sk.distinct);
  ok('skill icon symbols exist', !sk.missing.length, sk.missing.join(','));
  await p.evaluate(() => { try { skTab('tools'); } catch (e) {} }); await p.waitForTimeout(1500);
  await p.screenshot({ path: path.join(OUT, 'tools.png') });
  ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
  console.log(R.join('\n')); fs.writeFileSync(path.join(OUT, 'result.txt'), R.join('\n'));
  await b.close(); process.exit(R.some(x => x.startsWith('FAIL')) ? 1 : 0);
})();
