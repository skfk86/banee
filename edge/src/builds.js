// ملفات البناء (APK و AAB وملف التوقيع المشفّر) في R2 خاص بدل إصدارات المستودع العام.
// يعمل لما يكون عندنا ربط R2 اسمه BUILDS وسر DL_SIGN_KEY. بدونهم كل شيء يرجع لإصدارات GitHub كما كان.
// التنزيل بروابط موقّعة تنتهي بعد ٢٤ ساعة: /dl/apk-<id>/<file>?e=<انتهاء>&s=<توقيع>
import { enc } from './util.js';

const FILES = ['app.apk', 'app.aab', 'keybox.enc'];
export const r2On = (env) => !!(env.BUILDS && env.DL_SIGN_KEY);

async function hmac(env, msg) {
  const key = await crypto.subtle.importKey('raw', enc.encode(String(env.DL_SIGN_KEY)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
  let s = ''; for (const b of sig) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function signedUrl(env, id, file, ttlSec = 86400) {
  const path = '/dl/apk-' + id + '/' + file, e = Math.floor(Date.now() / 1000) + ttlSec;
  return String(env.SELF_URL || '').replace(/\/+$/, '') + path + '?e=' + e + '&s=' + (await hmac(env, path + '|' + e));
}
// ملفات بناء موجودة في R2 لهذا المعرّف: { 'app.apk': url, ... } أو null
export async function r2Files(env, id) {
  if (!r2On(env)) return null;
  const out = {};
  for (const f of FILES) { const h = await env.BUILDS.head('apk-' + id + '/' + f); if (h) out[f] = await signedUrl(env, id, f); }
  // ملف APK بيترفع آخر حاجة (بعد ملف التوقيع وAAB): وجوده يعني البناء كمل كله
  return out['app.apk'] ? out : null;
}
// ملف الحالة اللي بيكتبه سير البناء في آخره دايماً (نجح أو فشل): { state: 'ready'|'failed', why, warn: [] } أو null
export async function r2Status(env, id) {
  if (!r2On(env)) return null;
  const o = await env.BUILDS.get('apk-' + id + '/status.json');
  if (!o) return null;
  try { const j = JSON.parse(await o.text()); return j && (j.state === 'ready' || j.state === 'failed') ? j : null; } catch (e) { return null; }
}
export async function r2Bytes(env, id, file) {
  if (!r2On(env)) return null;
  const o = await env.BUILDS.get('apk-' + id + '/' + file);
  return o ? new Uint8Array(await o.arrayBuffer()) : null;
}
// GET /dl/...: يتحقق من التوقيع والانتهاء ثم يرسل الملف
export async function serveDownload(env, url) {
  const m = /^\/dl\/(apk-[a-zA-Z0-9]{20})\/(app\.apk|app\.aab|keybox\.enc)$/.exec(url.pathname);
  if (!m || !r2On(env)) return new Response('not found', { status: 404 });
  const e = Number(url.searchParams.get('e') || 0), s = url.searchParams.get('s') || '';
  if (!e || e < Date.now() / 1000) return new Response('الرابط انتهى، افتح البناء من التطبيق تاني', { status: 410 });
  if (s !== (await hmac(env, url.pathname + '|' + e))) return new Response('forbidden', { status: 403 });
  const o = await env.BUILDS.get(m[1] + '/' + m[2]);
  if (!o) return new Response('not found', { status: 404 });
  const type = m[2].endsWith('.apk') ? 'application/vnd.android.package-archive' : 'application/octet-stream';
  return new Response(o.body, { headers: { 'content-type': type, 'content-disposition': 'attachment; filename="' + m[2] + '"', 'cache-control': 'private, no-store' } });
}
