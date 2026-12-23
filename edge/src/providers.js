// مزوّدو الذكاء المجانيون على خادم بانِي (للخطة المجانية وخطة «مفتاحك» عند استعمال المفتاح العام)
// كل مزوّد له حصته المجانية المستقلة، فإذا خلصت حصة واحد ننتقل تلقائياً للتالي بلا انتظار.
// الطلب يصل بصيغة Gemini (contents/systemInstruction/generationConfig) ويرجع بنفس الصيغة، فالتطبيق لا يتغير.
// المفاتيح أسرار في Cloudflare (لا تُكتب هنا). المزوّد بلا مفتاح يُتخطى ولا يظهر في التطبيق.
// أسماء النماذج: القائمة هنا افتراضية، والخادم يسأل المزوّد عن نماذجه المتاحة (GET /models) ويختار حسب pref،
// ويمكن تغيير أي شيء بلا نشر عبر KV: {"PROVIDERS": {"groq": {"models": ["..."]}, "nvidia": {"off": true}}}
import { memGet, memPut, nowIso } from './util.js';

// limits: للعرض في التطبيق فقط (الأرقام من صفحات المزوّدين، ديسمبر 2026، وقد تتغير)
// maxIn: أقصى حجم طلب تقريبي بالرموز (بعض الخطط المجانية ترفض الطلبات الكبيرة)
export const PROVIDERS = [
  {
    id: 'gemini', name: 'Gemini', by: 'Google', color: '#4285F4', kind: 'gemini', key: 'GEMINI_KEY',
    models: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest'],
    vision: true, json: true, maxOut: 12000, reset: 'pacific',
    tags: ['best'], limits: { day: 'حوالي ٥٠٠ طلب يومياً', minute: '١٥ في الدقيقة' }
  },
  {
    id: 'cerebras', name: 'Cerebras', by: 'الأسرع استجابة', color: '#F05A28', kind: 'openai', key: 'CEREBRAS_KEY',
    base: 'https://api.cerebras.ai/v1', models: ['qwen-3.8-27b', 'gpt-oss-120b'], pref: ['qwen-3\\.\\d+-27b', 'qwen', 'gpt-oss-120b', 'gpt-oss'],
    json: true, maxOut: 12000, maxIn: 60000,
    tags: ['fast', 'big'], limits: { day: 'بلا حد يومي للنموذج الأساسي', minute: '٣٠٠ في الدقيقة' }
  },
  {
    id: 'groq', name: 'Groq', by: 'سرعة عالية', color: '#F55036', kind: 'openai', key: 'GROQ_KEY',
    base: 'https://api.groq.com/openai/v1', models: ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'], pref: ['gpt-oss-120b', 'qwen3', 'kimi', 'gpt-oss-20b'],
    json: true, maxOut: 8000, maxIn: 7000,
    tags: ['fast'], limits: { day: 'حوالي ١٠٠ طلب يومياً لكل نموذج', minute: '١٠ في الدقيقة' }
  },
  {
    id: 'nvidia', name: 'NVIDIA', by: 'نماذج مفتوحة قوية', color: '#76B900', kind: 'openai', key: 'NVIDIA_KEY',
    base: 'https://integrate.api.nvidia.com/v1', models: ['qwen/qwen3-coder-480b-a35b-instruct', 'openai/gpt-oss-120b'], pref: ['qwen3-coder', 'gpt-oss-120b', 'kimi', 'deepseek', 'qwen3'],
    json: true, maxOut: 12000, maxIn: 100000,
    tags: ['big'], limits: { day: 'بلا حد يومي معلن', minute: '٤٠ في الدقيقة' }
  },
  {
    id: 'openrouter', name: 'OpenRouter', by: 'نماذج مجانية متعددة', color: '#6467F2', kind: 'openai', key: 'OPENROUTER_KEY',
    base: 'https://openrouter.ai/api/v1', models: ['qwen/qwen3-coder:free', 'openai/gpt-oss-120b:free', 'z-ai/glm-4.7-flash:free'], pref: ['qwen3-coder', 'gpt-oss-120b', 'glm', 'deepseek', 'llama-3\\.3-70b'], onlyFree: true,
    json: false, maxOut: 12000, maxIn: 100000,
    tags: [], limits: { day: '٥٠ طلباً يومياً', minute: '٢٠ في الدقيقة' }
  },
  {
    id: 'gemma', name: 'Gemma', by: 'نموذج Google المفتوح', color: '#1A73E8', kind: 'gemini', key: 'GEMINI_KEY',
    models: ['gemma-4-31b-it', 'gemma-4-26b-a4b-it'],
    vision: true, json: false, maxOut: 8000, maxIn: 14000, reset: 'pacific',
    tags: ['big'], limits: { day: 'حوالي ١٤٬٤٠٠ طلب يومياً', minute: '٣٠ في الدقيقة، للطلبات الصغيرة' }
  },
  {
    id: 'workersai', name: 'Workers AI', by: 'Cloudflare', color: '#F38020', kind: 'openai', key: 'CF_AI_TOKEN', account: 'CF_ACCOUNT_ID',
    base: 'https://api.cloudflare.com/client/v4/accounts/{account}/ai/v1', models: ['@cf/openai/gpt-oss-120b', '@cf/qwen/qwen3.8-27b'],
    json: false, maxOut: 8000, maxIn: 60000,
    tags: [], limits: { day: 'حوالي ١٥ طلباً كبيراً يومياً', minute: '' }
  }
];

