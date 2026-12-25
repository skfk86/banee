// محاكاة تجربة بانِي شاشة شاشة (بلا خادم حقيقي، بلا Firebase، بلا Gemini، بلا مشتريات):
// كل طلبات الخادم (proxyCall) بترجع ردود وهمية حسب السيناريو، ونصوّر كل شاشة فاتح وداكن.
// التشغيل: node e2e/ux-sim.js  (يحتاج playwright)، والنتائج في ux-out/
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const OUT = process.env.OUT || 'ux-out', SRC = path.resolve(process.env.SRC || 'www/sim.html');
fs.mkdirSync(OUT, { recursive: true });
const notes = [], errors = [];
const log = (...a) => { const s = a.join(' '); console.log(s); notes.push(s); };
let n = 0;

async function newPage(b, init) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1.5, locale: 'ar' });
  await ctx.route(/gstatic\.com\/firebasejs|\/vendor\/firebase\//, r => r.abort());
  await ctx.route(/workers\.dev\/providers/, r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, auto: 'gemini', providers: [
    { id: 'gemini', name: 'Gemini Flash', by: 'Google', color: '#4285F4', tags: ['سريع', 'يرى الصور'], vision: true, limits: 'حتى ١٥٠٠ طلب يومياً' },
    { id: 'gemma', name: 'Gemma', by: 'Google', color: '#34A853', tags: ['احتياطي'], limits: 'حصة مشتركة' },
    { id: 'groq', name: 'Llama على Groq', by: 'Groq', color: '#F55036', tags: ['سريع جداً'], limits: 'حدود بالدقيقة' } ] }) }));
  await ctx.route(/googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|script\.google\.com/, r => r.abort());
  await ctx.addInitScript(init || (() => {}));
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push((n + 1) + ' ' + e.message));
  p.on('dialog', d => { notes.push('نافذة متصفح: ' + d.message().slice(0, 120)); d.dismiss().catch(() => {}); });
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);
  return { ctx, p };
}
async function shot(p, name, note) {
  n++; const id = String(n).padStart(2, '0') + '-' + name;
  for (const t of ['light', 'dark']) {
    await p.evaluate(t => { try { applyTheme(t); } catch (e) {} }, t);
    await p.waitForTimeout(350);
    await p.screenshot({ path: path.join(OUT, id + '-' + t + '.png') });
  }
  const toast = await p.evaluate(() => { const el = document.querySelector('.toast.on, #toast.on'); return el ? el.textContent.trim() : ''; }).catch(() => '');
  log('## ' + id + (note ? ' — ' + note : '') + (toast ? '\n   toast: ' + toast : ''));
}
const run = (p, fn, arg) => p.evaluate(fn, arg).catch(e => log('   تعذّر: ' + e.message.split('\n')[0]));
const closeAll = p => run(p, () => { document.querySelectorAll('.modal-bg.on, .modal.on').forEach(m => m.classList.remove('on')); try { openJob = null; } catch (e) {} });

