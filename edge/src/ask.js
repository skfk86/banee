// طلب Gemini بمفتاح الخادم: نفس askGemini في Code.gs (رصيد، سقف يومي، حدود الغش، موديل احتياطي، خصم حسب الاستهلاك)
import { PRICES, FALLBACK, MSG } from './config.js';
import { loadState, creditsView, counter, tickAbuse, charge } from './credits.js';
import { utcDay, nowIso } from './util.js';
import { routeAsk, hasImages } from './providers.js';
import { paidState, dsAsk } from './paid.js';

const err = (code, message, extra) => ({ ok: false, error: { code, message }, ...(extra || {}) });

// النقاط المشتراة بس (لا نقاط الإعلانات ولا الهدايا) بتعدّي حواجز المجاني: الحساب المجهول، تأكيد البريد، وميزانية المجاني
export const boughtBonus = s => !!s.bought && s.bonus > 0;
// حواجز كل طلب ذكاء من رصيد المستخدم (البناء، والمعاينة داخل التطبيق، والبناء في السحابة): null = مسموح
export async function gate(env, cfg, user, s) {
  // إيقاف بسبب كثرة الطلبات في الدقيقة أو الساعة بيرفع براهو بعد ساعة (إيقاف الاستهلاك الشهري أو اليدوي بيفضل)
  if (s.blocked && /^min=\d+ hour=\d+ used=(\d+)/.test(s.block_reason || '') && +RegExp.$1 <= cfg.ABUSE.monthPoints
      && Date.now() - Date.parse(s.blocked_at || 0) > 3600e3 && (s.used || 0) <= cfg.ABUSE.monthPoints) {
    await env.DB.prepare("UPDATE users SET blocked = 0, block_reason = 'auto_unblock', mc = 0, hc = 0 WHERE uid = ? AND blocked = 1").bind(user.uid).run();
    s.blocked = 0;
  }
  if (s.blocked) return err('blocked', MSG.blocked);
  if (user.anon && s.plan === 'free' && !boughtBonus(s)) return err('anon', MSG.anon, { credits: creditsView(cfg, s) });
  if (s.needVerify && !boughtBonus(s)) return err('verify_email', MSG.verifyEmail, { credits: creditsView(cfg, s) });
  const day = utcDay();
  if (await counter(env, 'day:' + day) >= cfg.DAILY_CAP_USD) return err('daily_cap', MSG.busyFree);
  if (s.plan === 'free' && !boughtBonus(s)) {
    if (await counter(env, 'free:total') >= cfg.FREE_BUDGET_USD) return err('free_ended', MSG.freeEnded, { credits: creditsView(cfg, s) });
    if (await counter(env, 'freeday:' + day) >= cfg.FREE_DAILY_USD) return { ok: false, error: { code: 'free_day', message: MSG.busyFree, retryAt: Date.parse(day + 'T00:00:00Z') + 864e5 }, credits: creditsView(cfg, s) };
  }
  return null;
}

// قفل طلب واحد للمستخدم لما رصيده قليل: الفحص قبل استدعاء المزوّد والخصم بعده، فـ٤٠ طلب متزامن بنقطة وحدة كانت كلها بتعدّي
// والزيادة بتتعفى. الطلب التاني بيستنى الأول يخلص (ما بيفشل) ثم بيشوف الرصيد بعد الخصم. القفل بينتهي براهو بعد دقيقتين لو الطلب مات
const LOCK_TTL = 120000;
async function lockOne(env, uid) {
  for (let i = 0; i < 45; i++) {
    const now = Date.now();
    const r = await env.DB.prepare("INSERT INTO counters (key, value, updated) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated = excluded.updated WHERE counters.value < ?4 RETURNING value")
      .bind('lock:' + uid, now, new Date(now).toISOString(), now - LOCK_TTL).first();
    if (r) return now;
    await new Promise(x => setTimeout(x, 1000));
  }
  return 0;
}
const unlockOne = (env, uid, at) => env.DB.prepare('DELETE FROM counters WHERE key = ? AND value = ?').bind('lock:' + uid, at).run().catch(() => {});