// ترتيب «تلقائي»: الأذكى أولاً، ثم الأكبر حصة، والأصغر حصة في الآخر
export const AUTO_ORDER = ['gemini', 'cerebras', 'nvidia', 'groq', 'openrouter', 'gemma', 'workersai'];

// يدمج تعديلات KV فوق القائمة الافتراضية
export function providerList(cfg) {
  const over = (cfg && cfg.PROVIDERS && typeof cfg.PROVIDERS === 'object') ? cfg.PROVIDERS : {};
  return PROVIDERS.map(p => ({ ...p, ...(over[p.id] || {}) })).filter(p => !p.off);
}
export function configured(env, p) {
  return !!(env[p.key] && (!p.account || env[p.account]));
}
const baseOf = (env, p) => String(p.base || '').replace('{account}', env[p.account] || '');

// وقت عودة الحصة اليومية: Gemini عند منتصف الليل بتوقيت المحيط الهادئ (08:00 UTC تقريباً)، والباقي عند منتصف الليل UTC
export function resetAt(p, now = Date.now()) {
  const d = new Date(now);
  if (p.reset === 'pacific') {
    const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 8);
    return t > now ? t : t + 864e5;
  }
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

// نماذج انتهت حصتها اليومية (من D1، مشتركة بين كل نسخ الخادم): مفتاح pdead:provider/model وقيمته وقت العودة
export async function deadSet(env) {
  const r = await env.DB.prepare("SELECT key, value FROM counters WHERE key LIKE 'pdead:%' AND value > ?").bind(Date.now()).all();
  const m = new Map();
  for (const row of (r.results || [])) m.set(row.key.slice(6), Number(row.value));
  return m;
}
async function markDead(env, p, model, until) {
  await env.DB.prepare('INSERT INTO counters (key, value, updated) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = max(value, excluded.value), updated = excluded.updated')
    .bind('pdead:' + p.id + '/' + model, until, nowIso()).run();
}

// اختيار النماذج: نسأل المزوّد عن نماذجه مرة كل 6 ساعات (داخل العزلة) ونرتّبها حسب pref، وإلا القائمة الافتراضية
async function modelsFor(env, p) {
  if (p.kind !== 'openai' || !p.pref) return p.models;
  const ck = 'models:' + p.id;
  const hit = memGet(ck); if (hit) return hit;
  let list = null;
  try {
    const r = await fetch(baseOf(env, p) + '/models', { headers: { authorization: 'Bearer ' + env[p.key] }, signal: AbortSignal.timeout(6000) });
    if (r.ok) {
      const d = await r.json();
      let ids = (d.data || d.models || []).map(m => String(m.id || m.name || '')).filter(Boolean);
      if (p.onlyFree) ids = ids.filter(id => /:free$/.test(id));
      const picked = [];
      for (const re of p.pref) for (const id of ids) if (new RegExp(re, 'i').test(id) && !picked.includes(id)) picked.push(id);
      if (picked.length) list = picked.slice(0, 4);
    }
  } catch (e) { list = null; }
  list = list || p.models;
  memPut(ck, list, list === p.models ? 600 : 21600);
  return list;
}

// ═════ تحويل الصيغ ═════
const partText = parts => (parts || []).filter(x => typeof x.text === 'string' && !x.thought).map(x => x.text).join('');
const partImages = parts => (parts || []).map(x => x.inline_data || x.inlineData).filter(Boolean);
export function hasImages(req) { return (req.contents || []).some(c => partImages(c.parts).length > 0); }
export function estTokens(rawLen) { return Math.ceil(rawLen / 3); }

