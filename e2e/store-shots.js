// لقطات Google Play لبانِي: نصوّر شاشات التطبيق الحقيقية بخادم وهمي، ثم نركّبها في إطار تسويقي 1080×1920 بعنوان عربي
// تشغيل جديد على نسخة 2bb4cb1
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), RAW = 'store-raw', OUT = 'store/play/ar/images/phoneScreenshots';
fs.mkdirSync(RAW, { recursive: true }); fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const errors = [];

const PROVIDERS = { ok: true, auto: 'gemini', providers: [
  { id: 'gemini', name: 'Gemini Flash', by: 'Google', color: '#4285F4', tags: ['سريع', 'يرى الصور'], vision: true, limits: 'حصة يومية كبيرة', state: 'ok' },
  { id: 'groq', name: 'Llama على Groq', by: 'Groq', color: '#F55036', tags: ['سريع جداً'], limits: 'حدود بالدقيقة', state: 'ok' },
  { id: 'openrouter', name: 'OpenRouter', by: 'OpenRouter', color: '#6366F1', tags: ['نماذج متعددة'], limits: 'حصة يومية', state: 'ok' },
  { id: 'gemma', name: 'Gemma', by: 'Google', color: '#34A853', tags: ['احتياطي'], limits: 'حصة كبيرة', state: 'ok' },
  { id: 'workersai', name: 'Workers AI', by: 'Cloudflare', color: '#F38020', tags: ['دائم التوفر'], limits: 'حصة يومية', state: 'ok' } ] };

function installMock() {
  window.SIM = { credits: { plan: 'key', cycle: 'month', allowance: 750, used: 50, bonus: 0, remaining: 700, adsLeft: 0, adPoints: 15, refillAt: 0, until: 0, renew: true, at: Date.now() } };
  PROXY_URL = 'https://sim.invalid/exec';
  ['api-note', 'local-note'].forEach(id => { const e = document.getElementById(id); if (e) { e.style.display = 'none'; e.hidden = true; } });
  window.proxyMode = () => true;
  window.proxyCall = function (req) {
    const ok = x => Promise.resolve(Object.assign({ ok: true }, x || {}));
    const C = Object.assign({}, SIM.credits, { at: Date.now() });
    if (req.op === 'apkStatus') return ok({ state: 'ready', url: 'https://sim.invalid/app.apk', files: { 'app.apk': 'https://sim.invalid/app.apk', 'app.aab': 'https://sim.invalid/app.aab' } });
    if (req.op === 'apkKeybox') return ok({ keybox: btoa('Salted__12345678fake') });
    if (req.op === 'playStatus') return ok({ email: 'publisher@my-app.iam.gserviceaccount.com' });
    return ok({ credits: C });
  };
}
function clinicApp(status) {
  const ex = (LEARNED.examples || []).find(e => e.plan && /عيادت/.test(e.plan.name)) || LEARNED.examples[0];
  const plan = JSON.parse(JSON.stringify(ex.plan)), screens = {};
  const docs = [['د. سارة عثمان', 'أطفال', 'متاحة اليوم 4:00 م'], ['د. أحمد صالح', 'باطنية', 'متاح غداً 10:30 ص'], ['د. ليلى حسن', 'جلدية', 'متاحة اليوم 6:15 م']];
  const cards = docs.map(d => '<div class="card"><b>' + d[0] + '</b><p>' + d[1] + ' · ' + d[2] + '</p></div>').join('');
  plan.screens.forEach(s => {
    screens[s.id] = "App.screen({ id: '" + s.id + "', route: '" + s.route + "', title: '" + s.title + "', icon: 'home', nav: " + !!s.nav + ",\n" +
      "  render() { return `<div class=\"hero\"><h2>" + s.title + "</h2><p>احجز موعدك مع طبيبك بسهولة، وتابع مواعيدك في مكان واحد.</p></div>" + cards + "`; },\n  async mount(el) {}\n});";
  });
  const steps = newSteps(); if (status === 'ready') steps.forEach(s => { s.state = 'done'; });
  return { id: 'sim' + Math.random().toString(36).slice(2, 8), name: plan.name, desc: 'تطبيق عيادة: المريض يحجز موعداً مع طبيب ويرى مواعيده', code: '', screens: [], date: new Date().toISOString(),
    status, progress: status === 'ready' ? 100 : 62, color: 'auto', auth: 'yes', kit: null, steps, approved: status === 'ready',
    ck: { plan, screens, design: normalizeDesign({}, 'auto'), content: {}, fixed: {} } };
}

