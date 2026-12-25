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
  ok('approve shows «الوكيل شغال» while busy', r2.busyCls && /الوكيل شغال/.test(r2.label), r2.label);
  ok('pressing approve while busy explains (no silent)', !r2.modal && /الوكيل لسه شغال/.test(r2.toast), r2.toast);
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
  ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
  console.log(R.join('\n')); fs.writeFileSync(path.join(OUT, 'result.txt'), R.join('\n'));
  await b.close(); process.exit(R.some(x => x.startsWith('FAIL')) ? 1 : 0);
})();