export function toOpenAI(req, p, model) {
  const messages = [];
  const sys = req.systemInstruction && partText(req.systemInstruction.parts);
  if (sys) messages.push({ role: 'system', content: sys });
  for (const c of (req.contents || [])) {
    const role = c.role === 'model' ? 'assistant' : 'user', text = partText(c.parts), imgs = partImages(c.parts);
    if (imgs.length && p.vision) {
      messages.push({ role, content: [{ type: 'text', text }].concat(imgs.map(i => ({ type: 'image_url', image_url: { url: 'data:' + (i.mime_type || i.mimeType || 'image/jpeg') + ';base64,' + i.data } }))) });
    } else messages.push({ role, content: text });
  }
  const gc = req.generationConfig || {};
  const body = { model, messages, max_tokens: Math.min(Number(gc.maxOutputTokens) || p.maxOut, p.maxOut) };
  if (typeof gc.temperature === 'number') body.temperature = gc.temperature;
  if (gc.responseMimeType === 'application/json' && p.json) body.response_format = { type: 'json_object' };
  return body;
}

// الرد بصيغة Gemini: النص بلا كتلة التفكير، وسبب التوقف، والاستهلاك
export function fromOpenAI(d) {
  const ch = (d.choices || [])[0] || {}, msg = ch.message || {};
  let text = typeof msg.content === 'string' ? msg.content : Array.isArray(msg.content) ? msg.content.map(x => x.text || '').join('') : '';
  text = text.replace(/^\s*<think>[\s\S]*?<\/think>\s*/i, '');
  const u = d.usage || {};
  return {
    candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: ch.finish_reason === 'length' ? 'MAX_TOKENS' : 'STOP' }],
    usageMetadata: { promptTokenCount: u.prompt_tokens || 0, candidatesTokenCount: u.completion_tokens || 0 }
  };
}
function geminiBody(req, p) {
  const gc = (req.generationConfig && typeof req.generationConfig === 'object') ? { ...req.generationConfig } : {};
  gc.maxOutputTokens = Math.min(Number(gc.maxOutputTokens) || p.maxOut, p.maxOut);
  if (!p.json) delete gc.responseMimeType;
  if (p.id === 'gemma') delete gc.thinkingConfig;
  const body = { contents: req.contents, generationConfig: gc };
  if (req.systemInstruction) body.systemInstruction = req.systemInstruction;
  return body;
}

// تصنيف الفشل: day = خلصت الحصة اليومية أو المفتاح مرفوض (نتخطاه حتى موعد العودة)، minute = ضغط مؤقت، big = الطلب كبير على هذا المزوّد، model = النموذج غير موجود
export function classify(status, text) {
  const t = String(text || '');
  if (status === 401 || status === 403 || status === 402) return 'day';
  if (status === 413 || /too large|context.length|maximum context|reduce the length|Request too large|tokens per minute.*Requested/i.test(t)) return 'big';
  if (status === 429) return (/PerDay|per ?day|daily|tokens per day|TPD|RPD|quota.*exceeded.*free|free-models-per-day/i.test(t) && !/per ?minute|PerMinute|RPM\b|TPM\b/i.test(t)) ? 'day' : 'minute';
  if (status === 404 || (status === 400 && /model.*(not found|does not exist|not supported|invalid)|unknown model/i.test(t))) return 'model';
  if (status >= 500 || status === 408 || status === 0) return 'busy';
  return 'fail';
}

// سلسلة المزوّدين للطلب: اختيار المستخدم أولاً ثم الترتيب التلقائي، بلا المزوّدين غير المهيئين
export function chainFor(env, cfg, want) {
  const list = providerList(cfg).filter(p => configured(env, p));
  const byId = new Map(list.map(p => [p.id, p]));
  const order = [];
  if (want && want !== 'auto' && byId.has(want)) order.push(byId.get(want));
  for (const id of (cfg.AUTO_ORDER || AUTO_ORDER)) if (byId.has(id) && !order.includes(byId.get(id))) order.push(byId.get(id));
  return order;
}

