// اختبار: المعاينة على الجوال تُظهر عنوان كل صفحة كاملاً، فحص الزر المنقسم ما يغلط في زر بارتفاع أدنى، أساس تطبيق الطقس، و«أصلح» ما يستسلم بصمت
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/weather-fix';
fs.mkdirSync(OUT, { recursive: true });
const R = [], ok = (n, c, x) => R.push((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + x : ''));
const HOME = `App.screen({ id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true, render() { return \`<div class="hero"><h2>أفق الأرصاد التجاري</h2><p>بيانات دقيقة وتنبيهات حية</p><button class="btn" id="one" style="width:auto;min-height:48px;padding:0 18px;display:inline-flex;align-items:center;gap:8px"><i data-lucide="plus"></i>إضافة موقع</button></div><div class="card"><button class="btn" id="two" style="width:96px;white-space:normal">إضافة موقع جديد الآن</button></div>\` + Array.from({length: 12}, (_, i) => \`<div class="card"><b>الخرطوم \${i + 1}</b><p>٣٢° مشمس</p></div>\`).join(''); } });`;
(async () => {
  const b = await chromium.launch(), errors = [];
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, locale: 'ar', isMobile: true, hasTouch: true });
  await ctx.route(/gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'سارة', email: 'sara@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);
  await p.evaluate((code) => {
    const app = { id: 'wx1', name: 'الطقس التجاري', color: 'orange', status: 'ready', approved: false, date: Date.now(), desc: 'تطبيق طقس شامل قوي للقطاع التجاري', chat: [],
      ck: { screens: { home: code }, plan: { name: 'الطقس التجاري', icon: 'cloud-sun', summary: '', collections: [], screens: [{ id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true }] } } };
    S.apps.unshift(app); saveApps(); openStudio('wx1'); stTab('preview');
  }, HOME);
  await p.waitForTimeout(2500);
  // المعاينة: الإطار يبدأ تحت شريط المعاينة ويملأ اللوحة، ورأس التطبيق ظاهر كاملاً
  const pv = await p.evaluate(() => {
    const pane = document.getElementById('st-preview'), ph = document.getElementById('pv-phone'), f = document.getElementById('st-frame');
    const pr = pane.getBoundingClientRect(), fr = ph.getBoundingClientRect(), d = f.contentDocument, hd = d && d.querySelector('.app-header');
    return { scroll: pane.scrollTop, gapBottom: Math.round(pr.bottom - fr.bottom), frameTop: Math.round(fr.top - pr.top), headTop: hd ? Math.round(hd.getBoundingClientRect().top) : -1, contain: !!(d && d.getElementById('pv-contain')) };
  });
  ok('preview pane starts at top', pv.scroll === 0, JSON.stringify(pv));
  ok('phone frame fits inside the pane (no outer scroll needed)', pv.gapBottom >= 0 && pv.gapBottom < 30, JSON.stringify(pv));
  ok('app header fully visible at frame top', pv.headTop === 0, JSON.stringify(pv));
  ok('scrolling the app does not drag the preview pane', pv.contain);
  // نسحب التطبيق لآخره: اللوحة الخارجية ما تتحرك
  const fb = await p.$('#pv-phone'); const bx = await fb.boundingBox();
  for (let i = 0; i < 6; i++) { await p.mouse.move(bx.x + bx.width / 2, bx.y + bx.height * .7); await p.mouse.wheel(0, 900); await p.waitForTimeout(150); }
  const after = await p.evaluate(() => document.getElementById('st-preview').scrollTop);
  ok('pane stays put after scrolling inside the app', after === 0, String(after));
  await p.evaluate(() => { const f = document.getElementById('st-frame'); f.contentWindow.scrollTo(0, 0); }); await p.waitForTimeout(300);
  await p.screenshot({ path: path.join(OUT, 'preview.png') });
  // فحص الزر المنقسم: سطر واحد بارتفاع ٤٨ ما يتحسب، والزر الضيق المنقسم فعلاً يتحسب
  const notes = await p.evaluate(() => { const f = document.getElementById('st-frame'), d = f.contentDocument, el = d.querySelector('.screen') || d.body; return designAudit(f.contentWindow, d, el); });
  console.log('notes:', notes.join(' | '));
  ok('one-line button with min-height not flagged as wrapped', !notes.some(n => /انقسم/.test(n) && /"إضافة موقع"/.test(n)));
  ok('really wrapped narrow button is flagged', notes.some(n => /انقسم/.test(n) && /جديد الآن/.test(n)));
  // أساس تطبيق الطقس للمخطِّط
  const g = await p.evaluate(() => ({ w: genreHint({ desc: 'تطبيق طقس شامل قوي للقطاع التجاري' }), n: genreHint({ desc: 'تطبيق ملاحظات بسيط' }), m: (genreOf('تطبيق لإدارة المصروف الشخصي') || {}).name, x: genreOf('تطبيق يحل مشاكل الطبيعة') }));
  ok('weather app gets a rich baseline (hourly, 7 days, charts)', /ساعات اليوم/.test(g.w) && /٧ أيام/.test(g.w) && /رسوم بيانية/.test(g.w) && /٦/.test(g.w), g.w.slice(0, 120));
  ok('unknown kind still asks for a full first version', /لا تكتفِ/.test(g.n));
  ok('genre detection: budget → مالية, no false match', g.m === 'مالية' && !g.x);
  // «أصلح»: المحاولة الأولى ما حسّنت → محاولة ثانية أعمق، ولو فشلت يقول الملاحظة بالضبط ويوجّه لتحديد العنصر
  const fx = await p.evaluate(async () => {
    const app = stApp(), calls = []; stTab('chat');
    window.getKey = () => 'k';
    const issue = 'تصميم: نص الزر "إضافة موقع جديد الآن" انقسم لسطرين. قصّر النص أو اجعل الزر بعرض كامل.';
    app.ck.runtime = { home: [issue] }; app.ck.rtHash = codeHash(app);
    app.chat.push({ role: 'ai', text: 'نتيجة الفحص', fixable: true });
    window.fixRuntime = (a, k, res, st, rv, att) => { calls.push(att || 1); return Promise.resolve(0); };
    window.baseline = () => Promise.resolve({ home: [issue] });
    document.getElementById('chat-in').value = 'أصلح'; stSend();
    await new Promise(r => setTimeout(r, 1200));
    const last = app.chat[app.chat.length - 1];
    return { calls, text: last.text, busy: ST.busy, vers: (app.versions || []).length };
  });
  ok('second, deeper attempt when the first did not help', fx.calls.join(',') === '1,2', fx.calls.join(','));
  ok('says exactly which note is left and how to fix it precisely', /إضافة موقع جديد الآن/.test(fx.text) && /حدّد عنصراً/.test(fx.text), fx.text.slice(0, 160));
  ok('agent not stuck busy', fx.busy === false);
  await p.waitForTimeout(400);
  await p.screenshot({ path: path.join(OUT, 'fix-msg.png') });
  // رسالة أثناء شغل الوكيل: ما تضيع، تتحفظ وتتنفذ بعده، وزر الإرسال ما يبقى ميت
  const q = await p.evaluate(async () => {
    const app = stApp(); ST.busy = true; stChat();
    const sendDisabled = document.getElementById('chat-send').disabled;
    document.getElementById('chat-in').value = 'كبّر خط الحرارة'; stSend();
    const queued = (stQueue()[0] || {}).msg, chip = !!document.getElementById('chat-queued');
    const t = (document.querySelector('.toast, #toast') || {}).textContent || '';
    let sent = null; const real = window.stSend; window.stSend = function(t){ sent = typeof t === 'string' ? t : document.getElementById('chat-in').value; };
    ST.busy = false; stChat(); await new Promise(r => setTimeout(r, 1700));
    window.stSend = real;
    return { sendDisabled, queued, chip, t, sent, left: stQueue().length > 0 };
  });
  ok('send button stays usable while the agent works', q.sendDisabled === false);
  ok('message sent while busy is kept and shown as waiting', q.queued === 'كبّر خط الحرارة' && q.chip && /حفظت رسالتك/.test(q.t), JSON.stringify(q));
  ok('waiting message runs by itself when the agent finishes', q.sent === 'كبّر خط الحرارة' && !q.left, JSON.stringify(q));
  // الفحص لو رمى خطأ: الوكيل ما يعلق «شغال» للأبد
  const tf = await p.evaluate(async () => { window.runtimeTest = () => Promise.reject(new Error('انقطع')); stTest(); await new Promise(r => setTimeout(r, 400)); const a = stApp(); return { busy: ST.busy, last: a.chat[a.chat.length - 1].text }; });
  ok('a failed check does not leave the agent stuck busy', tf.busy === false && /تعذّر إكمال الفحص/.test(tf.last), JSON.stringify(tf));
  // «معدات الوقاية:» وبعدها قائمة في الفقرة التالية = ما ناقصة؛ «الميزانية:» لوحدها = ناقصة
  const dg = await p.evaluate(() => { const box = document.createElement('div'); box.innerHTML = '<div class="card"><p><b>معدات الوقاية الشخصية الملائمة للعمل:</b></p><ul><li>خوذة</li><li>نظارات</li></ul></div><div class="card"><div><span>الميزانية:</span></div></div>'; document.body.appendChild(box); const out = dataGaps(window, box); box.remove(); return out; });
  ok('label followed by a list in the next block is not «missing»', !dg.some(n => /معدات الوقاية/.test(n)), dg.join(' | '));
  ok('label with nothing after it is still caught', dg.some(n => /الميزانية/.test(n)), dg.join(' | '));
  // طلب عن شي مش موجود: يسأل قبل أي تعديل
  const ak = await p.evaluate(async () => {
    const app = stApp(); stTab('chat'); window.getKey = () => 'k'; let ran = false;
    window.interpretMsg = () => Promise.resolve({ problem: '', expected: '', screens: [], evidence: [], confidence: .3, ask: 'ما في شاشة مفضلة في تطبيقك. تقصد المدن المحفوظة، ولا أضيف شاشة مفضلة جديدة؟' });
    const realCA = window.chatAgent; window.chatAgent = () => { ran = true; return Promise.resolve({ touched: {}, reply: 'x' }); };
    window.baseline = () => Promise.resolve({});
    const v0 = verNo(app);
    document.getElementById('chat-in').value = 'المفضلة فيها مشكلة صلحها'; stSend();
    await new Promise(r => setTimeout(r, 1500));
    window.chatAgent = realCA;
    return { ran, last: app.chat[app.chat.length - 1].text, same: verNo(app) === v0, busy: ST.busy };
  });
  ok('unclear target: asks first, changes nothing', !ak.ran && /تقصد/.test(ak.last) && ak.same && !ak.busy, JSON.stringify(ak));
  // شريط علوي فاتح ونص أبيض كتبه النموذج: لازم يقلب داكن ويتقري
  const hf = await p.evaluate(async () => {
    const app = JSON.parse(JSON.stringify(stApp())); app.id = 'wx2'; app.ck.design = Object.assign({}, app.ck.design || normalizeDesign({}, 'orange'), { heroStyle: 'soft' });
    app.ck.screens.home = "App.screen({ id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true, render() { return `<div class=\"hero\"><h2 style=\"color:#fff\">تابع حالة الطقس في مدنك</h2><p style=\"color:white\">وصف</p></div>`; } });";
    const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;left:-10000px;top:0;width:360px;height:780px;border:0'; document.body.appendChild(f);
    f.srcdoc = assemble(app, {}); await new Promise(r => f.onload = r); await new Promise(r => setTimeout(r, 1500));
    const d = f.contentDocument, h = d.querySelector('.hero h2'), pp = d.querySelector('.hero p'); const out = { h: h && getComputedStyle(h).color, p: pp && getComputedStyle(pp).color, notes: designAudit(f.contentWindow, d, d.querySelector('.screen') || d.body).filter(n => /تباين/.test(n)) }; f.remove(); return out;
  });
  ok('light hero turns white text dark (readable)', hf.h && !/255, 255, 255/.test(hf.h) && !/255, 255, 255/.test(hf.p) && !hf.notes.length, JSON.stringify(hf));
  // وعد بلا تنفيذ: «سأقوم بإعادة تصميم…» وما غيّر شي → يرجع ينفّذ
  const pr = await p.evaluate(async () => {
    const app = stApp(), seq = ['{"tool":"done","reply":"سأقوم بإعادة تصميم شاشة الرئيسية بالكامل لتصبح لوحة تحكم"}', '{"tool":"done","reply":"الشاشة فيها ملخص بالفعل"}'], calls = [];
    const realAsk = window.ask; window.ask = (k, role, input) => { calls.push(role); return Promise.resolve(seq[Math.min(calls.length - 1, seq.length - 1)]); };
    let r; try { r = await chatAgent(app, 'k', 'الرئيسية شكلها عادي خليها أحسن', null, {}); } finally { window.ask = realAsk; }
    return { calls: calls.length, rejected: r.log.some(h => /مرفوض/.test(h.call)), reply: r.reply };
  });
  ok('«I will…» with no change is sent back to actually do it', pr.rejected && pr.calls >= 2 && !/سأقوم/.test(pr.reply), JSON.stringify(pr));
  // ملخص بالأرقام يقرأ مجموعة (عدد المدن) ما يتحسب «بيانات ناقصة»، وقائمة فعلية ما فيها ولا اسم تتحسب
  const ss = await p.evaluate(() => {
    const app = { ck: { plan: { screens: [{ id: 'home', route: '/' }], seed: { favoriteCities: [{ name: 'الرياض' }, { name: 'جدة' }, { name: 'الخرطوم' }] } }, screens: { home: "const c = await Data.favoriteCities.list();" } } };
    const sum = document.createElement('div'); sum.innerHTML = '<div class="stat"><b>3</b><span>مدن محفوظة</span></div>';
    const lst = document.createElement('div'); lst.innerHTML = '<div class="item">—</div><div class="item">—</div><div class="item">—</div>';
    return { sum: seedShown(app, app.ck.plan.screens[0], sum), lst: seedShown(app, app.ck.plan.screens[0], lst), w: rtScore(['بيانات ناقصة: x']) };
  });
  ok('summary counts are not «missing data»; empty list still is; advisory weight', !ss.sum.length && ss.lst.length === 1 && ss.w === 1, JSON.stringify(ss));
  ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
  fs.writeFileSync(path.join(OUT, 'result.txt'), R.join('\n') + '\n');
  console.log(R.join('\n'));
  await b.close();
})();