// ── الخادم الوهمي داخل الصفحة ──
function installMock() {
  window.SIM = {
    credits: { plan: 'free', cycle: '', allowance: 250, used: 40, bonus: 0, remaining: 210, adsLeft: 10, adPoints: 15, refillAt: Date.now() + 2 * 3600e3, at: Date.now() },
    ask: 'free_day', playEmail: '', publish: 'ok', apk: 'ready', calls: []
  };
  PROXY_URL = 'https://sim.invalid/exec';
  ['api-note', 'local-note'].forEach(id => { const e = document.getElementById(id); if (e) { e.style.display = 'none'; e.hidden = true; } });
  window.proxyMode = function () { return true; };
  window.proxyCall = function (req) {
    SIM.calls.push(req.op);
    const C = Object.assign({}, SIM.credits, { at: Date.now() });
    const ok = x => Promise.resolve(Object.assign({ ok: true }, x || {}));
    switch (req.op) {
      case 'balance': return ok({ credits: C });
      case 'newApp': return ok({ credits: C });
      case 'ask':
        if (SIM.ask === 'free_day') return ok({ ok: false, error: { code: 'free_day', message: 'خوادم الذكاء المجانية مشغولة الآن', retryAt: Date.now() + 3600e3 }, credits: C });
        if (SIM.ask === 'no_credits') return ok({ ok: false, error: { code: 'no_credits', message: 'نفد رصيدك' }, credits: Object.assign(C, { remaining: 0 }) });
        return ok({ ok: false, error: { code: 'server', message: 'خطأ مؤقت في الخادم' } });
      case 'apkBuild': return ok();
      case 'apkStatus': return ok(SIM.apk === 'ready' ? { state: 'ready', url: 'https://sim.invalid/app.apk', files: { 'app.apk': 'https://sim.invalid/app.apk', 'app.aab': 'https://sim.invalid/app.aab', 'keybox.enc': 'x' } } : { state: SIM.apk });
      case 'apkKeybox': return ok({ keybox: btoa('Salted__' + '12345678' + 'fake-encrypted-key-data') });
      case 'playStatus': return ok({ email: SIM.playEmail });
      case 'playLink': SIM.playEmail = 'publisher@my-app.iam.gserviceaccount.com'; return ok({ email: SIM.playEmail });
      case 'playUnlink': SIM.playEmail = ''; return ok();
      case 'playPublish':
        if (SIM.publish === 'ok') return ok({ versionCode: 3, track: req.track, draft: false });
        if (SIM.publish === 'draft') return ok({ versionCode: 1, track: req.track, draft: true });
        return ok({ ok: false, error: { code: 'play', message: 'التطبيق ' + req.pkg + ' غير موجود في حسابك بعد. Google تشترط رفع أول نسخة يدوياً: أنشئ التطبيق في Play Console وارفع ملف AAB مرة واحدة، ثم ارجع هنا.' } });
      case 'refInfo': return ok({ code: 'ALOSH7', invited: 2, qualified: 1, points: 2000 });
      default: return ok({ credits: C });
    }
  };
}