// يجرّب المزوّدين واحداً بعد الآخر حتى ينجح أحدها أو ينتهي الوقت
export async function routeAsk(env, cfg, req, rawLen, t0) {
  const want = typeof req.provider === 'string' ? req.provider.slice(0, 20) : 'auto';
  const chain = chainFor(env, cfg, want);
  if (!chain.length) return { ok: false, code: 'server' };
  const dead = await deadSet(env), imgs = hasImages(req), tokens = estTokens(rawLen);
  const deadline = t0 + cfg.TIMEOUT_MS + 15000;
  let last = { code: 'free_day' }, tried = 0, allDead = true;
  const seen = [];
  for (const p of chain) {
    if (imgs && !p.vision) { allDead = false; continue; }
    if (p.maxIn && tokens > p.maxIn) { allDead = false; continue; }
    const all = await modelsFor(env, p);
    seen.push([p, all]);
    const models = all.filter(m => !dead.has(p.id + '/' + m));
    if (!models.length) continue;
    allDead = false;
    if (memGet('cool:' + p.id)) { last = { code: 'busy', status: 429 }; continue; }
    for (const model of models) {
      if (Date.now() > deadline - 4000) return { ok: false, code: tried ? 'busy' : 'timeout', status: last.status || 0 };
      tried++;
      let status = 0, text = '', data = null;
      try {
        const left = Math.max(5000, deadline - Date.now());
        let r;
        if (p.kind === 'gemini') {
          r = await fetch(env.GEMINI_BASE + '/v1beta/models/' + model + ':generateContent', {
            method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': env[p.key] }, body: JSON.stringify(geminiBody(req, p)), signal: AbortSignal.timeout(left)
          });
        } else {
          const base = env['BASE_' + p.id.toUpperCase()] || baseOf(env, p);
          r = await fetch(base + '/chat/completions', {
            method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env[p.key], 'HTTP-Referer': 'https://banee.app', 'X-Title': 'Banee' },
            body: JSON.stringify(toOpenAI(req, p, model)), signal: AbortSignal.timeout(left)
          });
        }
        status = r.status; text = await r.text();
        try { data = JSON.parse(text); } catch (e) { data = null; }
      } catch (e) { status = 0; }
      if (status === 200 && data) {
        const out = p.kind === 'gemini' ? data : fromOpenAI(data);
        const t = partText(((out.candidates || [])[0] || {}).content && out.candidates[0].content.parts);
        if (t || p.kind === 'gemini') return { ok: true, data: out, provider: p, model, fellBack: want !== 'auto' && p.id !== want };
        last = { code: 'busy', status: 502 };
        continue;
      }
      const why = classify(status, text);
      last = { code: why === 'big' ? 'too_big' : 'busy', status, message: (data && data.error && (data.error.message || data.error)) || '' };
      if (why === 'day') { await markDead(env, p, model, resetAt(p)); dead.set(p.id + '/' + model, resetAt(p)); continue; }
      if (why === 'model') { await markDead(env, p, model, Date.now() + 6 * 3600e3); continue; }
      if (why === 'minute') { memPut('cool:' + p.id, 1, 45); break; }
      if (why === 'big') break;
      // busy/fail: نجرّب النموذج التالي لنفس المزوّد
    }
  }
  // كل المزوّدين الممكنين خلصت حصتهم اليوم (حتى لو خلص آخرها في هذا الطلب نفسه)
  if (allDead || (seen.length && seen.every(([p, all]) => all.every(m => dead.has(p.id + '/' + m))))) return { ok: false, code: 'free_day' };
  return { ok: false, ...last };
}

// حالة المزوّدين للتطبيق (بلا أي سر): متاح، أو خلصت حصته اليوم وموعد عودتها
export async function providersStatus(env, cfg) {
  const dead = await deadSet(env);
  const now = Date.now();
  const out = [];
  for (const id of (cfg.AUTO_ORDER || AUTO_ORDER)) {
    const p = providerList(cfg).find(x => x.id === id);
    if (!p || !configured(env, p)) continue;
    const models = p.kind === 'openai' && p.pref ? (memGet('models:' + p.id) || p.models) : p.models;
    const until = models.map(m => dead.get(p.id + '/' + m) || 0);
    const allOut = until.length > 0 && until.every(u => u > now);
    out.push({
      id: p.id, name: p.name, by: p.by, color: p.color, tags: p.tags || [], vision: !!p.vision, limits: p.limits,
      state: allOut ? 'out' : memGet('cool:' + p.id) ? 'busy' : 'ok', back: allOut ? Math.min(...until) : 0
    });
  }
  return { ok: true, at: now, auto: out.filter(x => x.state !== 'out').map(x => x.id)[0] || '', providers: out };
}
