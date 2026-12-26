// سيناريوهات حقيقية بمفتاح Gemini: يبني تطبيق طقس معقد، ثم يجرّب الوكيل كمستخدم حقيقي:
// تشغيل ٤: بعد بوابة الوعد بلا تنفيذ وفحص اكتمال الطلب
// رسالة مبهمة، مهمة صعبة، إصلاح مبهم، شبكة مقطوعة، شبكة بطيئة، فحص ثم «أصلح»، والاعتماد. ويكتب تقريراً لكل سيناريو.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const KEYS = [process.env.GEMINI_KEY, process.env.GEMINI_KEY2, process.env.GEMINI_KEY3, process.env.GEMINI_KEY4].filter(Boolean), KEY = KEYS[0];
const SRC = 'www/sim.html', OUT = 'preview/scenarios', IDEA = process.env.IDEA || 'تطبيق طقس شامل قوي للقطاع التجاري: متابعة الطقس لمواقع الشركة وفروعها، تنبيهات للأجواء الخطرة على العمل، ومدن مفضلة';
fs.mkdirSync(OUT, { recursive: true });
const t00 = Date.now(), log = (...a) => { const s = '[' + ((Date.now() - t00) / 60000).toFixed(1) + 'm] ' + a.join(' '); console.log(s); fs.appendFileSync(path.join(OUT, 'log.txt'), s + '\n'); };
fs.writeFileSync(path.join(OUT, 'log.txt'), '');
const R = [];
(async () => {
  if (!KEY) { log('لا يوجد مفتاح'); process.exit(0); }
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, locale: 'ar', isMobile: true, hasTouch: true });
  await ctx.route(/gstatic\.com\/firebasejs|\/vendor\/firebase\/|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/, r => r.abort());
  await ctx.addInitScript((k) => {
    if (sessionStorage.getItem('sc')) return; sessionStorage.setItem('sc', '1');
    localStorage.setItem('buser', JSON.stringify({ uid: 'sc', name: 'علوش', email: 'sc@banee.app' }));
    localStorage.setItem('bprofile', JSON.stringify({ plan: 'business', name: 'علوش' }));
    localStorage.setItem('bgkey', k); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light');
  }, KEY);
  const p = await ctx.newPage(), perr = [];
  p.on('pageerror', e => { perr.push(e.message); log('خطأ صفحة:', e.message.slice(0, 200)); });
  p.on('requestfailed', r => { if (/generativelanguage/.test(r.url())) log('طلب Gemini فشل:', r.failure() && r.failure().errorText); });
  p.on('response', async r => { if (/generativelanguage/.test(r.url()) && r.status() !== 200) log('Gemini', r.status()); });
  const cdp = await ctx.newCDPSession(p);
  const net = (o) => cdp.send('Network.emulateNetworkConditions', Object.assign({ offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }, o || {}));
  await cdp.send('Network.enable');
  await p.goto('file://' + path.resolve(SRC)); await p.waitForTimeout(2500);
  await p.evaluate((idea) => { goTo('build'); const t = document.getElementById('adesc'); t.value = idea; t.dispatchEvent(new Event('input')); buildApp(); }, IDEA);
  // ── البناء ──
  let last = '', approved = false, resumes = 0;
  while (Date.now() - t00 < 70 * 60000) {
    await p.waitForTimeout(4000);
    const st = await p.evaluate(() => {
      if (typeof RQ !== 'undefined' && RQ && RQ.data && document.getElementById('req-modal').classList.contains('on')) { rqStart(); return { rq: 1 }; }
      const a = S.apps[0]; if (!a) return { none: 1 };
      return { status: a.status, err: a.error || '', steps: (a.steps || []).map(s => (s.state || '-') + ':' + s.label).join(' | '), id: a.id };
    });
    if (st.rq) { log('أُجيب على أسئلة التحليل بالخيارات المقترحة'); continue; }
    if (st.none) continue;
    const line = st.status + ' ' + st.steps; if (line !== last) { log(line); last = line; }
    if (st.status === 'review' && !approved) { approved = true; const bp = await p.evaluate(() => S.apps[0].ck.plan.screens.map(s => s.title)); log('المخطط:', bp.length, 'شاشات:', bp.join('، ')); R.push({ name: 'أساس تطبيق الطقس في المخطط', ok: bp.length >= 6, detail: bp.length + ' شاشات: ' + bp.join('، ') }); await p.evaluate(id => approvePlan(id), st.id); }
    if (st.status === 'failed' && resumes < 3) { resumes++; log('توقف البناء:', st.err, '← متابعة'); await p.waitForTimeout(45000); await p.evaluate(id => retryApp(id), st.id); continue; }
    if (st.status === 'ready' || st.status === 'failed') break;
  }
  const built = await p.evaluate(() => S.apps[0] && S.apps[0].status);
  R.push({ name: 'البناء اكتمل', ok: built === 'ready', detail: built + ' بعد ' + resumes + ' متابعة' });
  if (built !== 'ready') return finish();
  await p.evaluate(() => { openStudio(S.apps[0].id); stTab('chat'); }); await p.waitForTimeout(1500);
  async function shot(n){ await p.evaluate(() => stTab('preview')); await p.waitForTimeout(2500); await p.screenshot({ path: path.join(OUT, n + '.png') }); await p.evaluate(() => stTab('chat')); }
  await shot('00-built');
  // سيناريو: رسالة للوكيل وانتظاره حتى يخلص
  async function say(name, msg, opt){
    opt = opt || {};
    const v0 = await p.evaluate(() => ({ ver: verNo(stApp()), n: stApp().chat.length }));
    const t0 = Date.now();
    await p.evaluate((m) => { document.getElementById('chat-in').value = m; stSend(); }, msg);
    if (opt.during) await opt.during();
    let busy = true;
    while (Date.now() - t0 < (opt.maxMin || 14) * 60000) { await p.waitForTimeout(3000); busy = await p.evaluate(() => !!ST.busy); if (!busy) break; }
    const r = await p.evaluate((n0) => { const a = stApp(); return { ver: verNo(a), msgs: a.chat.slice(n0).filter(m => m.role !== 'me').map(m => m.text) }; }, v0.n);
    const secs = Math.round((Date.now() - t0) / 1000);
    const text = r.msgs.join('\n---\n');
    const rec = { name, msg, secs, stuck: busy, changed: r.ver !== v0.ver, reply: text.slice(0, 1200) };
    log('«' + name + '»', secs + 'ث', busy ? 'ما زال شغالاً!' : '', r.ver !== v0.ver ? 'تعدّل' : 'بلا تعديل', '\n' + text.slice(0, 600));
    return rec;
  }
  // ١) رسالة مبهمة عن الشكل
  let r = await say('رسالة مبهمة عن الشكل', 'الرئيسية شكلها عادي وما فيها حاجة كتيرة، خليها أحسن');
  R.push(Object.assign(r, { ok: !r.stuck && r.changed })); await shot('01-vague-look');
  // ٢) مهمة صعبة
  r = await say('مهمة صعبة', 'عايز شاشة إحصائيات فيها رسم بياني لدرجات الحرارة والأمطار خلال الأسبوع، ومقارنة بين المدن المحفوظة');
  const hasStats = await p.evaluate(() => { const a = stApp(); return a.ck.plan.screens.some(s => /إحصا|stat|تحليل|analytic/i.test(s.title + s.id) && /chart/i.test(a.ck.screens[s.id] || '') && /مطر|أمطار|rain/i.test(a.ck.screens[s.id] || '')); });
  R.push(Object.assign(r, { ok: !r.stuck && r.changed && hasStats, detail: 'شاشة إحصائيات فيها رسم وأمطار: ' + hasStats })); await shot('02-hard-task');
  // ٣) إصلاح مبهم
  r = await say('إصلاح مبهم', 'المفضلة فيها مشكلة صلحها');
  R.push(Object.assign(r, { ok: !r.stuck && (r.changed || /تقصد|فهمت|لم أجد|سليم/.test(r.reply)) })); await shot('03-vague-fix');
  // لو سأل عن المقصود: نوضّح زي ما المستخدم بيوضّح، ونشوف هل ينفّذ صاح
  if (/تقصد|\?|؟/.test(r.reply) && !r.changed) {
    r = await say('توضيح بعد السؤال', 'أضف شاشة مفضلة جديدة للمدن اللي بحفظها');
    const fav = await p.evaluate(() => stApp().ck.plan.screens.some(s => /مفضل|fav/i.test(s.title + s.id)));
    R.push(Object.assign(r, { ok: !r.stuck && r.changed && fav, detail: 'شاشة مفضلة: ' + fav }));
  }
  // ٤) الشبكة تنقطع ٢٥ ثانية في منتصف الطلب
  r = await say('شبكة مقطوعة في النص', 'كبّر رقم درجة الحرارة في الرئيسية وخليه أوضح', { during: async () => { await p.waitForTimeout(4000); await net({ offline: true }); log('قطعت الشبكة'); await p.waitForTimeout(25000); await net(); log('رجعت الشبكة'); } });
  R.push(Object.assign(r, { ok: !r.stuck && (r.changed || /الشبكة/.test(r.reply)) }));
  // ٥) شبكة بطيئة جداً
  await net({ latency: 1500, downloadThroughput: 40 * 1024, uploadThroughput: 20 * 1024 });
  r = await say('شبكة بطيئة', 'غيّر لون بطاقات التنبيهات للأحمر للتنبيهات الخطرة');
  await net();
  R.push(Object.assign(r, { ok: !r.stuck }));
  // ٦) فحص ثم «أصلح»
  await p.evaluate(() => { stTest(); }); let tt = Date.now();
  while (Date.now() - tt < 8 * 60000) { await p.waitForTimeout(3000); if (!(await p.evaluate(() => !!ST.busy))) break; }
  const testMsg = await p.evaluate(() => { const a = stApp(); return (a.chat.filter(m => m.role === 'ai').slice(-1)[0] || {}).text || ''; });
  log('نتيجة الفحص:\n' + testMsg.slice(0, 800));
  const fixable = await p.evaluate(() => { const a = stApp(); const m = a.chat.filter(m => m.role === 'ai').slice(-1)[0]; return !!(m && m.fixable); });
  if (fixable) { r = await say('فحص ثم أصلح', 'أصلح'); R.push(Object.assign(r, { ok: !r.stuck && (r.changed || /حدّد عنصراً|سليمة/.test(r.reply)) })); }
  else R.push({ name: 'فحص ثم أصلح', ok: true, detail: 'الفحص ما لقى شيء يحتاج إصلاح', reply: testMsg.slice(0, 600) });
  await shot('06-after-fix');
  // ٧) الاعتماد: ضغطتين متتاليتين
  const ap = await p.evaluate(() => { stApproveOpen(); const btn = [...document.querySelectorAll('#ap-content button')].find(x => /أعتمد هذه النسخة/.test(x.textContent)); if (btn) btn.click(); const a1 = stApp().approved; stApprove(); return { had: !!btn, a1, a2: stApp().approved, msgs: stApp().chat.filter(m => /تم اعتماد/.test(m.text)).length }; });
  R.push({ name: 'الاعتماد', ok: ap.had && ap.a1 && ap.a2 && ap.msgs === 1, detail: JSON.stringify(ap) });
  // ٨) حالة التطبيق النهائية: أخطاء فعلية في الشاشات
  const fin = await p.evaluate(() => runtimeTest(stApp()).then(res => { const out = {}; for (const k in res) if (res[k].length) out[k] = res[k]; return out; }));
  R.push({ name: 'الشاشات في النهاية', ok: !Object.keys(fin).some(k => fin[k].some(m => !/^تصميم:/.test(m))), detail: JSON.stringify(fin).slice(0, 1500) });
  finish();
  async function finish(){
    R.push({ name: 'أخطاء صفحة بانِي', ok: !perr.length, detail: perr.slice(0, 5).join(' | ') });
    const md = ['# سيناريوهات الوكيل', '', 'الفكرة: ' + IDEA, '', ...R.map(x => '## ' + (x.ok ? '✅' : '❌') + ' ' + x.name + (x.secs ? ' (' + x.secs + 'ث)' : '') + '\n' + (x.msg ? '- الرسالة: ' + x.msg + '\n' : '') + (x.stuck ? '- **ما زال شغالاً بعد المهلة**\n' : '') + (x.changed != null ? '- عدّل التطبيق: ' + x.changed + '\n' : '') + (x.detail ? '- ' + x.detail + '\n' : '') + (x.reply ? '\n```\n' + x.reply + '\n```' : ''))].join('\n');
    fs.writeFileSync(path.join(OUT, 'report.md'), md);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
    try { const a = await p.evaluate(() => JSON.stringify(S.apps[0])); fs.writeFileSync(path.join(OUT, 'app.json'), a); } catch (e) {}
    await b.close(); process.exit(0);
  }
})().catch(e => { console.error(e); try { fs.appendFileSync(path.join(OUT, 'log.txt'), 'CRASH ' + e.message + '\n'); } catch (x) {} process.exit(0); });