// تطبيق جاهز (خطة «عيادتي» من أمثلة بانِي) بشاشات بسيطة، عشان الاستوديو والمعاينة والنشر
function readyApp(status) {
  const ex = (LEARNED.examples || []).find(e => e.plan && /عيادت/.test(e.plan.name)) || LEARNED.examples[0];
  const plan = JSON.parse(JSON.stringify(ex.plan)), screens = {};
  plan.screens.forEach(s => {
    screens[s.id] = "App.screen({\n  id: '" + s.id + "', route: '" + s.route + "', title: '" + s.title + "', icon: 'home', nav: " + !!s.nav + ",\n" +
      "  render() { return `<div class=\"hero\"><h2>" + s.title + "</h2><p>" + plan.summary.replace(/[`$\\]/g, '') + "</p></div><div class=\"card\"><b>د. أحمد صالح</b><p>باطنية · رسوم الكشف 5000 ج.س</p></div><div class=\"card\"><b>د. سارة عثمان</b><p>أطفال · رسوم الكشف 4000 ج.س</p></div>`; },\n" +
      "  async mount(el) {}\n});";
  });
  const steps = newSteps(); steps.forEach(s => { s.state = status === 'ready' ? 'done' : s.state; });
  return { id: 'sim' + Math.random().toString(36).slice(2, 8), name: plan.name, desc: ex.idea.split('\n')[0].replace('وصف التطبيق: ', ''), code: '', screens: [], date: new Date().toISOString(),
    status, progress: status === 'ready' ? 100 : 46, color: 'auto', auth: 'yes', kit: null, steps,
    ck: { plan, screens, design: normalizeDesign({}, 'auto'), content: {}, fixed: {} }, now: status === 'building' ? 'كتابة الشاشة ٢ من ٥' : '' };
}

(async () => {
  const b = await chromium.launch();
  const base = () => { localStorage.setItem('buser', JSON.stringify({ uid: 'sim', name: 'علوش', email: 'sim@banee.app' })); localStorage.setItem('bonb', '1'); };

  // ١) أول فتح: التعريف ثم تسجيل الدخول
  { const { ctx, p } = await newPage(b);
    await shot(p, 'onboarding-1', 'أول فتح للتطبيق');
    await run(p, () => onbNext()); await p.waitForTimeout(500); await shot(p, 'onboarding-2');
    await run(p, () => { onbNext(); onbNext(); }); await p.waitForTimeout(800); await shot(p, 'auth', 'شاشة الدخول بعد التعريف');
    await ctx.close(); }
  // ٢) بلا اتصال بالخادم (الإعداد الحقيقي: PROXY_URL موجود وFirebase ما وصل)
  { const real = path.resolve('www/sim-real.html');
    const { ctx, p } = await newPage(b, () => { localStorage.setItem('bonb', '1'); });
    await p.goto('file://' + real); await p.waitForTimeout(10500);
    await shot(p, 'offline-start', 'فتح التطبيق بدون إنترنت أو والخادم ما رد');
    await ctx.close(); }

  // ٣) المستخدم المجاني
  const { ctx, p } = await newPage(b, base);
  await run(p, installMock); await p.addScriptTag({ content: readyApp.toString() }); await run(p, () => refreshCredits(true)); await p.waitForTimeout(800);
  await shot(p, 'home-free', 'الرئيسية للمستخدم المجاني (210 نقطة)');
  await run(p, () => { const k = document.querySelector('[data-kit]'); if (k) pickKit(k); const t = document.getElementById('adesc'); t.value = 'تطبيق عيادة: المريض يحجز موعداً مع طبيب ويرى مواعيده، والطبيب يرى مواعيد اليوم'; t.dispatchEvent(new Event('input')); });
  await shot(p, 'build-form', 'كتابة فكرة التطبيق واختيار نظام جاهز');
  await run(p, () => buildApp()); await p.waitForTimeout(3000);
  await shot(p, 'build-start-busy', 'ضغط «ابنِ» والخوادم المجانية مشغولة (طابور)');
  await closeAll(p);
  // قائمة التطبيقات بحالات مختلفة
  await run(p, () => {
    const a = readyApp('ready'), bld = readyApp('building'), fail = readyApp('failed');
    bld.name = 'متجر حلويات'; bld.steps.forEach((s, i) => s.state = i < 3 ? 'done' : i === 3 ? 'cur' : 'todo');
    fail.name = 'تطبيق مدرسة'; fail.error = 'توقف البناء لأن التطبيق أُغلق، اضغط متابعة لإكماله من حيث توقف';
    S.apps = [bld, a, fail].concat(S.apps.filter(x => !/^sim/.test(x.id))); window.SIM_READY = a.id; window.SIM_BLD = bld.id; goTo('apps'); renderApps();
  });
  await p.waitForTimeout(600); await shot(p, 'apps-list', 'تطبيقاتي: واحد يُبنى، واحد جاهز، واحد متوقف');
  await run(p, () => openJobView(SIM_BLD)); await p.waitForTimeout(600); await shot(p, 'job-progress', 'متابعة البناء');
  await closeAll(p);
  // الرصيد خلص
  await run(p, () => { SIM.credits = Object.assign({}, SIM.credits, { remaining: 0, used: 250 }); SIM.ask = 'no_credits'; refreshCredits(true); });
  await p.waitForTimeout(600); await run(p, () => goTo('build')); await shot(p, 'credits-out', 'الرصيد المجاني خلص');
  await run(p, () => { const t = document.getElementById('adesc'); t.value = 'تطبيق مكتبة لاستعارة الكتب ومتابعة مواعيد الإرجاع'; t.dispatchEvent(new Event('input')); buildApp(); }); await p.waitForTimeout(1500);
  await shot(p, 'credits-out-build', 'محاولة بناء بدون رصيد');
  await closeAll(p);
  await run(p, () => goTo('prof')); await p.waitForTimeout(500); await shot(p, 'profile-free', 'الحساب للمستخدم المجاني');
  await run(p, () => openUpgrade()); await p.waitForTimeout(700); await shot(p, 'plans-free', 'شاشة الخطط');
  await run(p, () => { const m = document.querySelector('#upg-modal .modal, #upg-modal > div'); if (m) m.scrollTop = 99999; }); await p.waitForTimeout(400); await shot(p, 'plans-bottom', 'أسفل شاشة الخطط');
  await run(p, () => { const m = document.querySelector('#upg-modal .modal, #upg-modal > div'); if (m) m.scrollTop = 0; });
  await run(p, () => { const y = document.querySelector('[data-cyc=year], #cyc-year, .cyc button:last-child'); if (y) y.click(); }); await p.waitForTimeout(500); await shot(p, 'plans-yearly', 'الخطط السنوية');
  await run(p, () => { const btn = [...document.querySelectorAll('#upg-modal button')].find(x => /اشترك|ترقية|اختر/.test(x.textContent)); if (btn) btn.click(); }); await p.waitForTimeout(800);
  await shot(p, 'buy-on-web', 'ضغط «اشترك» خارج تطبيق أندرويد');
  await closeAll(p);

  // ٤) بداية الاشتراك (الخادم أكّد خطة محترف)
  await run(p, () => { SIM.credits = { plan: 'key', cycle: 'month', allowance: 750, used: 50, bonus: 0, remaining: 700, adsLeft: 0, adPoints: 15, refillAt: 0, at: Date.now() }; SIM.ask = 'free_day'; refreshCredits(true); });
  await p.waitForTimeout(900); await run(p, () => goTo('build')); await shot(p, 'home-pro', 'بعد ما الخادم أكّد اشتراك «مفتاحك الخاص»');
  await run(p, () => goTo('prof')); await p.waitForTimeout(500); await shot(p, 'profile-pro', 'الحساب للمشترك');
  await run(p, () => openUpgrade()); await p.waitForTimeout(700); await shot(p, 'plans-pro', 'الخطط والمستخدم مشترك');
  await run(p, () => { const m = document.querySelector('#upg-modal .modal, #upg-modal > div'); if (m) m.scrollTop = 99999; }); await p.waitForTimeout(400); await shot(p, 'plans-pro-bottom', 'أسفل الخطط للمشترك');
  await closeAll(p);
  // ٤ب) قرب الانتهاء والتجديد مقفول
  await run(p, () => { SIM.credits = Object.assign({}, SIM.credits, { until: Date.now() + 2 * 864e5, renew: false }); refreshCredits(true); });
  await p.waitForTimeout(800); await run(p, () => goTo('build')); await shot(p, 'pro-expiring', 'اشتراك ينتهي بعد يومين والتجديد مقفول');
  // ٥) انتهاء الاشتراك (الخادم رجّعه مجاني)
  await run(p, () => { SIM.credits = Object.assign({}, SIM.credits, { until: 0, renew: true, plan: 'free', cycle: '', allowance: 250, used: 0, remaining: 250, adsLeft: 10, refillAt: Date.now() + 3 * 3600e3 }); refreshCredits(true); });
  await p.waitForTimeout(900); await run(p, () => goTo('build')); await p.waitForTimeout(400); await shot(p, 'home-expired', 'الرئيسية بعد انتهاء الاشتراك');
  await run(p, () => goTo('prof')); await p.waitForTimeout(400); await shot(p, 'profile-expired', 'بعد انتهاء الاشتراك');
  await run(p, () => goTo('apps')); await p.waitForTimeout(500); await shot(p, 'apps-after-expiry', 'تطبيقاتي بعد انتهاء الاشتراك (المزامنة)');

  // ٦) الاستوديو
  await run(p, () => openStudio(SIM_READY)); await p.waitForTimeout(1500);
  for (const t of ['preview', 'chat', 'files', 'editor']) { await run(p, t => stTab(t), t); await p.waitForTimeout(700); await shot(p, 'studio-' + t, 'الاستوديو: ' + t); }
  await run(p, () => { const ta = document.getElementById('ed-ta'); ta.value = ta.value.replace('App.screen({', 'App.screen({{'); edInput({}); }); await p.waitForTimeout(600);
  await shot(p, 'editor-error', 'المحرر بعد خطأ صياغة');
  await run(p, () => stRevert && stRevert());
  // ٧) الاعتماد ثم أندرويد والمتجر
  await run(p, () => stApproveOpen()); await p.waitForTimeout(700); await shot(p, 'approve', 'نافذة اعتماد التطبيق');
  await run(p, () => { const a = stApp(); a.approved = true; saveApps(); stRender(); stAndroid(); }); await p.waitForTimeout(900);
  await shot(p, 'android-sheet', 'نافذة أندرويد والمتجر');
  const toSt = () => run(p, () => { const e = document.getElementById('apk-st'); if (e) e.scrollIntoView({ block: 'center' }); });
  await run(p, () => { const app = stApp(); const id = 'a'.repeat(20); app.apkBuild = { id, at: Date.now(), store: true, k: 'b'.repeat(64), vc: 1, pkg: 'com.alloush.clinic' }; apkPoll(app, id, 1); });
  await p.waitForTimeout(1500); await toSt(); await shot(p, 'store-building', 'بناء حزمة المتجر في السحابة');
  await p.waitForTimeout(15500); await toSt(); await shot(p, 'store-ready-keywarn', 'حزمة المتجر جاهزة: تنبيه نسخ مفتاح التوقيع');
  await run(p, () => playPublishGo('internal')); await p.waitForTimeout(800); await shot(p, 'publish-not-linked', 'نشر بدون ربط حساب Play');
  await run(p, () => { const m = document.querySelector('#play-modal .modal, #play-modal > div'); if (m) m.scrollTop = 99999; }); await p.waitForTimeout(400);
  await shot(p, 'play-link-bottom', 'أسفل نافذة الربط');
  await run(p, () => closeModal('play-modal'));
  await run(p, () => { SIM.playEmail = 'publisher@my-app.iam.gserviceaccount.com'; S.playEmail = SIM.playEmail; }); 
  await run(p, () => playPublishGo('internal')); await p.waitForTimeout(800); await toSt(); await shot(p, 'publish-blocked-key', 'محاولة نشر قبل نسخ المفتاح');
  await run(p, () => keySkip()); await run(p, () => playPublishGo('internal')); await p.waitForTimeout(1200);
  await toSt(); await shot(p, 'publish-first-guide', 'أول نشر: خطوة الرفع اليدوي قبل المحاولة');
  await run(p, () => playFirstDone()); await p.waitForTimeout(600); await toSt(); await shot(p, 'publish-first-ack', 'بعد «رفعت أول نسخة»');
  await run(p, () => { SIM.publish = 'missing'; playPublishGo('internal'); }); await p.waitForTimeout(1200);
  await toSt(); await shot(p, 'publish-first-time-error', 'لو قال رفع وما رفع: الخطأ ويرجع الدليل');
  await run(p, () => playFirstDone());
  await run(p, () => { SIM.publish = 'draft'; playPublishGo('internal'); }); await p.waitForTimeout(1200); await toSt(); await shot(p, 'publish-draft', 'رُفع كمسودة');
  await run(p, () => { SIM.publish = 'ok'; playPublishGo('production'); }); await p.waitForTimeout(800); await toSt(); await shot(p, 'publish-prod-confirm', 'تأكيد قبل النشر للإنتاج');
  await run(p, () => playPublishGo('production', true)); await p.waitForTimeout(1200); await toSt(); await shot(p, 'publish-ok', 'رُفع للإنتاج بعد التأكيد');
  await closeAll(p);
  await run(p, () => { document.getElementById('studio').hidden = true; document.body.classList.remove('in-studio'); goTo('prof'); });
  // ٨) النوافذ الباقية
  const modals = [['skills', () => openSkills('skills')], ['plugins', () => openSkills('plugins')], ['mcp', () => openMcp()], ['own-key', () => openKeyModal()],
    ['engines', () => openEngine()], ['referrals', () => openRef()], ['help', () => openModal('help-modal')], ['more', () => openModal('more-modal')], ['delete-account', () => deleteAccountAsk()]];
  for (const [name, fn] of modals) { await closeAll(p); await run(p, fn); await p.waitForTimeout(700); await shot(p, 'modal-' + name); }
  await closeAll(p);
  // ٨ب) ضغط على الخوادم المجانية: كل المفاتيح وصلت حدها
  const FREE = { plan: 'free', cycle: '', allowance: 250, used: 40, bonus: 0, remaining: 210, adsLeft: 10, adPoints: 15, refillAt: Date.now() + 2 * 3600e3, until: 0, renew: true };
  await run(p, (F) => { SIM.credits = F; SIM.ask = 'free_day'; refreshCredits(true); goTo('build'); }, FREE); await p.waitForTimeout(800);
  await run(p, () => { BUSY_AT = 0; askProxy('analyst', 'اختبار').catch(() => {}); }); await p.waitForTimeout(1500);
  await shot(p, 'busy-day-free', 'كل المفاتيح المجانية وصلت حدها اليوم: مستخدم مجاني');
  await run(p, () => busyGo('sub')); await p.waitForTimeout(700); await shot(p, 'busy-to-plans', 'ضغط «اشترك وابنِ بلا انتظار»');
  await closeAll(p);
  await run(p, () => { BUSY_AT = 0; busyNotice('now', Date.now() + 3 * 60000); }); await p.waitForTimeout(700);
  await shot(p, 'busy-now-free', 'كل المحركات مزدحمة هذه اللحظة: مستخدم مجاني');
  await closeAll(p);
  await run(p, () => { SIM.credits = { plan: 'key', cycle: 'month', allowance: 750, used: 50, bonus: 0, remaining: 700, adsLeft: 0, adPoints: 15, refillAt: 0, until: 0, renew: true }; refreshCredits(true); });
  await p.waitForTimeout(800); await run(p, () => { BUSY_AT = 0; busyNotice('day', Date.now() + 5 * 3600e3); }); await p.waitForTimeout(700);
  await shot(p, 'busy-day-sub', 'كل المفاتيح وصلت حدها: مشترك بدون مفتاحه');
  await run(p, () => busyGo('key')); await p.waitForTimeout(800); await shot(p, 'busy-to-key', 'ضغط «أضف مفتاحك الخاص»');
  await closeAll(p);
  await run(p, (F) => { SIM.credits = F; refreshCredits(true); }, FREE);
  // ٩) انقطاع الإنترنت أثناء الاستخدام
  await ctx.setOffline(true); await run(p, () => window.dispatchEvent(new Event('offline'))); await run(p, () => goTo('build')); await p.waitForTimeout(800);
  await shot(p, 'went-offline', 'الإنترنت قطع أثناء الاستخدام');

  fs.writeFileSync(path.join(OUT, 'notes.md'), notes.join('\n') + '\n\n## أخطاء الصفحة\n' + (errors.length ? errors.map(e => '- ' + e).join('\n') : 'لا يوجد') + '\n');
  console.log('صور:', n, 'أخطاء:', errors.length);
  await b.close();
})().catch(e => { console.error(e); fs.writeFileSync(path.join(OUT, 'notes.md'), notes.join('\n') + '\n\nفشل: ' + e.stack); process.exit(1); });
