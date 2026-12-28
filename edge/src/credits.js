// الرصيد: نفس منطق loadState / creditsView / chargeAndReturn في Code.gs، لكن على D1 بعبارات ذرّية بدل القفل
import { PLANS } from './config.js';
import { userPlan } from './play.js';
import { utcDay, nowIso, memGet, memPut } from './util.js';
import { legacyPlan } from './legacy.js';
import { serverSA, setPlanClaim } from './google.js';
import { refQualify, yearlyWelcome } from './referrals.js';

// نافذة تجديد نقاط المجاني: كل ٤ ساعات بتوقيت UTC+3 (مطابقة لـ freeWindow في Code.gs)
export function freeWindow(cfg, d = new Date()) {
  const x = new Date(d.getTime() + 3 * 3600000);
  return 'h' + x.toISOString().slice(0, 10) + '-' + Math.floor(x.getUTCHours() / cfg.FREE_REFILL_HOURS);
}
export function nextRefill(cfg) {
  const x = new Date(Date.now() + 3 * 3600000), h = (Math.floor(x.getUTCHours() / cfg.FREE_REFILL_HOURS) + 1) * cfg.FREE_REFILL_HOURS;
  x.setUTCHours(h, 0, 0, 0); return x.getTime() - 3 * 3600000;
}
// مدفوع = باقات Starter و Pro و Business (المجاني و«مفتاحك» بيتجددوا كل ٤ ساعات)
export const isPaid = name => !!name && name !== 'free' && name !== 'key';
export function planPoints(cfg, s) {
  // المجاني: الرصيد مشترك بين كل الحسابات على نفس الجوال (devOthers = اللي صرفته الحسابات التانية في نفس الفترة)
  if (s.plan === 'free') return Math.max(0, cfg.FREE_DAY_POINTS - Math.round(s.devOthers || 0));
  if (s.plan === 'key') return Math.max(cfg.FREE_DAY_POINTS, PLANS.key.points);
  // مع DeepSeek: نقاط بقيمة 35% من صافي الاشتراك، عشان كل مشترك يغطي تكلفته ويفضل ربح
  return cfg.PAID_ON && cfg.PAID_POINTS && cfg.PAID_POINTS[s.plan] ? cfg.PAID_POINTS[s.plan] : PLANS[s.plan].points;
}