async function rawShots(b) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, locale: 'ar' });
  await ctx.route(/gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|script\.google\.com/, r => r.abort());
  await ctx.route(/workers\.dev\/providers/, r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(PROVIDERS) }));
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'سارة', email: 'sara@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);
  const run = (fn, arg) => p.evaluate(fn, arg).catch(e => console.log('تعذّر:', e.message.split('\n')[0]));
  const snap = async name => { await p.waitForTimeout(700); await p.evaluate(() => { const t = document.querySelector('.toast'); if (t) t.remove(); }); await p.screenshot({ path: path.join(RAW, name + '.png') }); console.log('raw', name); };
  const closeAll = () => run(() => document.querySelectorAll('.modal-bg.on').forEach(m => m.classList.remove('on')));
  await run(installMock); await p.addScriptTag({ content: clinicApp.toString() });
  await run(() => { try { applyTheme('light'); } catch (e) {} refreshCredits(true); });
  await p.waitForTimeout(800);
  // ١) الرئيسية مع فكرة مكتوبة
  await run(() => { goTo('build'); const t = document.getElementById('adesc'); t.value = 'تطبيق لمطعم: قائمة الطعام بالصور والأسعار، والزبون يطلب ويتابع حالة طلبه حتى يصله'; t.dispatchEvent(new Event('input')); });
  await snap('1-home');
  // ٢) متابعة البناء
  await run(() => { const a = clinicApp('building'); a.name = 'مطعم الريحان'; a.now = 'كتابة الشاشة ٣ من ٥'; a.steps.forEach((s, i) => s.state = i < 3 ? 'done' : i === 3 ? 'cur' : 'todo'); S.apps = [a]; window.SB = a.id; openJobView(a.id); });
  await snap('2-build');
  await closeAll();
  // ٣) المعاينة الحية
  await run(() => { const a = clinicApp('ready'); a.chat = [
      { role: 'ai', text: 'نسختك الأولى من «عيادتي» جاهزة للمراجعة. جرّبها في المعاينة، ثم قل لي ما الذي تريد تغييره.' },
      { role: 'me', text: 'أضف زر اتصال سريع بالعيادة، وخلي الألوان أزرق وأبيض' },
      { role: 'ai', text: 'تم ✓ أضفت زر **اتصال سريع** في أعلى الرئيسية، وغيّرت هوية التطبيق إلى الأزرق والأبيض. جرّبها الآن في المعاينة.', files: [{ id: 'home', kind: 'edit' }, { id: 'doctor', kind: 'edit' }] } ];
    S.apps = [a].concat(S.apps); window.SR = a.id; openStudio(a.id); });
  await p.waitForTimeout(1500); await run(() => stTab('preview')); await snap('3-preview');
  // ٤) المحادثة
  await run(() => stTab('chat')); await snap('4-chat');
  // ٥) الملفات والكود
  await run(() => stTab('editor')); await snap('5-editor');
  // ٦) حزمة Google Play
  await run(() => { const app = stApp(); app.approved = true; stAndroid(); }); await p.waitForTimeout(700);
  await run(() => { const app = stApp(); const id = 'a'.repeat(20); S.playEmail = 'publisher@my-app.iam.gserviceaccount.com'; app.signing = { k: 'b'.repeat(64), vc: 1, backedUp: Date.now() }; app.apkBuild = { id, at: Date.now(), store: true, k: 'b'.repeat(64), vc: 1, pkg: 'com.mycompany.clinic' }; apkPoll(app, id, 1); });
  await p.waitForTimeout(16500);
  await run(() => { const app = stApp(); if (app.signing) app.signing.backedUp = Date.now(); const kw = document.getElementById('key-warn'); if (kw) kw.remove(); const e = document.getElementById('apk-st'); if (e) e.scrollIntoView({ block: 'center' }); });
  await snap('6-play');
  await closeAll(); await run(() => { document.getElementById('studio').hidden = true; document.body.classList.remove('in-studio'); goTo('prof'); });
  // ٧) محركات الذكاء
  await run(() => openEngine()); await p.waitForTimeout(1500); await snap('7-engines');
  await run(() => applyTheme('dark')); await p.waitForTimeout(500); await snap('x-engines-dark'); await run(() => applyTheme('light'));
  await closeAll();
  // ٨) الاشتراك
  await run(() => { SIM.credits = Object.assign({}, SIM.credits, { plan: 'free', cycle: '', allowance: 250, used: 40, remaining: 210, adsLeft: 10, refillAt: Date.now() + 2 * 3600e3 }); refreshCredits(true); });
  await p.waitForTimeout(600); await run(() => { openUpgrade(); }); await p.waitForTimeout(800);
  await run(() => { const m = document.querySelector('#upg-modal .modal-sheet'); const c = [...m.querySelectorAll('*')].find(x => /مفتاحك الخاص/.test(x.textContent) && x.querySelector && x.querySelector('.btn')); if (c) c.scrollIntoView({ block: 'start' }); });
  await snap('8-plans');
  await ctx.close();
}

