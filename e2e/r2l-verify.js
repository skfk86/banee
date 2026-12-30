// اختبار حلقة الخطة والتحقق (المرحلة ٢): المساعد ما يقول «تم» ومهام خطته لسه مفتوحة بلا ذكر،
// وما يقبل تعديلاً أضاف رابطاً لمسار غير موجود أو مجموعة غير معرّفة (من خريطة المشروع قبل وبعد)، والخريطة تصل في سياقه
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/r2l-verify';
fs.mkdirSync(OUT, { recursive: true });
const R = [], ok = (n, c, x) => R.push((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + x : ''));
(async () => {
  const b = await chromium.launch(), errors = [];
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, locale: 'ar', isMobile: true, hasTouch: true });
  await ctx.route(/gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'علوش', email: 'a@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);

  const r = await p.evaluate(async () => {
    const plan = { name: 'ك', screens: [{ id: 'home', route: '/', title: 'الرئيسية', nav: true }, { id: 'cart', route: '/cart', title: 'السلة', nav: true }], collections: [{ name: 'items', fields: { title: 'string' } }] };
    const scr = "App.screen({ id: 'home', route: '/', title: 'x', render() { return `<div class=\"card\">زر home</div>`; }, async mount(){ await DB.list('items'); } });";
    const app = { id: 'agv', name: 'ك', color: 'blue', chat: [], ck: { plan, screens: { home: scr, cart: "App.screen({ id: 'cart', route: '/cart', title: 'c', render(){ return ''; } });" } } };
    const oa = window.ask, ort = window.runtimeTest; let i = 0, ctxs = [];
    window.runtimeTest = () => Promise.resolve({});
    const run = async (replies) => { i = 0; ctxs = []; app.ck.screens.home = scr; app.ck.runtime = null; window.ask = (k, role, input) => { if (role === 'editor') { ctxs.push(typeof input === 'string' ? input : input.text); return Promise.resolve(replies[Math.min(i++, replies.length - 1)]); } return Promise.resolve('{}'); }; try { return await chatAgent(app, 'k', 'غيّر نص الزر وأضف زراً يفتح السلة', null, {}); } catch (e) { return { err: e.message, log: [] }; } };
    const has = (r, re) => (r.log || []).some(h => re.test(h.call));
    // ١) أعلن مهمتين وأنهى وواحدة مفتوحة
    const T = '{"tool":"todo","todos":[{"content":"تغيير النص","status":"completed"},{"content":"زر السلة","status":"pending"}]}';
    const E = '{"tool":"edit","screen":"home","find":"زر home","replace":"زر الرئيسية"}';
    const a = await run([T, E, '{"tool":"run"}', '{"tool":"done","reply":"غيّرت نص الزر"}', '{"tool":"done","reply":"غيّرت نص الزر، وزر السلة لم أضفه بعد"}']);
    // ٢) تعديل أضاف رابطاً لمسار غير موجود ومجموعة غير معرّفة
    const E2 = '{"tool":"edit","screen":"home","find":"await DB.list(\'items\');","replace":"await DB.list(\'items\'); await DB.add(\'logs\', {}); App.go(\'/basket\');"}';
    const c = await run([E2, '{"tool":"run"}', '{"tool":"done","reply":"أضفت زر السلة"}', '{"tool":"done","reply":"أضفت زر السلة"}']);
    window.ask = oa; window.runtimeTest = ort;
    return { a: { bounced: has(a, /مهام لم تكتمل/), reply: a.reply, err: a.err }, c: { bounced: has(c, /خريطة المشروع/), obs: ((c.log || []).find(h => /خريطة المشروع/.test(h.call)) || {}).obs || '', err: c.err },
      mapInCtx: ctxs.some(x => /خريطة المشروع/.test(x || '')) };
  });
  ok('«done» with a declared task still open and not mentioned is sent back once', r.a.bounced && /لم أضفه/.test(r.a.reply || ''), JSON.stringify(r.a));
  ok('an edit that links to a missing route or uses an undefined collection is sent back', r.c.bounced && /\/basket/.test(r.c.obs) && /logs/.test(r.c.obs), JSON.stringify(r.c));
  ok('the project map reaches the assistant once the code has links or data', r.mapInCtx, JSON.stringify(r.mapInCtx));

  ok('no page errors', !errors.length, errors.join(' | ').slice(0, 300));
  fs.writeFileSync(OUT + '/result.txt', R.join('\n') + '\n');
  console.log(R.join('\n'));
  await b.close();
  if (R.some(x => x.startsWith('FAIL'))) process.exit(1);
})().catch(e => { fs.writeFileSync(OUT + '/result.txt', 'CRASH ' + e.stack); console.log('CRASH', e); process.exit(1); });