export async function loadState(env, cfg, user) {
  let s = await env.DB.prepare('SELECT * FROM users WHERE uid = ?').bind(user.uid).first();
  let plan = null, seed = null;
  // أول مرة يظهر المستخدم هنا نأخذ رصيده من Apps Script (المستخدم، الإضافي ومنه النقاط المشتراة، رقمه، الحظر)، حتى مع وجود حساب الخدمة.
  // الخطة من Apps Script فقط بلا حساب خدمة؛ معه نتحقق من Google Play هنا مباشرة.
  const sa = serverSA(env);
  if (env.LEGACY_URL && user.idToken && (!sa || !s)) {
    const lp = await legacyPlan(env, user, user.uid, user.refresh || !s);
    if (lp) {
      if (!sa) plan = { name: PLANS[lp.plan] ? lp.plan : 'free', why: 'legacy:' + (lp.why || 'ok') };
      if (!s && lp.credits) seed = lp.credits;
    }
  }
  if (!plan) plan = await userPlan(env, user);
  if (plan.name === 'free' || plan.name === 'key') plan = { ...plan, period: freeWindow(cfg) };
  else if (!plan.period) plan.period = 'p:' + plan.name + ':' + new Date().toISOString().slice(0, 7);
  // السنوي يتجدد رصيده كل شهر (لا مرة في السنة)
  else if (plan.yearly) plan.period = 'y:' + plan.period + ':' + new Date().toISOString().slice(0, 7);
  // فترة السماح (Google ما ردّت): نفس الخطة والفترة المؤكدتين المحفوظتين، لا الخطة اللي الجهاز بيدّعيها، ولا تصفير للاستهلاك
  if (plan.why === 'grace') plan = s && isPaid(s.plan) ? { ...plan, name: s.plan, period: s.period } : { name: 'free', period: freeWindow(cfg), why: 'grace_none' };
  let fresh = false;
  if (!s) {
    fresh = true;
    s = await env.DB.prepare(`INSERT INTO users (uid, email, no, joined, plan, period, used, bonus, blocked, block_reason)
        VALUES (?1, ?2, COALESCE(?3, (SELECT COALESCE(MAX(no), 0) + 1 FROM users)), ?4, ?5, ?6, ?7, ?8, ?9, ?10)
        ON CONFLICT(uid) DO UPDATE SET email = excluded.email RETURNING *`)
      .bind(user.uid, user.email, seed && seed.no ? seed.no : null, nowIso(), plan.name, plan.period,
        seed ? Number(seed.used) || 0 : 0, seed ? Number(seed.bonus) || 0 : 0, seed && seed.blocked ? 1 : 0, seed && seed.blocked ? 'legacy' : '').first();
  }
  const changed = s.period !== plan.period || s.plan !== plan.name;
  if (changed) {
    // تجديد الفترة = رصيد جديد (الشرط على الفترة القديمة يمنع تصفير مزدوج من طلبين متزامنين).
    // التبديل بين المجاني والمدفوع (طلب بلا رمز اشتراك مثلاً) ما بيصفّر: استهلاك النوع التاني محفوظ في alt ويرجع لو رجعت فترته
    const swap = isPaid(s.plan) !== isPaid(plan.name);
    const r = swap
      ? await env.DB.prepare(`UPDATE users SET used = CASE WHEN alt_period = ?1 THEN alt_used ELSE 0 END, alt_period = period, alt_used = used,
          period = ?1, plan = ?2 WHERE uid = ?3 AND period = ?4 RETURNING *`).bind(plan.period, plan.name, user.uid, s.period).first()
      : await env.DB.prepare('UPDATE users SET used = CASE WHEN period = ? THEN used ELSE 0 END, period = ?, plan = ? WHERE uid = ? RETURNING *')
        .bind(plan.period, plan.period, plan.name, user.uid).first();
    s = r || await env.DB.prepare('SELECT * FROM users WHERE uid = ?').bind(user.uid).first();
  }
  // اشتراك مدفوع مؤكَّد من Google Play (عند بدء الاشتراك أو تجديد الفترة): يؤهّل دعوة المستخدم إن وُجدت، وهدية السنوي مرة واحدة
  if ((changed || fresh) && plan.why === 'ok' && plan.name !== 'free') {
    await refQualify(env, cfg, user, plan);
    if (plan.yearly) { const b = await yearlyWelcome(env, cfg, user, plan); if (b) s = { ...s, bonus: b.bonus }; }
  }
  // علامة الخطة في توكن Firebase: لو التوكن اللي جانا فيه خطة غير اللي أكدناها، نحدّثها (التطبيق بيجدد توكنه بعدها).
  // grace/unchecked ما بنغيّر بيهم العلامة، عشان عطل مؤقت عند Google ما يقفل مزامنة مشترك حقيقي
  const want = plan.name === 'free' || plan.why === 'ok' ? plan.name : null;
  if (want && user.idToken && (user.claimPlan || 'free') !== want && !memGet('claim:' + user.uid + ':' + want)) {
    memPut('claim:' + user.uid + ':' + want, 1, 3600);
    const c = await setPlanClaim(env, user.uid, want).catch(() => ({ ok: false, why: 'err' }));
    if (!c.ok && c.why !== 'no_sa') await env.DB.prepare('INSERT INTO usage_log (at, uid, model, role) VALUES (?, ?, ?, ?)').bind(nowIso(), user.uid, 'CLAIM_FAIL', String(c.why).slice(0, 40)).run().catch(() => {});
  }
  s.plan = plan.name; s.planWhy = plan.why || ''; s.planUntil = plan.until || 0; s.planRenew = plan.renew !== false;
  s.devOthers = 0; s.needVerify = plan.name === 'free' && !!user.unverified; s.anon = !!user.anon;
  if (plan.name === 'free') {
    // رصيد المجاني على أول جوال اتسجّل للحساب: تغيير بصمة الجوال (أو حذفها) ما بيفتح رصيد جديد.
    // طلب بلا بصمة (نسخ قديمة) بيتجمّع حسب عنوان الشبكة بدل ما يفلت من الحد
    const dev = user.device || user.ipDev || '';
    if (dev && !s.device) { await env.DB.prepare("UPDATE users SET device = ? WHERE uid = ? AND device = ''").bind(dev, user.uid).run(); s.device = dev; }
    user.device = s.device || dev;
  }
  if (plan.name === 'free' && user.device) {
    const dv = await counter(env, 'fd:' + user.device + ':' + s.period);
    s.devOthers = Math.max(0, dv - (s.used || 0));
  }
  s.cycle = plan.name === 'free' ? '' : plan.yearly ? 'year' : 'month';
  s.founder = s.no <= cfg.FOUNDERS;
  return s;
}

// نقاط أضافها Apps Script (شراء أو إعلان) تُضاف هنا، مع مسح أي تجاوز بسيط كما في clearDebt
export async function addBonus(env, cfg, user, s, pts) {
  const cap = planPoints(cfg, s) + (s.bonus || 0);
  const r = await env.DB.prepare('UPDATE users SET used = min(used, ?), bonus = bonus + ? WHERE uid = ? RETURNING *').bind(cap, pts, user.uid).first();
  return { ...s, ...r, plan: s.plan, planWhy: s.planWhy, founder: s.founder, devOthers: s.devOthers, needVerify: s.needVerify };
}

