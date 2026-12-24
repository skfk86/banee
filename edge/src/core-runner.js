// جولة واحدة من محرك البناء بلا شاشة (بلا اعتماد على Cloudflare، فبتتجرّب في Node كمان)
import { createEngine } from './core/engine.gen.js';
import { parse } from 'acorn';

// بديل new Function للفحص فقط: يتأكد من صياغة الكود بدون تشغيله (Workers ما بيسمح بتوليد كود من نص)
export function syntaxOnly(...args) {
  const body = String(args.pop() || ''), params = args.join(', ');
  parse('(function(' + params + '){\n' + body + '\n})', { ecmaVersion: 'latest', sourceType: 'script' });
  return function () {};
}

const yieldErr = () => new Error('__yield');
const pauseErr = () => new Error('__pause');

export const ROUND_ASKS = 2;          // طلبين في الجولة: معالجة المحرك لكل رد أقل من ٥ ملّي ثانية، فالخطوة تفضل تحت حد المجاني (١٠ ملّي ثانية)
export const MAX_ROUNDS = 120;
export const MAX_APP_CHARS = 1_800_000;      // أقل من حد D1 للقيمة الواحدة


// جولة واحدة: يرجع { app, state } حيث state واحد من: yield | review | runtime | ready | failed
export async function runRound(env, cfg, user, app, opts = {}) {
  const max = opts.maxAsks || ROUND_ASKS;
  let asks = 0, state = '', inflight = 0;
  const askFn = opts.ask || (async (role, req) => {
    const r = await opts.serverAsk(env, cfg, user, req, JSON.stringify(req).length, Date.now());
    if (!r.ok) { const e = new Error((r.error && r.error.message) || 'تعذّر طلب الذكاء'); e.code = r.error && r.error.code; throw e; }
    const c = r.data.candidates && r.data.candidates[0];
    const t = ((c && c.content && c.content.parts) || []).map(p => (p.thought ? '' : p.text || '')).join('');
    if (!t) throw new Error('رد فارغ');
    return t;
  });
  let E;
  const host = {
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    getKey: () => 'SERVER',
    newFunction: syntaxOnly,
    specMode: a => !!(a && a.ck && a.ck.spec),
    async ask(key, role, input, json, level) {
      if (asks >= max) { state = state || 'yield'; throw yieldErr(); }
      asks++; inflight++;
      try {
        const model = (cfg.FREE_MODEL || 'gemini-3.5-flash-lite');
        const generationConfig = E.thinkCfg(role, model, { temperature: json ? 0.4 : 0.5, maxOutputTokens: 12000 }, level);
        if (json) generationConfig.responseMimeType = 'application/json';
        const req = { op: 'ask', role, model, provider: app.cloudProvider || 'auto', systemInstruction: { parts: [{ text: E.ROLES[role] }] },
          contents: [{ role: 'user', parts: E.partsOf(input) }], generationConfig };
        return await askFn(role, req);
      } finally { inflight--; }
    },
    saveApps() {}, toast() {}, renderJob() {}, refreshJob() {}, renderApps() {}, openJobView() {}, openStudio() {},
    updatePlan() {}, showOwnRules() {}, askReview: () => true, bgKeepSync() {}, closeModal() {}, needKeyMsg() {},
    Ads: { inter() {} },
    runtimeTest(a) { a.ck.cloudStage = 'runtime'; state = 'runtime'; return Promise.reject(pauseErr()); },
    agentFix() { state = 'runtime'; return Promise.reject(pauseErr()); },
    shootScreens() { state = 'runtime'; return Promise.reject(pauseErr()); }
  };
  E = createEngine(host);
  E.S.apps = [app];
  if (app.status !== 'building') app.status = 'building';
  await E.runBuild(app, 'SERVER');
  // الطلبات اللي بدأت قبل الإيقاف بتكمّل وتتحفظ في نقطة الحفظ (ck) قبل ما نرجع
  for (let i = 0; i < 600 && inflight > 0; i++) await new Promise(r => setTimeout(r, 100));
  if (app.status === 'ready') state = 'ready';
  else if (app.status === 'review') state = 'review';
  else if (app.status === 'failed' && !state) state = 'failed';
  if (state === 'runtime' || state === 'yield') { app.status = 'building'; app.error = ''; }
  return { app, state: state || 'yield', asks };
}