export async function ask(env, cfg, user, req, rawLen, t0) {
  let s = await loadState(env, cfg, user);
  const g = await gate(env, cfg, user, s);
  if (g) return g;
  if (creditsView(cfg, s).remaining >= (cfg.LOCK_BELOW || 40)) return askRun(env, cfg, user, req, rawLen, t0, s);
  const at = await lockOne(env, user.uid);
  if (!at) return err('busy', 'طلب سابق ما زال قيد التنفيذ، حاول بعد قليل', { credits: creditsView(cfg, s) });
  try { s = await loadState(env, cfg, user); return await askRun(env, cfg, user, req, rawLen, t0, s); }
  finally { await unlockOne(env, user.uid, at); }
}

async function askRun(env, cfg, user, req, rawLen, t0, s) {
  // المشتركين مع DeepSeek: مسار خاص، وما بيقيف حتى لو نقاطهم خلصت (بيكمّلوا بالمجاني)
  if (cfg.PAID_ON && s.plan !== 'free' && s.plan !== 'key') return paidRoute(env, cfg, user, s, req, rawLen, t0);
  const v = creditsView(cfg, s), day = utcDay();
  if (v.remaining <= 0) return err('no_credits', MSG.noCredits, { credits: v });
  if (!(await tickAbuse(env, cfg, user, s))) return err('blocked', MSG.blocked);

  // حجم الطلب من طول النص الخام (بدون إعادة تحويل JSON: توفير معالجة)
  if (rawLen > cfg.MAX_INPUT_CHARS) return err('too_big', MSG.tooBig);
  // المجاني و«مفتاحك»: عدة مزوّدين مجانيين، اختيار المستخدم أولاً ثم انتقال تلقائي عند نفاد الحصة
  // باقات Starter و Pro و Business قبل تفعيل DeepSeek: نفس المحركات المجانية المتعددة بنقاطهم الأكبر (بدل Gemini واحد بلا بدائل)
  if ((s.plan === 'free' || s.plan === 'key' || !cfg.PAID_ON) && !cfg.GEMINI_ONLY) return freeRoute(env, cfg, user, s, req, rawLen, t0, false);
  if (!env.GEMINI_KEY) return err('server', MSG.server);
  let model = s.plan === 'free' || s.plan === 'key' ? cfg.FREE_MODEL : (PRICES[req.model] ? req.model : cfg.DEFAULT_MODEL);
  const gc = (req.generationConfig && typeof req.generationConfig === 'object') ? { ...req.generationConfig } : {};
  gc.maxOutputTokens = Math.min(Number(gc.maxOutputTokens) || cfg.MAX_OUTPUT_TOKENS, cfg.MAX_OUTPUT_TOKENS);
  const body = { contents: req.contents, generationConfig: gc };
  if (req.systemInstruction) body.systemInstruction = req.systemInstruction;
  const payload = JSON.stringify(body);

  // الموديلات التي انتهت حصتها اليومية تُتخطى حتى الغد
  const dayKey = day.replace(/-/g, '');
  // نطاق بدل LIKE: LIKE ما بيستعمل فهرس المفتاح فبيمسح الجدول كله
  const deadRows = await env.DB.prepare("SELECT key FROM counters WHERE key >= ? AND key < ?").bind('dead:' + dayKey + ':', 'dead:' + dayKey + ';').all();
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
    // رسالة Gemini الخام ممكن فيها رقم المشروع وتفاصيل الحصة، فما بتوصل للمستخدم
    if (!busy) console.error('gemini', code, String((data.error && data.error.message) || '').slice(0, 300));
    return { ok: false, error: { code: busy ? 'busy' : 'gemini', status: code, message: busy ? MSG.busyNow : 'خطأ مؤقت من محرك الذكاء، أعد المحاولة' }, model };
  }
  const u = data.usageMetadata || {}, p = PRICES[model];
  const inT = u.promptTokenCount || 0, outT = (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0);
  const usd = (inT * p.in + outT * p.out) / 1e6;
  const s2 = await charge(env, cfg, user, s, model, req.role, inT, outT, usd);
  return { ok: true, data, model, cost: { points: Math.round(s2.pts), ms: Date.now() - t0 }, credits: creditsView(cfg, s2) };
}

