// اختبار دفعة جودة المولّد (من تطبيق «محيط الكرة» الحقيقي وتقرير المراجع الخارجي):
// تواريخ البيانات الأولية تتزحزح لأيام قريبة، التاريخ الخام ما يظهر، التبويبات العلوية ما تكرر العنوان ولا تتقص،
// زر من <a> ما يتسطّر، أيقونة غير موجودة تاخد بديل حسب معناها، فحص التصميم يمسك (صندوق داخل صندوق، زر أصفر حاد، نص مسطّر، عنوان مكرر)،
// والوكيل ما يقول «تم» لو ما عدّل كل عنصر حدده المستخدم، أو أضاف عيب تصميم، أو كتب «ممتاز» بدل وصف التغيير
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/r2c-genq';
fs.mkdirSync(OUT, { recursive: true });
const R = [], ok = (n, c, x) => R.push((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + x : ''));
const BLOCK = /gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/;
const NEWS = "window.T = { UI, Pay, DB, Store, App };\nApp.screen({ id: 'news', route: '/', title: 'الأخبار', icon: 'newspaper', nav: true, async mount(el) { const xs = await DB.list('news'); el.querySelector('#nl').innerHTML = xs.map(x => `<div class=\"card\"><b>${UI.esc(x.title)}</b><p class=\"muted\" id=\"d-${x.id}\">${x.publishedAt}</p></div>`).join(''); }, render() { return `<div id=\"nl\"></div><a class=\"btn btn-primary\" id=\"abtn\" href=\"#/\">تصفح المباريات</a><button class=\"btn btn-ghost\" data-act=\"delete\" id=\"ibtn\"><i data-lucide=\"no-such-icon-xyz\"></i> حذف</button>`; } });";
const OTHER = (id, t) => "App.screen({ id: '" + id + "', route: '/" + id + "', title: '" + t + "', icon: 'circle', nav: true, render() { return `<div class=\"card\">" + t + "</div>`; } });";
const BAD = "App.screen({ id: 'bad', route: '/bad', title: 'سيئة', icon: 'circle', nav: true, render() { return `<h1 class=\"title\" style=\"font-size:26px\">سيئة</h1><div class=\"card\" id=\"outer\"><div style=\"background:#fdeee6;border:1px solid #f3c9b5;padding:14px;border-radius:8px\">خبر مهم جداً بالتفاصيل الكاملة هنا</div></div><button style=\"background:#ffeb3b;color:#111;border:0;border-radius:0;height:48px;width:260px\">تصفح المباريات</button><a href=\"#/\" style=\"display:inline-block;width:200px;height:44px;text-decoration:underline\" role=\"button\">تصفح جميع المباريات</a>`; } });";
(async () => {
  const b = await chromium.launch(), errors = [];
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, locale: 'ar', timezoneId: 'Africa/Khartoum', isMobile: true, hasTouch: true });
  await ctx.route(BLOCK, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'علوش', email: 'a@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);

  // ١) تطبيق أخبار بتبويبات علوية وبيانات أولية من ٢٠٢٣
  const html = await p.evaluate((src) => {
    const plan = { name: 'محيط الكرة', icon: 'trophy', summary: 'أخبار', auth: false,
      collections: [{ name: 'news', fields: { title: 'string', publishedAt: 'string' } }, { name: 'players', fields: { name: 'string', birthDate: 'string' } }],
      seed: { news: [{ id: 'n1', title: 'الهلال يستعد', publishedAt: '2023-10-25T14:30:00Z' }, { id: 'n2', title: 'المريخ في القاهرة', publishedAt: '2023-10-24T10:15:00Z' }],
        players: [{ id: 'p1', name: 'لاعب', birthDate: '1999-05-01' }] },
      screens: [{ id: 'news', route: '/', title: 'الأخبار', icon: 'newspaper', nav: true }, { id: 'matches', route: '/matches', title: 'المباريات', icon: 'calendar', nav: true }, { id: 'fav', route: '/fav', title: 'المفضلة', icon: 'heart', nav: true }, { id: 'bad', route: '/bad', title: 'سيئة', icon: 'circle', nav: true }] };
    const app = { id: 'r2c', name: 'محيط الكرة', color: 'red', status: 'ready', ver: 1, date: Date.now(), chat: [], adminPin: '4321', ck: { design: Object.assign(normalizeDesign({}, 'red'), { nav: 'top', head: 'large' }), screens: { news: src[0], matches: src[1], fav: src[2], bad: src[3] }, plan } };
    return assemble(app, {});
  }, [NEWS, OTHER('matches', 'المباريات'), OTHER('fav', 'المفضلة'), BAD]);
  const ap = await ctx.newPage(); ap.on('pageerror', e => errors.push('app: ' + e.message));
  const AF = path.resolve(OUT, 'app.html'); fs.writeFileSync(AF, html);
  await ap.goto('file://' + AF, { waitUntil: 'domcontentloaded' }); await ap.waitForTimeout(3000);
  await ap.screenshot({ path: path.join(OUT, 'news.png') });

  const sd = await ap.evaluate(async () => { const n = await T.DB.list('news'), pl = await T.DB.list('players'); return { n: n.map(x => x.publishedAt), age: n.map(x => (Date.now() - Date.parse(x.publishedAt)) / 3600000), gap: (Date.parse(n.find(x => x.id === 'n1').publishedAt) - Date.parse(n.find(x => x.id === 'n2').publishedAt)) / 3600000, birth: pl[0].birthDate }; });
  ok('old seed dates move to the last few days, keeping their order and gap', sd.age.every(h => h >= 0 && h < 72) && Math.abs(sd.gap - 28.25) < 0.01, JSON.stringify(sd));
  ok('birth dates in seed data are left alone', sd.birth === '1999-05-01', sd.birth);
  const raw = await ap.evaluate(() => { const t = document.getElementById('app').innerText; return { raw: /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(t), d: (document.getElementById('d-n1') || {}).textContent || '' }; });
  ok('a raw ISO date in a screen shows as readable Arabic text', !raw.raw && /منذ|الآن|\d/.test(raw.d) && !/T\d{2}:/.test(raw.d), JSON.stringify(raw));
  const nav = await ap.evaluate(() => { const nv = document.querySelector('.bottom-nav'), r = nv.getBoundingClientRect(); const items = [...nv.querySelectorAll('.nav-item')].map(i => { const q = i.getBoundingClientRect(), s = i.querySelector('span'); return { l: Math.round(q.left), r: Math.round(q.right), cut: s.scrollWidth > s.clientWidth + 1 }; }); return { title: document.getElementById('h-title').textContent, fit: nv.classList.contains('fit'), navL: Math.round(r.left), navR: Math.round(r.right), items }; });
  ok('top tabs: the big title is the app name, not the active tab again', nav.title === 'محيط الكرة', nav.title);
  ok('top tabs: all 4 tabs show fully inside the screen', nav.fit && nav.items.every(i => i.l >= nav.navL - 1 && i.r <= nav.navR + 1 && !i.cut), JSON.stringify(nav));
  const ul = await ap.evaluate(() => getComputedStyle(document.getElementById('abtn')).textDecorationLine);
  ok('a button made from <a> is not underlined', ul === 'none', ul);
  const ic = await ap.evaluate(() => { const L = window.lucide && window.lucide.icons; const i = document.querySelector('#ibtn [data-lucide], #ibtn svg'); return { loaded: !!(L && Object.keys(L).length), v: i ? (i.getAttribute('data-lucide') || [...i.classList].join(' ')) : '' }; });
  ok('an unknown icon on a delete button falls back to a trash icon, not sparkles', !ic.loaded || /trash/.test(ic.v), JSON.stringify(ic));

  // ٢) فحص التصميم يمسك عيوب «محيط الكرة»
  const notes = await p.evaluate(async (h) => { const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;left:-10000px;top:0;width:360px;height:780px;border:0'; document.body.appendChild(f);
    f.srcdoc = h; await new Promise(r => f.onload = r); await new Promise(r => setTimeout(r, 1500)); f.contentWindow.location.hash = '/bad'; await new Promise(r => setTimeout(r, 1500));
    const d = f.contentDocument; const out = designAudit(f.contentWindow, d, d.querySelector('#app') || d.body); f.remove(); return out; }, html);
  console.log('audit:', notes.join(' | '));
  ok('audit flags a box inside a box', notes.some(n => /صندوق داخل صندوق/.test(n)), notes.length + '');
  ok('audit flags a sharp-cornered button', notes.some(n => /زوايا حادة/.test(n)));
  ok('audit flags a button colour outside the app identity', notes.some(n => /غريب عن هوية/.test(n)));
  ok('audit flags underlined button text', notes.some(n => /مسطّر/.test(n)));
  ok('audit flags a big title that repeats the active tab', notes.some(n => /يكرر اسم التبويب/.test(n)));
  const clean = await p.evaluate(async (h) => { const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;left:-10000px;top:0;width:360px;height:780px;border:0'; document.body.appendChild(f);
    f.srcdoc = h; await new Promise(r => f.onload = r); await new Promise(r => setTimeout(r, 1500)); f.contentWindow.location.hash = '/matches'; await new Promise(r => setTimeout(r, 1200));
    const d = f.contentDocument; const out = designAudit(f.contentWindow, d, d.querySelector('#app') || d.body); f.remove(); return out; }, html);
  ok('a clean screen gets none of the new notes', !clean.some(n => /صندوق داخل صندوق|زوايا حادة|غريب عن هوية|مسطّر|يكرر اسم التبويب|مقصوص عند حافة/.test(n)), clean.join(' | '));

  // ٣) أمانة الوكيل قبل «تم»
  const ag = await p.evaluate(async () => {
    const plan = { name: 'ك', screens: [{ id: 'home', route: '/', title: 'الرئيسية', nav: true }, { id: 'fav', route: '/fav', title: 'المفضلة', nav: true }], collections: [] };
    const scr = id => "App.screen({ id: '" + id + "', route: '/', title: 'x', render() { return `<div class=\"card\">زر " + id + "</div>`; } });";
    const app = { id: 'agq', name: 'ك', color: 'blue', chat: [], ck: { plan, screens: { home: scr('home'), fav: scr('fav') } } };
    const oa = window.ask, ort = window.runtimeTest; let i = 0, design = [];
    window.runtimeTest = () => Promise.resolve({ home: design.slice() });
    const run = async (replies, opts, d) => { i = 0; design = d || []; window.ask = (k, role) => Promise.resolve(role === 'editor' ? replies[Math.min(i++, replies.length - 1)] : '{}'); try { return await chatAgent(app, 'k', 'حسّن زر التصفح في الشاشتين وخلّي المسافات أريح', null, opts); } catch (e) { return { err: e.message, log: [] }; } };
    const E = '{"tool":"edit","screen":"home","find":"زر home","replace":"زر الرئيسية"}', R1 = '{"tool":"run"}';
    // حدد عنصرين في home وfav والوكيل عدّل home بس
    const a = await run([E, R1, '{"tool":"done","reply":"غيرت نص زر الرئيسية"}', '{"tool":"done","reply":"غيرت نص زر الرئيسية، وزر المفضلة لم أغيّره لأنه سليم"}'], { picks: [{ screen: 'home الرئيسية' }, { screen: 'fav المفضلة' }] });
    // تعديل أضاف عيب تصميم
    app.ck.screens.home = scr('home');
    const b2 = await run([E, R1, '{"tool":"done","reply":"غيرت النص"}', '{"tool":"done","reply":"غيرت النص"}'], {}, ['تصميم: صندوق داخل صندوق في "زر"']);
    // رد فيه «ممتاز»
    app.ck.screens.home = scr('home');
    const c = await run([E, R1, '{"tool":"done","reply":"تم تحسين التصميم بشكل ممتاز"}', '{"tool":"done","reply":"زر الرئيسية: تغيّر نصه من «زر home» إلى «زر الرئيسية»"}'], {});
    window.ask = oa; window.runtimeTest = ort;
    const has = (r, re) => (r.log || []).some(h => re.test(h.call));
    return { a: { bounced: has(a, /عناصر محددة/), reply: a.reply, err: a.err }, b: { bounced: has(b2, /فحص التصميم/), reply: b2.reply, err: b2.err }, c: { bounced: has(c, /رد مبالغ/), reply: c.reply, err: c.err } };
  });
  ok('the agent is sent back when it did not touch a screen the user selected an element in', ag.a.bounced && /المفضلة/.test(ag.a.reply || ''), JSON.stringify(ag.a));
  ok('the agent is sent back once when its edit adds a design problem', ag.b.bounced && !!ag.b.reply, JSON.stringify(ag.b));
  ok('a reply that says «ممتاز» is sent back for a factual one', ag.c.bounced && !/ممتاز/.test(ag.c.reply || '') && /قبل|من|إلى/.test(ag.c.reply || ''), JSON.stringify(ag.c));

  // ٤) بلا إنترنت: التطبيق يفتح ويعرض الشاشة حتى لو الأيقونات والخطوط ما وصلت
  const off = await b.newContext({ viewport: { width: 360, height: 780 }, offline: true });
  const op = await off.newPage(); const oerr = []; op.on('pageerror', e => oerr.push(e.message));
  await op.goto('file://' + AF, { waitUntil: 'domcontentloaded' }).catch(() => {}); await op.waitForTimeout(3000);
  const ot = await op.evaluate(() => ({ t: (document.getElementById('app') || {}).innerText || '', font: getComputedStyle(document.body).fontFamily }));
  ok('offline: the app still opens and shows its first screen', /الهلال|المريخ/.test(ot.t) && !oerr.length, JSON.stringify({ t: ot.t.slice(0, 40), oerr }));
  ok('offline: the font stack has a device fallback', /sans-serif|system-ui|Tahoma|Arial/i.test(ot.font), ot.font);
  await off.close();
  try { fs.unlinkSync(AF); } catch (e) {}

  ok('no page errors', !errors.length, errors.join(' | ').slice(0, 300));
  fs.writeFileSync(OUT + '/result.txt', R.join('\n') + '\n');
  console.log(R.join('\n'));
  await b.close();
  if (R.some(x => x.startsWith('FAIL'))) process.exit(1);
})().catch(e => { fs.writeFileSync(OUT + '/result.txt', 'CRASH ' + e.stack); console.log('CRASH', e); process.exit(1); });
