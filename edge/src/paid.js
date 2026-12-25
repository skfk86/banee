// المحرك المدفوع للمشتركين: DeepSeek بمفتاح الخادم (السر DEEPSEEK_KEY في Cloudflare، ما بيتكتب هنا).
// بدون السر ما بيتغير أي شيء: المشتركين بيكملوا على المسار القديم.
// أربع حمايات عشان الرصيد المشحون ما يخلص فجأة مهما زاد عدد المشتركين:
//   1) نقاط شهرية لكل مشترك بقيمة 35% من صافي اشتراكه (PAID_POINTS)، والطلب بيخصم بتكلفته الحقيقية
//   2) سقف صرف يومي لكل بانِي: الرصيد المتبقي ÷ 30 (أو PAID_DAILY_USD لو اتحدد)
//   3) احتياطي: لما المتبقي ينزل تحت 15% من الرصيد (أو PAID_RESERVE_USD) المدفوع بيقف وبيتسجل تنبيه
//   4) أي واحدة من التلاتة، أو خطأ من DeepSeek، الطلب بيكمّل على المحركات المجانية بدل ما يقيف
// الأرقام تتعدّل بلا نشر من KV، مثلاً بعد ما تشحن 20 دولار تانية: {"PAID_BUDGET_USD": 40}
import { counter } from './credits.js';
import { toOpenAI, fromOpenAI } from './providers.js';
import { utcDay, nowIso, memGet, memPut } from './util.js';

export const DS_MODELS = { flash: 'deepseek-flash', pro: 'deepseek-v4-pro' };
// سعر وقت الذروة لكل مليون رمز (صفحة أسعار DeepSeek، ديسمبر 2026). برا الذروة النص
export const DS_PRICES = {
  'deepseek-flash': { hit: 0.006, in: 0.30, out: 1.20 },
  'deepseek-v4-pro': { hit: 0.044, in: 1.32, out: 3.96 }
};

// الذروة: 01-04 و 06-10 بتوقيت UTC من الاثنين للجمعة (العطلات الصينية ما محسوبة، فبنحسبها ذروة: أغلى شوية، أأمن)
export function isPeak(d = new Date()) {
  const wd = d.getUTCDay(), h = d.getUTCHours();
  return wd >= 1 && wd <= 5 && ((h >= 1 && h < 4) || (h >= 6 && h < 10));
}

// التكلفة الحقيقية بالدولار من استهلاك DeepSeek (المخزّن مؤقتاً أرخص بكتير)
export function dsCost(model, usage, d = new Date()) {
  const p = DS_PRICES[model] || DS_PRICES['deepseek-v4-pro'], u = usage || {}, k = isPeak(d) ? 1 : 0.5;
  const all = u.prompt_tokens || 0;
  const hit = u.prompt_cache_hit_tokens || 0, miss = u.prompt_cache_miss_tokens != null ? u.prompt_cache_miss_tokens : Math.max(0, all - hit);
  const out = u.completion_tokens || 0;
  return { usd: k * (hit * p.hit + miss * p.in + out * p.out) / 1e6, inT: hit + miss, outT: out };
}

// حالة الرصيد المدفوع: off (بلا مفتاح أو مقفول)، empty (DeepSeek قال الرصيد خلص)، low (تحت الاحتياطي)، cap (سقف اليوم)، ok
export async function paidState(env, cfg) {
  if (!cfg.PAID_ON) return { state: 'off' };
  const day = utcDay();
  const [spent, today] = await Promise.all([counter(env, 'paid:total'), counter(env, 'paidday:' + day)]);
  const budget = Number(cfg.PAID_BUDGET_USD) || 0, left = budget - spent;
  const reserve = Number(cfg.PAID_RESERVE_USD) > 0 ? Number(cfg.PAID_RESERVE_USD) : budget * (Number(cfg.PAID_RESERVE_PCT) || 0);
  const cap = Number(cfg.PAID_DAILY_USD) > 0 ? Number(cfg.PAID_DAILY_USD) : Math.max(0, left) / 30;
  const state = memGet('paid-empty') ? 'empty' : left <= reserve ? 'low' : today >= cap ? 'cap' : 'ok';
  if (state === 'low' || state === 'empty') await lowAlert(env, state, left);
  return { state, spent, today, budget, left, reserve, cap };
}

// تنبيه مرة في اليوم لكل حالة في سجل الاستخدام (يظهر في D1 وفي /health)
async function lowAlert(env, state, left) {
  const k = 'paidalert:' + state + ':' + utcDay();
  if (memGet(k)) return;
  memPut(k, 1, 3600);
  const r = await env.DB.prepare('INSERT OR IGNORE INTO counters (key, value, updated) VALUES (?, 1, ?)').bind(k, nowIso()).run();
  if (r.meta && r.meta.changes) await env.DB.prepare('INSERT INTO usage_log (at, uid, model, role, usd) VALUES (?, ?, ?, ?, ?)').bind(nowIso(), '-', 'PAID_' + state.toUpperCase(), 'top-up needed', left).run();
}

// طلب DeepSeek: الطلب بصيغة Gemini يتحول لصيغة OpenAI، والرد يرجع بصيغة Gemini زي باقي المحركات
export async function dsAsk(env, cfg, req, tier, t0) {
  const model = DS_MODELS[tier] || DS_MODELS.flash;
  const p = { json: true, vision: false, maxOut: cfg.MAX_OUTPUT_TOKENS };
  const left = Math.max(5000, t0 + cfg.TIMEOUT_MS + 15000 - Date.now());
  let status = 0, data = null;
  try {
    const r = await fetch((env.DEEPSEEK_BASE || 'https://api.deepseek.com') + '/chat/completions', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.DEEPSEEK_KEY },
      body: JSON.stringify(toOpenAI(req, p, model)), signal: AbortSignal.timeout(left)
    });
    status = r.status;
    try { data = await r.json(); } catch (e) { data = null; }
  } catch (e) { status = 0; }
  if (status === 200 && data) {
    const out = fromOpenAI(data);
    if (out.candidates[0].content.parts[0].text) return { ok: true, data: out, model, ...dsCost(model, data.usage) };
    return { ok: false, status: 502 };
  }
  // 402 = رصيد DeepSeek خلص فعلاً، 401 = المفتاح غلط: نوقف المدفوع 10 دقائق بدل ما نجرّب مع كل طلب
  if (status === 402 || status === 401) { memPut('paid-empty', 1, 600); await lowAlert(env, 'empty', 0); }
  return { ok: false, status };
}
