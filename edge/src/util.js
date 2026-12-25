export const enc = new TextEncoder();
export async function sha256hex(s) {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(String(s)));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
// MD5 غير متوفر في WebCrypto؛ نحتاجه فقط لمقارنة معرّف الحساب المشفّر الذي ترسله مكتبة الشراء
export function md5hex(str) {
  const s = unescape(encodeURIComponent(str));
  const K = [], S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0;
  const n = ((s.length + 8) >> 6) + 1, w = new Array(n * 16).fill(0);
  for (let i = 0; i < s.length; i++) w[i >> 2] |= s.charCodeAt(i) << ((i % 4) * 8);
  w[s.length >> 2] |= 0x80 << ((s.length % 4) * 8); w[n * 16 - 2] = s.length * 8;
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let j = 0; j < w.length; j += 16) {
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++) {
      let f, g;
      if (i < 16) { f = (b & c) | (~b & d); g = i; } else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; } else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; } else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      const t = d; d = c; c = b;
      const x = (a + f + K[i] + w[j + g]) >>> 0, r = S[(i >> 4) * 4 + (i % 4)];
      b = (b + ((x << r) | (x >>> (32 - r)))) >>> 0; a = t;
    }
    a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
  }
  return [a0, b0, c0, d0].map(v => [0, 8, 16, 24].map(sh => ((v >>> sh) & 255).toString(16).padStart(2, '0')).join('')).join('');
}
export const utcDay = (d = new Date()) => d.toISOString().slice(0, 10);
export const nowIso = () => new Date().toISOString();
// ذاكرة مؤقتة داخل العزلة فقط (تحسين سرعة، لا يُعتمد عليها: النظام بلا حالة)
const mem = new Map();
export function memGet(k) { const v = mem.get(k); if (!v) return null; if (v.exp < Date.now()) { mem.delete(k); return null; } return v.val; }
export function memPut(k, val, ttlSec) { if (mem.size > 2000) mem.clear(); mem.set(k, { val, exp: Date.now() + ttlSec * 1000 }); }

// تشفير الأسرار المحفوظة في D1 (مثل مفتاح حساب خدمة Play بتاع المستخدم) بـ AES-GCM.
// المفتاح سرّ في Worker اسمه PLAY_ENC_KEY: ٣٢ بايت بصيغة base64 (مثلاً: openssl rand -base64 32).
// بدون السر نحفظ كما كان (نص عادي) حتى ما يتعطل الربط، والقيم القديمة غير المشفّرة تُقرأ عادي.
const b64d = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const b64e = (u) => { let s = ''; for (const b of u) s += String.fromCharCode(b); return btoa(s); };
async function secretKey(env) {
  const raw = String(env.PLAY_ENC_KEY || '').trim(); if (!raw) return null;
  let bytes; try { bytes = b64d(raw); } catch (e) { return null; }
  if (bytes.length !== 32) return null;
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function sealSecret(env, plain) {
  const key = await secretKey(env); if (!key) return String(plain);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(String(plain))));
  return 'enc1:' + b64e(iv) + ':' + b64e(ct);
}
export const isSealed = (v) => /^enc1:/.test(String(v || ''));
export async function openSecret(env, stored) {
  const v = String(stored || ''); if (!isSealed(v)) return v;
  const key = await secretKey(env); if (!key) throw new Error('PLAY_ENC_KEY مفقود ولا يمكن فك المفتاح المحفوظ');
  const [, iv, ct] = v.split(':');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(iv) }, key, b64d(ct)));
}
