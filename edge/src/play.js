// التحقق من اشتراك Google Play. في Apps Script كان بصلاحيات حساب المالك؛ هنا بحساب خدمة (سر GOOGLE_SA_JSON).
// بدون السر نتصرف كما لو أن Google رفض بصلاحيات (403)، فتنطبق فترة السماح نفسها الموجودة في Code.gs.
import { PLANS, YEARLY_BASE } from './config.js';
import { sha256hex, md5hex, memGet, memPut, nowIso } from './util.js';
import { googleToken, serverSA, SCOPE } from './google.js';

export function planByProduct(id) { for (const k in PLANS) if (PLANS[k].product === id) return k; return null; }

export async function playGet(env, path) {
  const tok = await googleToken(env, serverSA(env), SCOPE.play);
  if (!tok) return { status: 403, data: null };
  const r = await fetch(env.PLAY_BASE + '/androidpublisher/v3/applications/' + env.PACKAGE_NAME + '/' + path, { headers: { Authorization: 'Bearer ' + tok } }).catch(() => null);
  if (!r) return { status: 503, data: null };
  return { status: r.status, data: r.status === 200 ? await r.json().catch(() => null) : null };
}

const ACTIVE = /SUBSCRIPTION_STATE_(ACTIVE|IN_GRACE_PERIOD)/;

export async function userPlan(env, user) {
  const token = user.planToken || '';
  const th = token ? (await sha256hex(token)) : '';
  const ck = 'plan:' + user.uid + ':' + (th ? th.slice(0, 12) : '-');
  const hit = !user.refresh && memGet(ck); if (hit) return { ...hit };
  let plan = { name: 'free', period: 'free', why: token ? 'unchecked' : 'no_token' }, owner = null;
  if (token) {
    const row = await env.DB.prepare('SELECT uid FROM token_owner WHERE token_hash = ?').bind(th).first();
    owner = row && row.uid;
    if (owner && owner !== user.uid) plan.why = 'token_other_user';
    else {
      const { status, data: sub } = await playGet(env, 'purchases/subscriptionsv2/tokens/' + encodeURIComponent(token));
      // الملغي بيفضل مدفوع لحد تاريخ انتهائه (Google بتعتبره ساري لحد expiryTime)، فما نقفل مزاياه يوم الإلغاء
      const li0 = (sub && sub.lineItems || [])[0] || {};
      const cancelledPaid = !!sub && /SUBSCRIPTION_STATE_CANCELED/.test(sub.subscriptionState || '') && Date.parse(li0.expiryTime || '') > Date.now();
      const active = !!sub && (ACTIVE.test(sub.subscriptionState || '') || cancelledPaid);
      plan.why = !sub ? 'play_api:' + status : !active ? 'state:' + sub.subscriptionState : 'ok';
      const acct = sub && sub.externalAccountIdentifiers && sub.externalAccountIdentifiers.obfuscatedExternalAccountId;
      const acctOk = !acct || acct === user.uid || acct === md5hex(user.uid);
      if (active && !acctOk) plan.why = 'account_mismatch';
      if (active && acctOk) {
        const item = (sub.lineItems || [])[0] || {};
        const name = planByProduct(item.productId);
        if (!name) plan.why = 'unknown_product:' + item.productId;
        else {
          // الخطة السنوية: من معرّف الخطة الأساسية، أو احتياطاً لو بقي على التجديد أكثر من ٤٥ يوماً
          const base = (item.offerDetails && item.offerDetails.basePlanId) || '';
          const left = Date.parse(item.expiryTime || '') - Date.now();
          const yearly = YEARLY_BASE.test(base) || left > 45 * 864e5;
          plan = { name, period: String(item.expiryTime || sub.latestOrderId || ''), why: 'ok', yearly, base, test: !!sub.testPurchase, th,
            until: Date.parse(item.expiryTime || '') || 0, renew: !cancelledPaid && !(item.autoRenewingPlan && item.autoRenewingPlan.autoRenewEnabled === false) };
          if (!owner) {
            // حسابين بنفس الرمز في نفس اللحظة: الأول بس بياخده
            await env.DB.prepare('INSERT OR IGNORE INTO token_owner (token_hash, uid, at) VALUES (?, ?, ?)').bind(th, user.uid, nowIso()).run();
            const w = await env.DB.prepare('SELECT uid FROM token_owner WHERE token_hash = ?').bind(th).first();
            owner = w && w.uid;
            if (owner !== user.uid) plan = { name: 'free', period: 'free', why: 'token_other_user' };
          }
        }
      }
    }
  }
  // فترة السماح (كما في Code.gs): عند خلل صلاحيات أو عطل عند Google فقط، ٣ أيام مرة واحدة لكل حساب
  const pl = Number(String(plan.why).split(':')[1] || 0);
  // بس لرمز اتأكد قبل كده لنفس الحساب (رمز عشوائي ما بياخد سماح)، والخطة نفسها من آخر خطة مؤكدة في loadState
  if (plan.name === 'free' && token && owner === user.uid && /^play_api/.test(plan.why) && (pl === 401 || pl === 403 || pl >= 500) && planByProduct(user.planClaim)) {
    const gk = 'grace:u:' + user.uid;
    await env.DB.prepare('INSERT OR IGNORE INTO counters (key, value, updated) VALUES (?, ?, ?)').bind(gk, Date.now(), nowIso()).run();
    const g = await env.DB.prepare('SELECT value FROM counters WHERE key = ?').bind(gk).first();
    if (g && Date.now() - g.value < 3 * 864e5) plan = { name: planByProduct(user.planClaim), period: 'grace', why: 'grace' };
  }
  // اشتراك أرسله الجهاز ولم يُفعَّل: نسجّل السبب (مرة لكل فحص فعلي، الفحوص محفوظة مؤقتاً) لنعرف لماذا يراه الخادم مجانياً
  if (token && plan.why !== 'ok') await env.DB.prepare('INSERT INTO usage_log (at, uid, model, role) VALUES (?, ?, ?, ?)').bind(nowIso(), user.uid, 'PLAN_CHECK', String(plan.why).slice(0, 40)).run().catch(() => {});
  memPut(ck, plan, /^play_api|unchecked|grace/.test(plan.why) ? 60 : 21600);
  return plan;
}
