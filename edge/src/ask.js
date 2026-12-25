// طلب Gemini بمفتاح الخادم: نفس askGemini في Code.gs (رصيد، سقف يومي، حدود الغش، موديل احتياطي، خصم حسب الاستهلاك)
import { PRICES, FALLBACK, MSG } from './config.js';
import { loadState, creditsView, counter, tickAbuse, charge } from './credits.js';
import { utcDay, nowIso } from './util.js';
import { routeAsk } from './providers.js';

const err = (code, message, extra) => ({ ok: false, error: { code, message }, ...(extra || {}) });

export async function ask(env, cfg, user, req, rawLen, t0) {
  const s = await loadState(env, cfg, user);
  if (s.blocked) return err('blocked', MSG.blocked);
  if (user.anon && s.plan === 'free' && !(s.bonus > 0)) return err('anon', MSG.anon, { credits: creditsView(cfg, s) });
  const day = utcDay();
  if (await counter(env, 'day:' + day) >= cfg.DAILY_CAP_USD) return err('daily_cap', MSG.busyFree);
  const v = creditsView(cfg, s);
  if (v.remaining <= 0) return err('no_credits', MSG.noCredits, { credits: v });
  if (s.plan === 'free' && !(s.bonus > 0)) {
    if (await counter(env, 'free:total') >= cfg.FREE_BUDGET_USD) return err('free_ended', MSG.freeEnded, { credits: v });
    if (await counter(env, 'freeday:' + day) >= cfg.FREE_DAILY_USD) return { ok: false, error: { code: 'free_day', message: MSG.busyFree, retryAt: Date.parse(day + 'T00:00:00Z') + 864e5 }, credits: v };
  }
  if (!(await tickAbuse(env, cfg, user, s))) return err('blocked', MSG.blocked);

  // حجم الطلب من طول النص الخام (بدون إعادة تحويل JSON: توفير معالجة)
  if (rawLen > cfg.MAX_INPUT_CHARS) return err('too_big', MSG.tooBig);
  // المجاني و«مفتاحك»: عدة مزوّدين مجانيين، اختيار المستخدم أولاً ثم انتقال تلقائي عند نفاد الحصة
  if ((s.plan === 'free' || s.plan === 'key') && !cfg.GEMINI_ONLY) {
    const r = await routeAsk(env, cfg, req, rawLen, t0);
    if (!r.ok) {
      if (r.code === 'free_day') return { ok: false, error: { code: 'free_day', message: MSG.busyFree, retryAt: r.retryAt || 0 } };
      if (r.code === 'too_big') return err('too_big', MSG.tooBig);
      if (r.code === 'timeout') return err('timeout', MSG.timeout);
      if (r.code === 'server') return err('server', MSG.server);
      return { ok: false, error: { code: 'busy', status: r.status || 503, message: MSG.busyNow } };
    }
    const u = r.data.usageMetadata || {}, p = PRICES[r.model] || PRICES[cfg.FREE_MODEL];
    const inT = u.promptTokenCount || 0, outT = (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0);
    const usd = (inT * p.in + outT * p.out) / 1e6;
    const s2 = await charge(env, cfg, user, s, r.provider.id + ':' + r.model, req.role, inT, outT, usd);
    return { ok: true, data: r.data, model: r.model, provider: r.provider.id, providerName: r.provider.name, fellBack: !!r.fellBack,
      cost: { points: Math.round(s2.pts), ms: Date.now() - t0 }, credits: creditsView(cfg, s2) };
  }
  if (!env.GEMINI_KEY) return err('server', MSG.server);
  let model = s.plan === 'free' || s.plan === 'key' ? cfg.FREE_MODEL : (PRICES[req.model] ? req.model : cfg.DEFAULT_MODEL);
  const gc = (req.generationConfig && typeof req.generationConfig === 'object') ? { ...req.generationConfig } : {};
  gc.maxOutputTokens = Math.min(Number(gc.maxOutputTokens) || cfg.MAX_OUTPUT_TOKENS, cfg.MAX_OUTPUT_TOKENS);
  const body = { contents: req.contents, generationConfig: gc };
  if (req.systemInstruction) body.systemInstruction = req.systemInstruction;
  const payload = JSON.stringify(body);

  // الموديلات التي انتهت حصتها اليومية تُتخطى حتى الغد
  const dayKey = day.replace(/-/g, '');
  const deadRows = await env.DB.prepare("SELECT key FROM counters WHERE key LIKE ?").bind('dead:' + dayKey + ':%').all();
  const dead = new Set((deadRows.results || []).map(r => r.key.split(':').slice(2).join(':')));
  const chain = [model].concat((FALLBACK[model] || []).filter(m => PRICES[m])).filter(m => !dead.has(m));
  if (!chain.length) return err('free_day', MSG.busyFree);

  let code = 0, data = {}, text = '';
  for (let i = 0; i < chain.length; i++) {
    model = chain[i];
    const left = cfg.TIMEOUT_MS + 20000 - (Date.now() - t0);
    let r;
    try {
      r = await fetch(env.GEMINI_BASE + '/v1beta/models/' + model + ':generateContent', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_KEY }, body: payload,
        signal: AbortSignal.timeout(Math.max(5000, left))
      });
    } catch (e) {
      if (Date.now() - t0 > cfg.TIMEOUT_MS || i === chain.length - 1) return err('timeout', MSG.timeout);
      continue;
    }
    code = r.status; text = await r.text();
    try { data = JSON.parse(text); } catch (e) { data = {}; }
    if (code === 429 && (/PerDay|per ?day/i.test(text) || !/PerMinute|per ?minute|retry in|retryDelay/i.test(text))) {
      await env.DB.prepare('INSERT OR IGNORE INTO counters (key, value, updated) VALUES (?, 1, ?)').bind('dead:' + dayKey + ':' + model, nowIso()).run();
      dead.add(model);
    }
    if (!(code === 503 || code === 429 || code === 500 || code === 404) || Date.now() - t0 > cfg.TIMEOUT_MS) break;
  }
  if (code !== 200) {
    if (code === 429 && chain.every(m => dead.has(m))) return err('free_day', MSG.busyFree);
    const busy = code === 429 || code === 503 || code === 500 || code === 404;
    return { ok: false, error: { code: busy ? 'busy' : 'gemini', status: code, message: (data.error && data.error.message) || 'خطأ من Gemini' }, model };
  }
  const u = data.usageMetadata || {}, p = PRICES[model];
  const inT = u.promptTokenCount || 0, outT = (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0);
  const usd = (inT * p.in + outT * p.out) / 1e6;
  const s2 = await charge(env, cfg, user, s, model, req.role, inT, outT, usd);
  return { ok: true, data, model, cost: { points: Math.round(s2.pts), ms: Date.now() - t0 }, credits: creditsView(cfg, s2) };
}
