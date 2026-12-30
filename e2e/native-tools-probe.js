// تجربة قصيرة بنموذج حقيقي (بإذن صاحب المشروع): استدعاء الأدوات الأصلي في Gemini (functionDeclarations) مقابل JSON في النص.
// ٤ مواقف × طريقتين = ٨ طلبات فقط. ما يغيّر شيئاً في بانِي؛ يكتب النتيجة في preview/native-tools/result.json
const fs = require('fs'), path = require('path');
const KEY = process.env.GEMINI_KEY, OUT = 'preview/native-tools';
fs.mkdirSync(OUT, { recursive: true });
const MODEL = process.env.MODEL || 'gemini-flash-latest';
const html = fs.readFileSync('www/index.html', 'utf8');
// تعليمات المحرر الحقيقية من التطبيق نفسه
const m = html.match(/ROLES\.editor\s*=\s*([\s\S]*?);\n/); let EDITOR = '';
try { EDITOR = Function('BANEE_MAKER', 'return ' + m[1])('علوش'); } catch (e) { EDITOR = 'أنت مساعد تطوير داخل محرر بانِي.'; }
const S = (props, req) => ({ type: 'OBJECT', properties: props, required: req || [] });
const str = { type: 'STRING' };
const TOOLS = [
  { name: 'read', description: 'اقرأ كود شاشة', parameters: S({ screen: str }, ['screen']) },
  { name: 'search', description: 'ابحث عن نص في كل الشاشات', parameters: S({ text: str }, ['text']) },
  { name: 'edit', description: 'استبدال جراحي في شاشة: find نص موجود حرفياً، replace البديل', parameters: S({ screen: str, find: str, replace: str }, ['screen', 'find', 'replace']) },
  { name: 'run', description: 'شغّل التطبيق وافحص أخطاء التشغيل', parameters: S({}) },
  { name: 'todo', description: 'قائمة المهام كاملة بحالاتها', parameters: S({ todos: { type: 'ARRAY', items: S({ content: str, status: { type: 'STRING', enum: ['pending', 'in_progress', 'completed', 'cancelled'] } }, ['content', 'status']) } }, ['todos']) },
  { name: 'ask', description: 'اسأل المستخدم سؤالاً واحداً عند الغموض فقط', parameters: S({ question: str }, ['question']) },
  { name: 'done', description: 'أنهِ برد للمستخدم يصف ما تغيّر', parameters: S({ reply: str }, ['reply']) }
];
const HOME = "App.screen({ id: 'home', route: '/', title: 'الرئيسية', render() { return `<div class=\"hero\"><h2>مخبز الصباح</h2></div><button class=\"btn btn-primary\" data-act=\"order\">اطلب الآن</button>`; }, mount(el){ App.on(el, 'order', () => App.go('/cart')); } });";
const CTX = (req, steps) => 'التطبيق: مخبز الصباح\nالشاشات:\n- home / «الرئيسية»\n- cart /cart «السلة»\n\nطلب المستخدم الآن: ' + req + '\n\nخطواتك حتى الآن:\n' + (steps || '(لا شيء)');
const CASES = [
  { id: 'read-first', req: 'غيّر نص زر «اطلب الآن» إلى «اطلب طلبك»', steps: '', want: ['read', 'search', 'edit', 'todo'] },
  { id: 'edit-after-read', req: 'غيّر نص زر «اطلب الآن» إلى «اطلب طلبك»', steps: '1. read home → ' + HOME, want: ['edit'] },
  { id: 'run-after-edit', req: 'غيّر نص زر «اطلب الآن» إلى «اطلب طلبك»', steps: '1. read home → (الكود)\n2. edit home → تم التعديل', want: ['run', 'done'] },
  { id: 'question', req: 'ما هي الشاشات في تطبيقي؟', steps: '', want: ['done', 'search', 'read'] }
];
async function call(body){
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + MODEL + ':generateContent', { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY }, body: JSON.stringify(body) });
  const t = await r.text(); let d = {}; try { d = JSON.parse(t); } catch (e) {}
  return { status: r.status, d, t: t.slice(0, 300) };
}
(async () => {
  if (!KEY) { console.log('no key'); process.exit(0); }
  const res = [];
  for (const c of CASES) {
    const t0 = Date.now();
    const nat = await call({ systemInstruction: { parts: [{ text: EDITOR }] }, contents: [{ role: 'user', parts: [{ text: CTX(c.req, c.steps) }] }],
      tools: [{ functionDeclarations: TOOLS }], toolConfig: { functionCallingConfig: { mode: 'ANY' } }, generationConfig: { temperature: 0.4 } });
    const parts = (((nat.d.candidates || [])[0] || {}).content || {}).parts || [], fc = (parts.find(p => p.functionCall) || {}).functionCall;
    const tNat = Date.now() - t0, t1 = Date.now();
    const txt = await call({ systemInstruction: { parts: [{ text: EDITOR + '\n\nأعد JSON صالحاً فقط.' }] }, contents: [{ role: 'user', parts: [{ text: CTX(c.req, c.steps) }] }], generationConfig: { temperature: 0.4, responseMimeType: 'application/json' } });
    const raw = ((((txt.d.candidates || [])[0] || {}).content || {}).parts || []).map(p => p.thought ? '' : (p.text || '')).join('');
    let j = null; try { j = JSON.parse(raw); } catch (e) {}
    const tool = j && (j.tool || j.action);
    const okArgs = (name, a) => !!name && (name !== 'edit' || (a && a.screen && a.find && a.replace != null && HOME.includes(a.find)));
    res.push({ case: c.id, native: { status: nat.status, tool: fc && fc.name, args: fc && fc.args, ok: !!fc && c.want.includes(fc.name) && okArgs(fc.name, fc.args), ms: tNat, tokens: (nat.d.usageMetadata || {}).totalTokenCount, err: nat.status !== 200 ? nat.t : '' },
      text: { status: txt.status, tool, validJson: !!j, ok: !!tool && c.want.includes(tool) && okArgs(tool, j), ms: Date.now() - t1, tokens: (txt.d.usageMetadata || {}).totalTokenCount, err: txt.status !== 200 ? txt.t : '' } });
  }
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({ model: MODEL, res }, null, 1));
  for (const r of res) console.log(r.case, '| native:', r.native.status, r.native.tool, r.native.ok ? 'OK' : 'BAD', r.native.ms + 'ms', '| text:', r.text.status, r.text.tool, r.text.validJson ? 'json' : 'NOJSON', r.text.ok ? 'OK' : 'BAD', r.text.ms + 'ms');
  console.log('RESULT_JSON ' + JSON.stringify(res));
})().catch(e => { console.log('CRASH', e); process.exit(1); });
