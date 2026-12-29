// اختبار دفعة هـ (وكيل الذكاء): بلوغ حد الخطوات يقول ذلك بصدق بدل «تم التعديل»، الوكيل ما يقدر يقول «أصلحت كل شيء» وآخر فحص فيه أخطاء،
// الرد المقطوع من Claude يتعاد مرة وبعدها رسالة واضحة، صيغ استدعاء الأدوات (مصفوفة وOpenAI) ما تضيع، ومفسّر الطلبات الغامضة ما يغلط في «خطأ» و«معدل»
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/r2f-agent';
fs.mkdirSync(OUT, { recursive: true });
const R = [], ok = (n, c, x) => R.push((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + x : ''));
(async () => {
  const b = await chromium.launch(), errors = [];
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, locale: 'ar', isMobile: true, hasTouch: true });
  await ctx.route(/gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com|anthropic\.com/, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'علوش', email: 'a@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);

  const ag = await p.evaluate(async () => {
    const plan = { name: 'ك', screens: [{ id: 'home', route: '/', title: 'الرئيسية', nav: true }], collections: [] };
    const scr = "App.screen({ id: 'home', route: '/', title: 'x', render() { return `<div class=\"card\">زر home</div>`; } });";
    const app = { id: 'agf', name: 'ك', color: 'blue', chat: [], ck: { plan, screens: { home: scr } } };
    const oa = window.ask, ort = window.runtimeTest; let i = 0, rt = {};
    window.runtimeTest = () => Promise.resolve(JSON.parse(JSON.stringify(rt)));
    const run = async (replies, r0) => { i = 0; rt = r0 || {}; app.ck.screens.home = scr; app.ck.runtime = null; window.ask = (k, role) => Promise.resolve(role === 'editor' ? replies[Math.min(i++, replies.length - 1)] : '{}'); try { return await chatAgent(app, 'k', 'غيّر نص الزر إلى زر الرئيسية', null, {}); } catch (e) { return { err: e.message, log: [] }; } };
    const E = '{"tool":"edit","screen":"home","find":"زر home","replace":"زر الرئيسية"}', R1 = '{"tool":"run"}';
    // ١) عدّل ثم ظل يبحث بلا done حتى بلغ الحد
    const many = [E]; for (let k = 0; k < 60; k++) many.push('{"tool":"search","text":"كلمة' + k + '"}');
    const a = await run(many);
    // ٢) شغّل الفحص بنفسه وفيه خطأ جديد، وكتب «أصلحت كل شيء»
    const D = '{"tool":"done","reply":"أصلحت كل شيء وكل الشاشات تعمل"}';
    const c = await run([E, R1, D, R1, D, R1, D, D, D, D], { home: ['TypeError: x is undefined'] });
    window.ask = oa; window.runtimeTest = ort;
    return { a: { reply: a.reply, ex: a.exhausted, steps: a.steps, err: a.err }, c: { bounced: (c.log || []).some(h => /أخطاء باقية/.test(h.call)), reply: c.reply, err: c.err } };
  });
  ok('hitting the step limit says so honestly instead of «done»', ag.a.ex && /الحد الأقصى/.test(ag.a.reply || ''), JSON.stringify(ag.a));
  ok('«fixed everything» after a run that still has new errors is sent back, and the final reply admits them', ag.c.bounced && /تنبيه|خطأ|أخطاء/.test(ag.c.reply || ''), JSON.stringify(ag.c));

  // ٣) صيغ استدعاء الأدوات
  const nt = await p.evaluate(() => ({
    arr: normToolCall([{ tool: 'read', screen: 'home' }, { tool: 'run' }]).tool,
    oai: (x => x.tool + ':' + x.screen)(normToolCall({ tool_calls: [{ type: 'function', function: { name: 'read', arguments: '{"screen":"home"}' } }] })),
    fn: (x => x.tool + ':' + x.find)(normToolCall({ name: 'edit_file', arguments: { screen: 'home', old_text: 'a', new_text: 'b' } })),
    plain: normToolCall({ tool: 'done', reply: 'تم' }).tool
  }));
  ok('a tool call sent as an array runs its first call', nt.arr === 'read', JSON.stringify(nt));
  ok('OpenAI-style tool calls (tool_calls and name/arguments) are understood', nt.oai === 'read:home' && nt.fn === 'edit:a' && nt.plain === 'done', JSON.stringify(nt));

  // ٤) مفسّر الطلبات الغامضة
  const vm = await p.evaluate(() => ({ add: vagueMsg('أضف شاشة لتسجيل الأخطاء'), rate: vagueMsg('اعرض معدل الأمطار'), broken: vagueMsg('الزر ما شغال'), short: vagueMsg('حسّنه') }));
  ok('a feature request containing «خطأ» or «معدل» is not treated as a vague complaint', !vm.add && !vm.rate, JSON.stringify(vm));
  ok('a real vague complaint is still caught', vm.broken && vm.short, JSON.stringify(vm));

  // ٥) رد Claude مقطوع: يتعاد مرة، وبعدها رسالة واضحة بدل قبول نص ناقص
  const cl = await p.evaluate(async () => {
    const of = window.fetch; let calls = 0;
    window.fetch = function(u){ if (!/anthropic/.test(String(u))) return of.apply(window, arguments); calls++; return Promise.resolve(new Response(JSON.stringify({ content: [{ type: 'text', text: '{"screens":[{"id":"a"' }], stop_reason: 'max_tokens' }), { status: 200, headers: { 'content-type': 'application/json' } })); };
    let res, err; try { res = await askClaude('sk-ant-test', 'planner', 'خطة', true); } catch (e) { err = e.message; }
    window.fetch = of;
    return { calls, res, err };
  });
  ok('a cut-off Claude reply is retried once, then fails with a clear message', cl.calls === 2 && !cl.res && /أطول/.test(cl.err || ''), JSON.stringify(cl));

  ok('no page errors', !errors.length, errors.join(' | ').slice(0, 300));
  fs.writeFileSync(OUT + '/result.txt', R.join('\n') + '\n');
  console.log(R.join('\n'));
  await b.close();
  if (R.some(x => x.startsWith('FAIL'))) process.exit(1);
})().catch(e => { fs.writeFileSync(OUT + '/result.txt', 'CRASH ' + e.stack); console.log('CRASH', e); process.exit(1); });
