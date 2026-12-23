// التحقق من اشتراك Google Play. في Apps Script كان بصلاحيات حساب المالك؛ هنا بحساب خدمة (سر PLAY_SA_JSON).
// بدون السر نتصرف كما لو أن Google رفض بصلاحيات (403)، فتنطبق فترة السماح نفسها الموجودة في Code.gs.
import { PLANS } from './config.js';
import { enc, sha256hex, md5hex, memGet, memPut, nowIso } from './util.js';

export function planByProduct(id) { for (const k in PLANS) if (PLANS[k].product === id) return k; return null; }

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlStr = (s) => b64url(enc.encode(s));

async function saToken(env) {
  const cached = memGet('sa:token'); if (cached) return cached;
  let sa; try { sa = JSON.parse(env.PLAY_SA_JSON || ''); } catch (e) { return null; }
  if (!sa || !sa.private_key || !sa.client_email) return null;
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const head = b64urlStr(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64urlStr(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: env.OAUTH_TOKEN_URL, iat: now, exp: now + 3600 }));
  const sig = b64url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(head + '.' + claim)));
  const r = await fetch(env.OAUTH_TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + head + '.' + claim + '.' + sig }).catch(() => null);
  if (!r || !r.ok) return null;
  const d = await r.json().catch(() => ({}));
  if (d.access_token) memPut('sa:token', d.access_token, 3000);
  return d.access_token || null;
}

async function playGet(env, path) {
  const tok = await saToken(env);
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
  let plan = { name: 'free', period: 'free', why: token ? 'unchecked' : 'no_token' };
  if (token) {
    const row = await env.DB.prepare('SELECT uid FROM token_owner WHERE token_hash = ?').bind(th).first();
    const owner = row && row.uid;
    if (owner && owner !== user.uid) plan.why = 'token_other_user';
    else {
      const { status, data: sub } = await playGet(env, 'purchases/subscriptionsv2/tokens/' + encodeURIComponent(token));
      plan.why = !sub ? 'play_api:' + status : !ACTIVE.test(sub.subscriptionState || '') ? 'state:' + sub.subscriptionState : 'ok';
      const active = sub && ACTIVE.test(sub.subscriptionState || '');
      const acct = sub && sub.externalAccountIdentifiers && sub.externalAccountIdentifiers.obfuscatedExternalAccountId;
      const acctOk = !acct || acct === user.uid || acct === md5hex(user.uid);
      if (active && !acctOk) plan.why = 'account_mismatch';
      if (active && acctOk) {
        const item = (sub.lineItems || [])[0] || {};
        const name = planByProduct(item.productId);
        if (!name) plan.why = 'unknown_product:' + item.productId;
        else {
          plan = { name, period: String(item.expiryTime || sub.latestOrderId || ''), why: 'ok' };
          if (!owner) await env.DB.prepare('INSERT OR IGNORE INTO token_owner (token_hash, uid, at) VALUES (?, ?, ?)').bind(th, user.uid, nowIso()).run();
        }
      }
    }
  }
  // فترة السماح (كما في Code.gs): عند خلل صلاحيات أو عطل عند Google فقط، ٣ أيام مرة واحدة لكل حساب
  const pl = Number(String(plan.why).split(':')[1] || 0);
  if (plan.name === 'free' && token && /^play_api/.test(plan.why) && (pl === 401 || pl === 403 || pl >= 500) && planByProduct(user.planClaim)) {
    const gk = 'grace:u:' + user.uid;
    await env.DB.prepare('INSERT OR IGNORE INTO counters (key, value, updated) VALUES (?, ?, ?)').bind(gk, Date.now(), nowIso()).run();
    const g = await env.DB.prepare('SELECT value FROM counters WHERE key = ?').bind(gk).first();
    if (g && Date.now() - g.value < 3 * 864e5) plan = { name: planByProduct(user.planClaim), period: 'grace', why: 'grace' };
  }
  memPut(ck, plan, /^play_api|unchecked|grace/.test(plan.why) ? 60 : 21600);
  return plan;
}
