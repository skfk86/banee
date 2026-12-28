// معاينة شعارات المزودين في شاشة المحركات: غير مشترك (فاتح/داكن) ومشترك بمحرك DeepSeek (فاتح/داكن)
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/engine-logos';
fs.mkdirSync(OUT, { recursive: true });
const errors = [], fails = [];
// كان الاختبار بيصوّر بس وما بيطبع PASS ولا FAIL، فما ممكن يفشل: هسه بيتحقق من الشعارات والمتابعة ويفشل على أي خطأ
const ok = (name, cond, info) => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' :: ' + (info || ''))); if (!cond) fails.push(name); };
const P = (paid) => ({ ok: true, auto: 'gemini', paid: paid ? { state: 'ok' } : null, providers: [
  { id: 'gemini', name: 'Gemini Flash', by: 'Google', color: '#4285F4', tags: ['best'], vision: true, limits: { day: 'حصة يومية كبيرة' }, state: 'ok' },
  { id: 'groq', name: 'Groq', by: 'سرعة عالية', color: '#F55036', tags: ['fast'], limits: { day: 'حدود بالدقيقة' }, state: 'ok' },
  { id: 'openrouter', name: 'OpenRouter', by: 'نماذج مجانية متعددة', color: '#6467F2', limits: { day: 'حصة يومية' }, state: 'busy' },
  { id: 'gemma', name: 'Gemma', by: 'نموذج Google المفتوح', color: '#1A73E8', tags: ['big'], limits: { day: 'حصة كبيرة' }, state: 'ok' },
  { id: 'workersai', name: 'Workers AI', by: 'Cloudflare', color: '#F38020', limits: { day: 'حصة يومية' }, state: 'ok' } ] });