// المحركات المجانية (المجاني و«مفتاحك»، والمشترك لما المدفوع ما متاح). noCharge: المشترك ما بيدفع نقاط على المجاني
async function freeRoute(env, cfg, user, s, req, rawLen, t0, noCharge, extra) {
  const r = await routeAsk(env, cfg, req, rawLen, t0);
  if (!r.ok) {
    if (r.code === 'free_day') return { ok: false, error: { code: 'free_day', message: MSG.busyFree, retryAt: r.retryAt || 0 }, ...(extra || {}) };
    if (r.code === 'too_big') return err('too_big', MSG.tooBig);
    if (r.code === 'timeout') return err('timeout', MSG.timeout);
    if (r.code === 'server') return err('server', MSG.server);
    // «مشغول» السريع ما بيتحسب في حد الغش: غير كده إعادة المحاولة وقت الزحمة كانت بتوقف حساب سليم
    await env.DB.prepare('UPDATE users SET mc = max(0, mc - 1), hc = max(0, hc - 1) WHERE uid = ?').bind(user.uid).run().catch(() => {});
    return { ok: false, error: { code: 'busy', status: r.status || 503, message: MSG.busyNow, retryAfter: 20 } };
  }
  const u = r.data.usageMetadata || {}, p = PRICES[r.model] || PRICES[cfg.FREE_MODEL];
  const inT = u.promptTokenCount || 0, outT = (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0);
  const usd = noCharge ? 0 : (inT * p.in + outT * p.out) / 1e6;
  const s2 = await charge(env, cfg, user, s, r.provider.id + ':' + r.model, req.role, inT, outT, usd);
  return { ok: true, data: r.data, model: r.model, provider: r.provider.id, providerName: r.provider.name, fellBack: !!r.fellBack,
    cost: { points: Math.round(s2.pts), ms: Date.now() - t0 }, credits: creditsView(cfg, s2), ...(extra || {}) };
}

// المشترك: DeepSeek بنقاطه، وأي حماية تمنع (نقاطه خلصت، سقف اليوم، الاحتياطي، صورة، خطأ) يكمّل بالمجاني بلا خصم
async function paidRoute(env, cfg, user, s, req, rawLen, t0) {
  if (!(await tickAbuse(env, cfg, user, s))) return err('blocked', MSG.blocked);
  if (rawLen > cfg.MAX_INPUT_CHARS) return err('too_big', MSG.tooBig);
  const tier = req.tier === 'pro' ? 'pro' : 'flash';
  const v = creditsView(cfg, s), ps = await paidState(env, cfg);
  let why = v.remaining <= 0 ? 'points' : ps.state !== 'ok' ? ps.state : hasImages(req) ? 'images' : '';
  if (!why) {
    const r = await dsAsk(env, cfg, req, tier, t0);
    if (r.ok) {
      const s2 = await charge(env, cfg, user, s, 'deepseek:' + r.model, req.role, r.inT, r.outT, r.usd, r.usd);
      return { ok: true, data: r.data, model: r.model, provider: 'deepseek', providerName: tier === 'pro' ? 'DeepSeek Pro' : 'DeepSeek', tier, fellBack: false,
        cost: { points: Math.round(s2.pts), ms: Date.now() - t0 }, credits: creditsView(cfg, s2) };
    }
    if (r.status === 0 && Date.now() - t0 > cfg.TIMEOUT_MS) return err('timeout', MSG.timeout);
    why = 'error';
  }
  // الصور ما بتعتبر رجوع: DeepSeek ما بيقرأ الصور، فبتمشي لـ Gemini عادي
  return freeRoute(env, cfg, user, s, req, rawLen, t0, true, why === 'images' ? null : { paidFallback: why });
}
