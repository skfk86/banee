// رموز Google من حساب خدمة (JWT موقّع بـ RS256 عبر WebCrypto)، لكل نطاق رمزه ويُحفظ ساعة تقريباً داخل العزلة
import { enc, sha256hex, memGet, memPut } from './util.js';

export const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlStr = (s) => b64url(enc.encode(s));

export function parseSA(raw) {
  let sa; try { sa = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return null; }
  return sa && sa.private_key && sa.client_email ? sa : null;
}
// حساب الخدمة الخاص بخادم بانِي (Google Play + Firebase)
export const serverSA = (env) => parseSA(env.GOOGLE_SA_JSON || env.PLAY_SA_JSON || '');

export async function googleToken(env, sa, scope) {
  if (!sa) return null;
  const ck = 'gt:' + (await sha256hex(sa.client_email + '|' + scope)).slice(0, 16);
  const cached = memGet(ck); if (cached) return cached;
  try {
    const pem = String(sa.private_key).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
    const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
    const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
    const now = Math.floor(Date.now() / 1000);
    const head = b64urlStr(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claim = b64urlStr(JSON.stringify({ iss: sa.client_email, scope, aud: env.OAUTH_TOKEN_URL, iat: now, exp: now + 3600 }));
    const sig = b64url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(head + '.' + claim)));
    const r = await fetch(env.OAUTH_TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + head + '.' + claim + '.' + sig });
    if (!r.ok) return null;
    const d = await r.json();
    if (d.access_token) memPut(ck, d.access_token, 3000);
    return d.access_token || null;
  } catch (e) { return null; }
}

export const SCOPE = {
  play: 'https://www.googleapis.com/auth/androidpublisher',
  fcm: 'https://www.googleapis.com/auth/firebase.messaging',
  firebase: 'https://www.googleapis.com/auth/cloud-platform'
};

// علامة الاشتراك في توكن Firebase (custom claim "plan"): قواعد Firestore تقرأها عشان المزامنة السحابية تكون للمشترك المؤكَّد بس.
// يحتاج حساب الخدمة دور «Firebase Authentication Admin» في مشروع Firebase. لو فشل ما بيوقف أي شيء: بنسجّل السبب وبس.
export async function setPlanClaim(env, uid, plan) {
  const sa = serverSA(env); if (!sa || !env.PROJECT_ID) return { ok: false, why: 'no_sa' };
  const tok = await googleToken(env, sa, SCOPE.firebase); if (!tok) return { ok: false, why: 'no_token' };
  const r = await fetch((env.IDT_BASE || 'https://identitytoolkit.googleapis.com') + '/v1/projects/' + env.PROJECT_ID + '/accounts:update', {
    method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'content-type': 'application/json' },
    body: JSON.stringify({ localId: uid, customAttributes: JSON.stringify({ plan: String(plan || 'free') }) })
  }).catch(() => null);
  return { ok: !!(r && r.status === 200), why: r ? 'http_' + r.status : 'net' };
}