const SLIDES = [
  ['1-home', 'صِف فكرتك بالعربي', 'ونبني لك تطبيق أندرويد كاملاً'],
  ['2-build', 'فريق ذكي يبني تطبيقك', 'تخطيط وتصميم وكتابة الشاشات خطوة بخطوة'],
  ['3-preview', 'جرّب تطبيقك فوراً', 'معاينة حية قبل أن تنشر'],
  ['4-chat', 'عدّل بالمحادثة', 'اطلب أي تغيير والمساعد ينفّذه'],
  ['5-editor', 'الكود كله ملكك', 'ملفات المشروع كاملة وتقدر تعدّلها'],
  ['6-play', 'انشر على Google Play', 'حزمة موقّعة ترفعها لحسابك بضغطة'],
  ['7-engines', 'اختر محرّك الذكاء', 'محركات مجانية متعددة، وقريباً <bdi>DeepSeek</bdi> و <bdi>Claude</bdi> للمشتركين'],
  ['8-plans', 'ابنِ بلا حدود', 'اشترك لرصيد أكبر وجودة تصميم أعلى'],
];
async function compose(b) {
  const ctx = await b.newContext({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  for (let i = 0; i < SLIDES.length; i++) {
    const [raw, title, sub] = SLIDES[i];
    const img = 'data:image/png;base64,' + fs.readFileSync(path.join(RAW, raw + '.png')).toString('base64');
    const hue = [222, 232, 244, 256, 226, 210, 268, 238][i];
    await p.setContent(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><style>
      *{margin:0;padding:0;box-sizing:border-box}
      body{width:1080px;height:1920px;overflow:hidden;font-family:'Noto Kufi Arabic','Noto Sans Arabic','Noto Naskh Arabic',sans-serif;
        background:radial-gradient(900px 700px at 85% 0%,hsl(${hue + 30} 85% 62% / .55),transparent 70%),radial-gradient(800px 900px at 0% 100%,hsl(${hue - 20} 90% 55% / .45),transparent 70%),linear-gradient(160deg,#071a4a 0%,hsl(${hue} 70% 22%) 55%,#0b1030 100%);color:#fff;position:relative}
      .dots{position:absolute;inset:0;background-image:radial-gradient(rgba(255,255,255,.07) 2px,transparent 2px);background-size:46px 46px}
      header{position:absolute;top:120px;left:80px;right:80px;text-align:center}
      .num{display:inline-block;font-size:30px;font-weight:700;letter-spacing:1px;padding:10px 26px;border-radius:99px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.22);margin-bottom:34px}
      h1{font-size:92px;font-weight:800;line-height:1.25;white-space:nowrap;text-shadow:0 6px 30px rgba(0,0,0,.35)}
      p{font-size:44px;font-weight:500;opacity:.85;margin-top:22px;line-height:1.5}
      .phone{position:absolute;left:50%;top:640px;width:760px;height:1645px;transform:translateX(-50%);border-radius:96px;padding:22px;background:linear-gradient(145deg,#2a3358,#0d1230);box-shadow:0 60px 120px rgba(0,0,0,.55),inset 0 0 0 3px rgba(255,255,255,.12)}
      .scr{width:100%;height:100%;border-radius:76px;overflow:hidden;background:#fff}
      .scr img{width:100%;display:block}
      .notch{position:absolute;top:44px;left:50%;transform:translateX(-50%);width:150px;height:40px;border-radius:20px;background:#0d1230;z-index:2}
    </style></head><body><div class="dots"></div>
      <header><div class="num">بانِي</div><h1>${title}</h1><p>${sub}</p></header>
      <div class="phone"><div class="notch"></div><div class="scr"><img src="${img}"></div></div>
    </body></html>`);
    await p.evaluate(() => document.fonts.ready);
    await p.evaluate(() => { const h = document.querySelector('h1'); let f = 92; while (h.scrollWidth > 920 && f > 56) { f -= 2; h.style.fontSize = f + 'px'; } });
    await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(OUT, (i + 1) + '.png') });
    console.log('slide', i + 1, title);
  }
  await ctx.close();
}

(async () => {
  const b = await chromium.launch();
  await rawShots(b); await compose(b);
  await b.close();
  console.log('page errors:', errors.length ? errors.join(' | ') : 'none');
})().catch(e => { console.error(e); process.exit(1); });
