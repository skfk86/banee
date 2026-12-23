// جسر مع خادم Apps Script القديم أثناء الانتقال:
// - ينقل رصيد المستخدم (المستخدم، الإضافي، رقمه، الحظر) أول مرة يظهر فيها هنا
// - يعرف خطة المشترك من Apps Script (يتحقق من Google Play بصلاحيات صاحب السكربت) إلى أن يُضاف PLAY_SA_JSON
// - الشراء ومكافأة الإعلان يمران عبره (هو من يتحقق من Google Play ويمنع التكرار)، ثم تُضاف النقاط هنا
export async function legacyCall(env, req, body, timeoutMs = 25000) {
  if (!env.LEGACY_URL) return null;
  const payload = { ...body, idToken: req.idToken, planToken: req.planToken || '', planClaim: req.planClaim || '' };
  try {
    const r = await fetch(env.LEGACY_URL, { method: 'POST', body: JSON.stringify(payload), redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
    const t = await r.text();
    return JSON.parse(t);
  } catch (e) { return null; }
}

const PLAN_TTL = 6 * 3600e3, PLAN_STALE_OK = 3 * 864e5;

// خطة المستخدم من Apps Script، محفوظة 6 ساعات (وتُستعمل القديمة حتى 3 أيام لو تعطّل Apps Script)
export async function legacyPlan(env, req, uid, force) {
  const row = await env.DB.prepare('SELECT plan, why, at FROM legacy_plan WHERE uid = ?').bind(uid).first();
  if (row && !force && Date.now() - row.at < PLAN_TTL) return { plan: row.plan, why: row.why, credits: null };
  const r = await legacyCall(env, req, { op: 'balance', refresh: !!force });
  if (r && r.ok && r.credits && r.credits.plan) {
    await env.DB.prepare('INSERT INTO legacy_plan (uid, plan, why, at) VALUES (?, ?, ?, ?) ON CONFLICT(uid) DO UPDATE SET plan = excluded.plan, why = excluded.why, at = excluded.at')
      .bind(uid, r.credits.plan, String(r.credits.planWhy || ''), Date.now()).run();
    return { plan: r.credits.plan, why: String(r.credits.planWhy || ''), credits: r.credits };
  }
  if (row && Date.now() - row.at < PLAN_STALE_OK) return { plan: row.plan, why: row.why, credits: null };
  return null;
}
