// يشغّل محرك البناء (engine.gen.js) بلا شاشة، زي ما بيشتغل في الخادم، ويقيس زمن المعالجة.
// تسجيل:   GEMINI_KEY=... IDEA="..." node tools/run-engine.mjs record out/
// إعادة:   node tools/run-engine.mjs replay out/     (بلا شبكة: يقيس معالجة المحرك وحدها لكل رد)
import { createEngine } from '../src/core/engine.gen.js';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const [mode = 'record', dir = 'engine-out'] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const tapePath = dir + '/tape.json';
const tape = mode === 'replay' ? (existsSync(tapePath) ? JSON.parse(readFileSync(tapePath, 'utf8')) : {}) : {};
if (mode === 'replay' && !Object.keys(tape).length) { console.log('ما في تسجيل لإعادتو (البناء الحقيقي ما اكتمل)'); process.exit(0); }
const KEYS = (process.env.GEMINI_KEYS || process.env.GEMINI_KEY || '').split(',').map(x => x.trim()).filter(Boolean);
const DEAD = new Set(); // مفتاح:موديل انتهت حصتو اليوم
const IDEA = process.env.IDEA || 'تطبيق متجر حلويات صغير: قائمة منتجات بالصور والأسعار، سلة، طلب توصيل، ومتابعة حالة الطلب، ولوحة لصاحب المتجر لإضافة المنتجات واستقبال الطلبات';
const log = (...a) => console.log('[' + new Date().toISOString().slice(11, 19) + ']', ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hash = s => createHash('sha1').update(s).digest('hex').slice(0, 16);

const stats = { asks: 0, segs: [], lastCpu: process.cpuUsage(), lastAt: 0, byRole: {} };
function segMark(label) { // زمن المعالجة منذ آخر رد: ده الشغل اللي خطوة الخادم الواحدة بتعملو
  const c = process.cpuUsage(stats.lastCpu); stats.lastCpu = process.cpuUsage();
  const ms = (c.user + c.system) / 1000; stats.segs.push({ label, ms: +ms.toFixed(2) });
}
let E;
const seen = {};
async function gemini(role, input, json, level) {
  const body = (model) => ({ systemInstruction: { parts: [{ text: E.ROLES[role] }] }, contents: [{ role: 'user', parts: E.partsOf(input) }], generationConfig: Object.assign(E.thinkCfg(role, model, { temperature: json ? 0.4 : 0.5, maxOutputTokens: 32768 }, level), json ? { responseMimeType: 'application/json' } : {}) });
  const models = (process.env.MODELS || 'gemini-3.5-flash-lite,gemini-flash-lite-latest,gemini-3.5-flash').split(',');
  const combos = []; KEYS.forEach((k, ki) => models.forEach(m => combos.push({ k, ki, m })));
  for (let attempt = 0; attempt < 30; attempt++) {
    const live = combos.filter(c => !DEAD.has(c.ki + ':' + c.m));
    if (!live.length) throw new Error('كل المفاتيح خلصت حصتها اليوم');
    const { k, ki, m: model } = live[attempt % live.length];
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(k)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body(model)) });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        const c = d.candidates && d.candidates[0];
        const t = ((c && c.content && c.content.parts) || []).map(p => (p.thought ? '' : p.text || '')).join('');
        if (t && !(c.finishReason === 'MAX_TOKENS' && !json)) return t;
      } else {
        const msg = JSON.stringify(d).slice(0, 300); log('Gemini', r.status, 'key' + (ki + 1), model, msg.slice(0, 140));
        if (r.status === 429 && !/per ?minute|PerMinute|retryDelay/i.test(msg)) DEAD.add(ki + ':' + model);
        if (r.status === 404 || r.status === 400) DEAD.add(ki + ':' + model);
      }
    } catch (e) { log('net', String(e).slice(0, 120)); }
    await sleep(Math.min(30000, 1500 * (attempt + 1)));
  }
  throw new Error('Gemini لم يرد');
}
async function ask(key, role, input, json, level) {
  const inTxt = typeof input === 'string' ? input : JSON.stringify(input);
  const k = role; // بالترتيب لكل دور: المدخلات فيها أرقام عشوائية (رقم المشرف، التاريخ) فما بنعتمد على بصمتها
  const n = (seen[k] = (seen[k] || 0) + 1), kk = k + '#' + n;
  stats.asks++; stats.byRole[role] = (stats.byRole[role] || 0) + 1;
  let out;
  if (mode === 'replay') {
    if (!(kk in tape)) { log('ما في رد مسجّل لـ', kk, '— المحرك أخد مسار مختلف'); throw new Error('__tape_miss'); }
    out = tape[kk]; await sleep(0);
  } else {
    out = await gemini(role, input, json, level); tape[kk] = out;
    writeFileSync(tapePath, JSON.stringify(tape));
  }
  segMark(role);
  return out;
}
let paused = false;
const host = {
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  ask, getKey: () => 'SERVER', specMode: app => !!(app && app.ck && app.ck.spec),
  saveApps() {}, toast() {}, renderJob() {}, refreshJob() {}, renderApps() {}, openJobView() {}, openStudio() {},
  updatePlan() {}, showOwnRules() {}, askReview: () => true, bgKeepSync() {}, closeModal() {}, needKeyMsg() {},
  Ads: { inter() {} },
  // التشغيل الحي والتصوير محتاجين متصفح: الخادم بيقيف هنا والتلفون بيكمّل الجزء ده لما يتفتح
  runtimeTest(app) { app.ck.cloudStage = 'runtime'; paused = true; return Promise.reject(new Error('__pause')); },
  agentFix() { return Promise.reject(new Error('__pause')); },
  shootScreens() { return Promise.reject(new Error('__pause')); }
};
E = createEngine(host);
const app = { id: String(Date.now()), name: 'تطبيق جديد', desc: IDEA, brief: '', code: '', screens: [], date: new Date().toISOString(), status: 'building', progress: 0, color: 'auto', auth: 'auto', kit: null, steps: E.newSteps(), ck: null };
E.S.apps = [app];
const t0 = Date.now(), cpu0 = process.cpuUsage();
stats.lastCpu = process.cpuUsage();
await E.runBuild(app, 'SERVER');
if (app.status === 'review' || (app.ck && app.ck.plan && !app.ck.plan.approved)) {
  log('المخطط جاهز:', app.ck.plan.name, '·', app.ck.plan.screens.length, 'شاشات — موافقة تلقائية');
  app.ck.plan.approved = true; app.status = 'building';
  await E.runBuild(app, 'SERVER');
}
const cpu = process.cpuUsage(cpu0), totalCpu = (cpu.user + cpu.system) / 1000;
const segs = stats.segs.map(s => s.ms).sort((a, b) => b - a);
const ck = app.ck || {};
const report = {
  mode, status: app.status, error: app.error || '', paused, stage: ck.cloudStage || '', name: app.name,
  minutes: +((Date.now() - t0) / 60000).toFixed(1), asks: stats.asks, byRole: stats.byRole,
  cpu_ms_total: +totalCpu.toFixed(1), seg_ms_max: segs[0] || 0, seg_ms_p90: segs[Math.floor(segs.length * 0.1)] || 0,
  segs_over_10ms: segs.filter(x => x > 10).length, segs_total: segs.length,
  screens: ck.plan ? ck.plan.screens.map(s => ({ id: s.id, bytes: (ck.screens[s.id] || '').length, errs: E.checkScreen(ck.screens[s.id], s, ck.plan).length })) : [],
  steps: app.steps.map(s => s.state + ' · ' + s.label),
  segments: stats.segs
};
writeFileSync(dir + '/report-' + mode + '.json', JSON.stringify(report, null, 2));
writeFileSync(dir + '/app-' + mode + '.json', JSON.stringify(app));
writeFileSync(dir + '/segments-' + mode + '.json', JSON.stringify(stats.segs));
console.log(JSON.stringify(report, null, 2));