(async () => {
  const b = await chromium.launch();
  for (const paid of [false, true]) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ar' });
    await ctx.route(/gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/, r => r.abort());
    await ctx.route(/workers\.dev\/providers/, r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(P(paid)) }));
    await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'سارة', email: 'sara@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
    const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
    await p.goto('file://' + SRC); await p.waitForTimeout(2500);
    const run = (fn, arg) => p.evaluate(fn, arg).catch(e => { console.log('تعذّر:', e.message.split('\n')[0]); fails.push('step: ' + e.message.split('\n')[0]); });
    await run((paid) => {
      window.SIM = { credits: { plan: paid ? 'pro' : 'free', cycle: 'month', allowance: 6300, used: 300, bonus: 0, remaining: 6000, adsLeft: 0, adPoints: 15, refillAt: 0, until: Date.now() + 20 * 864e5, renew: true, at: Date.now() } };
      PROXY_URL = 'https://sim.invalid/exec'; window.proxyMode = () => true;
      window.proxyCall = () => Promise.resolve({ ok: true, credits: Object.assign({}, SIM.credits, { at: Date.now() }) });
      try { applyTheme('light'); } catch (e) {} refreshCredits(true);
    }, paid);
    await p.waitForTimeout(800);
    await run(() => { goTo('prof'); openEngine(); }); await p.waitForTimeout(1800);
    const tag = paid ? 'sub' : 'free';
    for (const th of ['light', 'dark']) {
      await run(t => applyTheme(t), th); await p.waitForTimeout(500);
      await run(() => { const s = document.querySelector('.modal-bg.on .modal-sheet'); if (s) s.scrollTop = 0; });
      await p.screenshot({ path: path.join(OUT, tag + '-' + th + '-1.png') });
      await run(() => { const c = document.querySelectorAll('#eng-list .eng-card'); const l = c[c.length - 1]; if (l) l.scrollIntoView({ block: 'end' }); });
      await p.waitForTimeout(400);
      await p.screenshot({ path: path.join(OUT, tag + '-' + th + '-2.png') });
      console.log('shot', tag, th);
    }
    // شاشة الخطط والحساب والرئيسية
    await run(() => { document.querySelectorAll('.modal-bg.on').forEach(m => m.classList.remove('on')); });
    if (paid) await run(() => { SIM.credits.plan = 'key'; refreshCredits(true); });
    await p.waitForTimeout(700);
    for (const th of ['light', 'dark']) {
      await run(t => applyTheme(t), th);
      await run(() => openUpgrade()); await p.waitForTimeout(1200);
      await p.screenshot({ path: path.join(OUT, 'plans-' + tag + '-' + th + '-1.png') });
      await run(() => { const c = document.querySelector('.tier-h'); if (c) c.scrollIntoView({ block: 'start' }); });
      await p.waitForTimeout(700);
      await p.screenshot({ path: path.join(OUT, 'plans-' + tag + '-' + th + '-tiers.png') });
      await run(() => { const c = document.querySelector('.cmp2') || document.querySelector('#plans-box .plan-opt'); if (c) c.scrollIntoView({ block: 'start' }); });
      await p.waitForTimeout(900);
      await p.screenshot({ path: path.join(OUT, 'plans-' + tag + '-' + th + '-2.png') });
      await run(() => { document.querySelectorAll('.modal-bg.on').forEach(m => m.classList.remove('on')); goTo('prof'); window.scrollTo(0, 0); document.querySelectorAll('.scr').forEach(s => s.scrollTop = 0); });
      await p.waitForTimeout(600);
      await p.screenshot({ path: path.join(OUT, 'profile-' + tag + '-' + th + '.png') });
      await run(() => { goTo('build'); }); await p.waitForTimeout(600);
      await p.screenshot({ path: path.join(OUT, 'home-' + tag + '-' + th + '.png') });
    }
    if (!paid) { // نافذة ربط Google Play، واشتراك منتهي
      for (const th of ['light', 'dark']) {
        await run(t => applyTheme(t), th);
        await run(() => { window.proxyCall = () => Promise.resolve({ ok: true }); openPlayLink(); }); await p.waitForTimeout(1200);
        await p.screenshot({ path: path.join(OUT, 'playlink-' + th + '-1.png') });
        await run(() => { const d = document.querySelector('.pls-help'); if (d) { d.open = true; d.scrollIntoView({ block: 'start' }); } }); await p.waitForTimeout(500);
        await p.screenshot({ path: path.join(OUT, 'playlink-' + th + '-2.png') });
        await run(() => { const d = document.getElementById('pl-drop'); d.classList.add('on'); document.getElementById('pl-fname').textContent = 'banee-publish-3f2a1c.json'; document.getElementById('pl-fsub').textContent = '٢٫٣ كيلوبايت · اضغط «تحقق واربط»'; document.getElementById('pl-go').disabled = false; d.scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(400);
        await p.screenshot({ path: path.join(OUT, 'playlink-' + th + '-3.png') });
        await run(() => document.querySelectorAll('.modal-bg.on').forEach(m => m.classList.remove('on')));
      }
      const ex = await p.evaluate(async () => {
        localStorage.removeItem('subEndSeen'); S.profile = Object.assign(S.profile || {}, { plan: 'key', planSource: 'google_play', planUntil: Date.now() + 20 * 864e5 }); S.credits = null;
        setCredits({ plan: 'free', planWhy: 'state:SUBSCRIPTION_STATE_EXPIRED', allowance: 250, used: 0, remaining: 250, at: Date.now() });
        goTo('prof'); await new Promise(r => setTimeout(r, 400));
        return 'profile=' + S.profile.plan + ' card=' + document.getElementById('plan-nm').textContent + ' toast=' + ((document.querySelector('.toast') || {}).textContent || '') + ' modal=' + (document.getElementById('verify-modal').classList.contains('on') ? document.getElementById('verify-content').textContent : 'none');
      });
      await p.waitForTimeout(400); await p.screenshot({ path: path.join(OUT, 'expired-modal.png') });
      await run(() => document.querySelectorAll('.modal-bg.on').forEach(m => m.classList.remove('on'))); await p.waitForTimeout(300);
      console.log('EXPIRED', ex); fs.writeFileSync(path.join(OUT, 'expired-test.txt'), ex);
      await p.screenshot({ path: path.join(OUT, 'expired-profile.png') });
      await run(() => { document.querySelectorAll('.toast').forEach(t => t.remove()); });
      const er = await p.evaluate(async () => { CLOUD = true; FB = FB || { a: {}, f: {} }; FB.auth = { currentUser: { uid: 'shot', email: 'sara@banee.app', getIdToken: () => Promise.resolve('t') } }; PROXY_URL = 'https://sim.invalid/exec'; S.credits = null; S.creditsErr = false; window.proxyCall = () => Promise.reject(new Error('net')); await refreshCredits(true); document.querySelectorAll('.toast').forEach(t => t.remove()); return document.getElementById('plan-apps').textContent + ' / ' + document.getElementById('plan-cnt').textContent; });
      console.log('CREDITS-ERR', er); fs.appendFileSync(path.join(OUT, 'expired-test.txt'), ' | err=' + er);
      await run(() => { window.scrollTo(0, 0); }); await p.waitForTimeout(300);
      await p.screenshot({ path: path.join(OUT, 'credits-error.png') });
      await run(() => { REF.data = null; window.proxyCall = () => Promise.reject(Object.assign(new Error('t'), { name: 'TimeoutError' })); openRef(); }); await p.waitForTimeout(800);
      await p.screenshot({ path: path.join(OUT, 'ref-error.png') });
      await run(() => document.querySelectorAll('.modal-bg.on').forEach(m => m.classList.remove('on')));
      await run(() => { document.querySelectorAll('.toast').forEach(t => t.remove()); VERIFY.shown = false; verifyNotice(true); }); await p.waitForTimeout(700);
      await p.screenshot({ path: path.join(OUT, 'verify-email.png') });
      await run(() => document.querySelectorAll('.modal-bg.on').forEach(m => m.classList.remove('on')));
      for (const th of ['light', 'dark']) { // شاشة «مفتاحك الخاص» بشعارات المزودين
        await run(t => applyTheme(t), th);
        await run(() => { openKeyModal(); const g = document.getElementById('pv-grid'); if (g) g.scrollIntoView({ block: 'start' }); }); await p.waitForTimeout(800);
        await p.screenshot({ path: path.join(OUT, 'ownkey-' + th + '.png') });
        await run(() => document.querySelectorAll('.modal-bg.on').forEach(m => m.classList.remove('on')));
      }
    }
    if (!paid) { // متابعة آخر بناء بعد فتح التطبيق تاني
      const res = await p.evaluate(async () => {
        const out = [];
        window.proxyCall = (req) => Promise.resolve(req.op === 'apkStatus' ? { ok: true, state: 'ready', url: 'https://sim.invalid/new.apk', files: { 'app.apk': 'https://sim.invalid/new.apk' } } : { ok: true, keybox: '' });
        const st = document.createElement('div'); st.id = 'apk-st'; st.hidden = true; document.body.appendChild(st);
        const a1 = { id: 'r1', apkBuild: { id: 'x'.repeat(20), url: 'https://sim.invalid/old.apk', at: Date.now() } };
        apkResume(a1); await new Promise(r => setTimeout(r, 300));
        out.push('ready-before: ' + /new\.apk/.test(st.innerHTML) + ' url=' + a1.apkBuild.url);
        const a2 = { id: 'r2', apkBuild: { id: 'y'.repeat(20), at: Date.now() } };
        apkResume(a2); out.push('pending-shows: ' + /نتابع/.test(st.textContent) + ' polling=' + (APK_POLL === 'y'.repeat(20)));
        await new Promise(r => setTimeout(r, 16000));
        out.push('pending-ready: ' + /تطبيقك جاهز/.test(st.textContent) + ' url=' + a2.apkBuild.url + ' poll=' + JSON.stringify(APK_POLL));
        const a3 = { id: 'r3', apkBuild: { id: 'z'.repeat(20), at: Date.now() - 8 * 864e5 } }; st.innerHTML = 'old'; apkResume(a3); out.push('expired-skip: ' + /انتهت صلاحية/.test(st.innerHTML));
        st.remove(); return out.join(' | ');
      });
      console.log('RESUME', res);
      ok('resume shows a build that finished while the app was closed', /ready-before: true/.test(res) && /pending-ready: true/.test(res) && /expired-skip: true/.test(res), res);
      fs.writeFileSync(path.join(OUT, 'resume-test.txt'), res);
    }
    const n = await p.evaluate(() => [...document.querySelectorAll('#eng-list .lg use')].map(u => u.getAttribute('href')).join(','));
    console.log('logos', tag, n);
    ok('engine screen shows a logo for each provider (' + tag + ')', n.split(',').filter(Boolean).length >= 5, n);
    await ctx.close();
  }
  await b.close();
  fs.writeFileSync(path.join(OUT, 'errors.txt'), errors.join('\n') || 'none');
  console.log('page errors:', errors.length);
  ok('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  ok('every scripted step ran', !fails.some(f => f.startsWith('step:')), fails.filter(f => f.startsWith('step:')).slice(0, 3).join(' | '));
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.log('CRASH ' + e.message); process.exit(1); });