export function creditsView(cfg, s) {
  const allow = planPoints(cfg, s), today = utcDay();
  return {
    planWhy: s.planWhy || '', adsLeft: s.plan === 'free' && !s.anon && !s.needVerify ? Math.max(0, cfg.AD_PER_DAY - (s.ad_day === today ? s.ad_n || 0 : 0)) : 0, adPoints: cfg.AD_POINTS,
    needVerify: !!s.needVerify, anon: !!s.anon, shared: (s.devOthers || 0) > 0,
    plan: s.plan, cycle: s.cycle || '', founder: !!s.founder, no: s.no || 0, allowance: allow, used: Math.round(s.used), bonus: Math.round(s.bonus || 0),
    remaining: Math.max(0, Math.round(allow - s.used + (s.bonus || 0))), until: s.planUntil || 0, renew: s.planRenew !== false, blocked: !!s.blocked, refillAt: s.plan === 'free' ? nextRefill(cfg) : 0, at: Date.now()
  };
}

export async function counter(env, key) {
  const r = await env.DB.prepare('SELECT value FROM counters WHERE key = ?').bind(key).first();
  return r ? Number(r.value) : 0;
}

// حدود الغش: عدّاد الدقيقة والساعة في عبارة واحدة (SQLite يقرأ القيم القديمة في كل تعبيرات SET)
export async function tickAbuse(env, cfg, user, s) {
  const iso = nowIso(), mk = iso.slice(0, 16), hk = iso.slice(0, 13);
  const r = await env.DB.prepare('UPDATE users SET mc = CASE WHEN mk = ? THEN mc + 1 ELSE 1 END, mk = ?, hc = CASE WHEN hk = ? THEN hc + 1 ELSE 1 END, hk = ? WHERE uid = ? RETURNING mc, hc, used')
    .bind(mk, mk, hk, hk, user.uid).first();
  if (r.mc > cfg.ABUSE.perMinute || r.hc > cfg.ABUSE.perHour || r.used > cfg.ABUSE.monthPoints) {
    const why = 'min=' + r.mc + ' hour=' + r.hc + ' used=' + Math.round(r.used);
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET blocked = 1, blocked_at = ?, block_reason = ? WHERE uid = ?').bind(iso, why, user.uid),
      env.DB.prepare('INSERT INTO usage_log (at, uid, model, role) VALUES (?, ?, ?, ?)').bind(iso, user.uid, 'BLOCKED', why)
    ]);
    return false;
  }
  return true;
}

// الخصم بعد الرد: من رصيد الخطة أولاً ثم من الرصيد الإضافي (bonus)، في عبارة واحدة
export async function charge(env, cfg, user, s, model, role, inT, outT, usd, paidUsd) {
  const pts = usd / cfg.POINT_USD, allow = planPoints(cfg, s), iso = nowIso(), day = utcDay();
  const stmts = [
    env.DB.prepare(`UPDATE users SET
        used = used + min(?1, max(0, ?2 - used)),
        bonus = max(0, bonus - max(0, ?1 - max(0, ?2 - used))),
        total = total + 1, email = ?3, last = ?4
      WHERE uid = ?5 RETURNING *`).bind(pts, allow, user.email, iso, user.uid),
    env.DB.prepare('INSERT INTO counters (key, value, updated) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = value + excluded.value, updated = excluded.updated').bind('day:' + day, usd, iso),
    env.DB.prepare('INSERT INTO usage_log (at, uid, model, role, in_t, out_t, usd) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(iso, user.uid, model, String(role || '').slice(0, 40), inT, outT, usd)
  ];
  // صرف حقيقي من رصيد DeepSeek: عدّاد كلي وعدّاد يومي للسقف والاحتياطي
  if (paidUsd > 0) {
    const up = 'INSERT INTO counters (key, value, updated) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = value + excluded.value, updated = excluded.updated';
    stmts.push(env.DB.prepare(up).bind('paid:total', paidUsd, iso), env.DB.prepare(up).bind('paidday:' + day, paidUsd, iso));
  }
  const fromPlan = Math.min(pts, Math.max(0, allow - s.used));
  // نقاط الإعلانات والهدايا عند المجاني تكلفة على بانِي زي نقاطه المجانية، فتُحسب في ميزانية المجاني (المشتراة لا)
  const freePts = fromPlan + (s.bought ? 0 : pts - fromPlan);
  if (s.plan === 'free' && freePts > 0 && pts > 0) {
    const freeUsd = usd * freePts / pts;
    const up = 'INSERT INTO counters (key, value, updated) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = value + excluded.value, updated = excluded.updated';
    stmts.push(env.DB.prepare(up).bind('free:total', freeUsd, iso), env.DB.prepare(up).bind('freeday:' + day, freeUsd, iso));
    if (user.device) stmts.push(env.DB.prepare(up).bind('fd:' + user.device + ':' + s.period, fromPlan, iso));
  }
  const res = await env.DB.batch(stmts);
  const row = res[0].results[0];
  return { ...s, ...row, plan: s.plan, planWhy: s.planWhy, founder: s.founder, devOthers: s.devOthers, needVerify: s.needVerify, pts };
}
