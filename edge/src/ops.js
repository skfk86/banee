// باقي عمليات خادم بانِي (كانت في server/Code.gs). كل عملية تحتاج سراً لم يُضف بعد ترجع لـ Apps Script مؤقتاً،
// فلا يتوقف شيء أثناء الانتقال، وApps Script يختفي من الصورة كلما أُضيف سر.
import { PLANS, PRICES, FALLBACK, PACKS, MSG } from './config.js';
import { gate, boughtBonus } from './ask.js';
import { loadState, creditsView, planPoints, addBonus, counter } from './credits.js';
import { legacyCall } from './legacy.js';
import { googleToken, serverSA, parseSA, SCOPE } from './google.js';
import { playGet } from './play.js';
import { r2Files, r2Bytes, r2Status } from './builds.js';
import { sha256hex, md5hex, utcDay, nowIso, memGet, memPut, sealSecret, openSecret, isSealed } from './util.js';

const E = (code, message, extra) => ({ ok: false, error: { code, message }, ...(extra || {}) });
const ID20 = /^[a-zA-Z0-9]{20}$/, PKG = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const hourKey = () => new Date().toISOString().slice(0, 13).replace(/\D/g, '');
const dayKey = () => utcDay().replace(/-/g, '');

// عدّاد بنافذة زمنية في D1 (بدل CacheService): يرجع true إذا لم يتجاوز الحد. التنظيف يومي من الـ cron
export async function hit(env, key, limit) {
  const r = await env.DB.prepare("INSERT INTO counters (key, value, updated) VALUES (?1, 1, ?2) ON CONFLICT(key) DO UPDATE SET value = value + 1, updated = excluded.updated RETURNING value")
    .bind('h:' + key, nowIso()).first();
  return r.value <= limit;
}

// ── Firestore (قراءة عامة بالمفتاح العام، أو برمز المستخدم لتطبَّق قواعد الأمان) ──
export async function fsDoc(env, path, idToken) {
  const url = env.FS_BASE + '/v1/projects/' + env.PROJECT_ID + '/databases/(default)/documents/' + path;
  const r = await fetch(url + (idToken ? '' : (path.includes('?') ? '&' : '?') + 'key=' + env.FIREBASE_API_KEY), { headers: idToken ? { Authorization: 'Bearer ' + idToken } : {} }).catch(() => null);
  if (!r || r.status !== 200) return null;
  return r.json().catch(() => null);
}
export function fsVal(v) {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue; if ('integerValue' in v) return Number(v.integerValue); if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('mapValue' in v) { const o = {}, f = v.mapValue.fields || {}; for (const k in f) o[k] = fsVal(f[k]); return o; }
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fsVal);
  return null;
}
async function appMeta(env, appId) {
  if (!/^[\w-]{3,80}$/.test(appId || '')) return null;
  const ck = 'appm:' + appId, c = memGet(ck); if (c) return c;
  const d = await fsDoc(env, 'apps/' + appId); if (!d || !d.fields) return null;
  const m = { owner: fsVal(d.fields.owner), name: fsVal(d.fields.name), hostUntil: Number(fsVal(d.fields.hostUntil)) || 0 };
  memPut(ck, m, 600); return m;
}

// ── ١) بيانات حية من الإنترنت (يتجاوز CORS في الجوال) مع حماية SSRF كما في Code.gs ──
export function safeNetUrl(raw) {
  const m = /^https:\/\/([^\/?#@\s]+)(?::(\d+))?(?:[\/?#][^\s]*)?$/i.exec(String(raw || ''));
  if (!m || /@/.test(String(raw).split(/[\/?#]/)[2] || '')) return null;
  const h = m[1].toLowerCase().replace(/:\d+$/, ''), port = (/:(\d+)$/.exec(m[1]) || [])[1] || m[2];
  if (port && port !== '443' && port !== '8443') return null;
  if (h.indexOf('.') < 0 || /^\[|^\d+$|^0x/i.test(h) || /(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa)$/.test(h) || /metadata/.test(h)) return null;
  const ip = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (ip) { const a = +ip[1], b = +ip[2]; if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) return null; }
  else if (/^[\d.]+$/.test(h)) return null;
  return String(raw);
}
export async function netFetch(env, cfg, user, req) {
  const url = safeNetUrl(req.url);
  if (!url) return E('bad_url', 'رابط غير مسموح: https لعنوان عام فقط');
  if (!(await hit(env, 'net:' + user.uid + ':' + hourKey(), cfg.NET_PER_HOUR))) return E('rate', 'طلبات كثيرة، حاول بعد قليل');
  const cacheKey = new Request('https://banee-cache.internal/net/' + (await sha256hex(url)));
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cached = cache && await cache.match(cacheKey).catch(() => null);
  if (cached) return cached.json();
  if (!(await hit(env, 'netall:' + dayKey(), cfg.NET_PER_DAY_ALL))) return E('rate', 'الخدمة تواجه ضغطاً الآن، حاول بعد قليل');
  let r, hop = url;
  try {
    for (let n = 0; n < 4; n++) {
      r = await fetch(hop, { redirect: 'manual', headers: { 'User-Agent': 'Banee/1.0', Accept: 'text/html, application/json, text/plain, */*' }, signal: AbortSignal.timeout(20000) });
      if (r.status < 300 || r.status >= 400) break;
      let loc = r.headers.get('location'); if (!loc) break;
      loc = new URL(loc, hop).toString();
      hop = safeNetUrl(loc); if (!hop) return E('bad_url', 'تحويل إلى رابط غير مسموح');
      if (n === 3) return E('net', 'تحويلات كثيرة');
    }
  } catch (e) { return E('net', 'تعذّر الوصول للمصدر'); }
  let body = await r.text(); if (body.length > 300000) body = body.slice(0, 300000);
  const res = { ok: r.status < 400, status: r.status, type: r.headers.get('content-type') || '', body };
  const ttl = Math.max(60, Math.min(3600, Number(req.ttl) || 600));
  if (cache && res.ok && body.length < 90000) await cache.put(cacheKey, new Response(JSON.stringify(res), { headers: { 'content-type': 'application/json', 'cache-control': 'max-age=' + ttl } })).catch(() => {});
  return res;
}

// ── حد التطبيقات الجديدة للمجاني: check قبل البدء (لا يحسب) و commit عند البدء فعلاً ──
export async function newApp(env, cfg, user, req) {
  const s = await loadState(env, cfg, user), today = utcDay();
  if (s.plan !== 'free' || s.bought) return { ok: true, unlimited: true };
  const n = s.app_day === today ? s.app_n : 0;
  if (n >= cfg.FREE_APPS_PER_DAY) return E('app_day', 'الخطة المجانية تسمح بتطبيق جديد واحد يومياً. عُد غداً، أو اشترك لبناء تطبيقات بلا حد. (تعديل تطبيقاتك الحالية متاح دائماً)');
  if (!req.commit) return { ok: true, left: cfg.FREE_APPS_PER_DAY - n };
  const r = await env.DB.prepare('UPDATE users SET app_n = CASE WHEN app_day = ?1 THEN app_n + 1 ELSE 1 END, app_day = ?1 WHERE uid = ?2 RETURNING app_n').bind(today, user.uid).first();
  return { ok: true, left: Math.max(0, cfg.FREE_APPS_PER_DAY - r.app_n) };
}

// ── مكافأة الإعلان ──
// الإضافة نفسها: الحد اليومي والمدة بين إعلانين في عبارة واحدة ذرّية
async function adGrant(env, cfg, uid, s) {
  const today = utcDay(), now = Date.now(), cap = planPoints(cfg, s) + (s.bonus || 0);
  const r = await env.DB.prepare(`UPDATE users SET ad_n = CASE WHEN ad_day = ?1 THEN ad_n + 1 ELSE 1 END, ad_day = ?1, ad_last = ?2,
      bonus = bonus + ?3, used = min(used, ?4)
    WHERE uid = ?5 AND (ad_day != ?1 OR ad_n < ?6) AND ad_last <= ?7 RETURNING *`)
    .bind(today, now, cfg.AD_POINTS, cap, uid, cfg.AD_PER_DAY, now - cfg.AD_MIN_GAP_MS).first();
  if (r) await env.DB.prepare('INSERT INTO usage_log (at, uid, model, role, out_t) VALUES (?, ?, ?, ?, ?)').bind(nowIso(), uid, 'AD', 'reward', cfg.AD_POINTS).run();
  return r;
}
function adPre(cfg, user, s) {
  if (s.plan !== 'free') return E('subscribed', 'المشتركون بلا إعلانات', { credits: creditsView(cfg, s) });
  if (s.blocked) return E('blocked', 'أُوقف حسابك. تواصل مع الدعم.');
  // الإعلانات للحسابات المسجّلة والمؤكدة بس: غير كده الحسابات المجهولة كانت بتجمع نقاط بلا حد
  if (user.anon) return E('anon', MSG.anon, { credits: creditsView(cfg, s) });
  if (s.needVerify) return E('verify_email', MSG.verifyEmail, { credits: creditsView(cfg, s) });
  if (s.ad_day === utcDay() && s.ad_n >= cfg.AD_PER_DAY) return E('ad_limit', 'وصلت لحد الإعلانات اليوم، عُد غداً', { credits: creditsView(cfg, s) });
  return null;
}
const adFail = (cfg, s) => s.ad_day === utcDay() && s.ad_n >= cfg.AD_PER_DAY ? E('ad_limit', 'وصلت لحد الإعلانات اليوم، عُد غداً', { credits: creditsView(cfg, s) }) : E('too_fast', 'انتظر قليلاً قبل الإعلان التالي', { credits: creditsView(cfg, s) });
// التحقق من الخادم (AdMob SSV) شغال لو وصل نداء تحقق صحيح خلال آخر ٧ أيام: من بعدها النقاط ما تنزل إلا بنداء AdMob نفسه
async function ssvOn(env) {
  const r = await env.DB.prepare("SELECT updated FROM counters WHERE key = 'ssv:seen'").first();
  return !!r && Date.now() - Date.parse(r.updated) < 7 * 864e5;
}
// قبل الإعلان: رمز لمرة واحدة يمر مع الإعلان لـ AdMob (custom_data)، وAdMob يرجّعه في نداء التحقق
export async function adNonce(env, cfg, user) {
  const s = await loadState(env, cfg, user);
  const pre = adPre(cfg, user, s); if (pre) return pre;
  if (!(await hit(env, 'adnq:' + user.uid + ':' + dayKey(), cfg.AD_PER_DAY * 3))) return E('ad_limit', 'وصلت لحد الإعلانات اليوم، عُد غداً', { credits: creditsView(cfg, s) });
  const b = crypto.getRandomValues(new Uint8Array(12)); let nonce = ''; for (const x of b) nonce += x.toString(16).padStart(2, '0');
  await env.DB.prepare('INSERT INTO counters (key, value, updated) VALUES (?, 0, ?)').bind('adn:' + nonce + ':' + user.uid, nowIso()).run();
  return { ok: true, nonce };
}
// بعد الإعلان: بالرمز، النقاط بتنزل لما يوصل نداء AdMob (ممكن يتأخر ثواني فالتطبيق بيسأل كم مرة).
// بدون رمز (نسخ قديمة): الطريقة القديمة، لحد ما التحقق من الخادم يشتغل
export async function adReward(env, cfg, user, req = {}) {
  let s = await loadState(env, cfg, user);
  const nonce = /^[0-9a-f]{24}$/.test(String(req.nonce || '')) ? String(req.nonce) : '';
  if (nonce) {
    const row = await env.DB.prepare('SELECT value FROM counters WHERE key = ?').bind('adn:' + nonce + ':' + user.uid).first();
    if (!row) return E('bad_request', 'طلب غير صالح', { credits: creditsView(cfg, s) });
    if (row.value === 0) {
      // قبل ما رابط التحقق يتضبط في AdMob ما بيوصل نداء أبداً: آخر سؤال من التطبيق بيضيف النقاط بالطريقة القديمة
      if (!req.final || await ssvOn(env)) return E('ad_pending', 'نتحقق من مشاهدة الإعلان…', { credits: creditsView(cfg, s) });
      const pre = adPre(cfg, user, s); if (pre) return pre;
      const claim = await env.DB.prepare('UPDATE counters SET value = 1, updated = ? WHERE key = ? AND value = 0').bind(nowIso(), 'adn:' + nonce + ':' + user.uid).run();
      if (!claim.meta.changes) return E('ad_pending', 'نتحقق من مشاهدة الإعلان…', { credits: creditsView(cfg, s) });
      const r = await adGrant(env, cfg, user.uid, s);
      if (!r) return adFail(cfg, s);
      return { ok: true, added: cfg.AD_POINTS, credits: creditsView(cfg, { ...s, ...r, plan: s.plan, planWhy: s.planWhy, founder: s.founder }) };
    }
    if (row.value === 2) return adFail(cfg, s);
    return { ok: true, added: cfg.AD_POINTS, already: true, credits: creditsView(cfg, s) };
  }
  const pre = adPre(cfg, user, s); if (pre) return pre;
  if (await ssvOn(env)) return E('update_app', 'حدّث تطبيق بانِي لتحصل على نقاط الإعلانات', { credits: creditsView(cfg, s) });
  const r = await adGrant(env, cfg, user.uid, s);
  if (!r) return adFail(cfg, s);
  s = { ...s, ...r, plan: s.plan, planWhy: s.planWhy, founder: s.founder };
  return { ok: true, added: cfg.AD_POINTS, credits: creditsView(cfg, s) };
}
// نداء AdMob للتحقق من المكافأة: توقيع ECDSA بمفاتيح Google العامة على نص الطلب قبل &signature=
const b64u = s => { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const b = atob(s), o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; };
function derToRaw(d) {
  let i = 2; if (d[1] & 0x80) i = 2 + (d[1] & 0x7f);
  const rl = d[i + 1], r = d.slice(i + 2, i + 2 + rl); i = i + 2 + rl;
  const sl = d[i + 1], s = d.slice(i + 2, i + 2 + sl);
  const fix = x => { while (x.length > 32 && x[0] === 0) x = x.slice(1); const o = new Uint8Array(32); o.set(x, 32 - x.length); return o; };
  const out = new Uint8Array(64); out.set(fix(r), 0); out.set(fix(s), 32); return out;
}
async function ssvKeys(env) {
  const c = memGet('ssv-keys'); if (c) return c;
  const r = await fetch(env.SSV_KEYS_URL || 'https://www.gstatic.com/admob/reward/verifier-keys.json').catch(() => null);
  const j = r && r.status === 200 ? await r.json().catch(() => null) : null;
  const keys = {}; for (const k of ((j && j.keys) || [])) if (k && k.keyId != null && k.base64) keys[String(k.keyId)] = k.base64;
  if (Object.keys(keys).length) memPut('ssv-keys', keys, 6 * 3600);
  return keys;
}
export async function ssvCallback(env, cfg, url) {
  const raw = url.search.slice(1), cut = raw.indexOf('&signature=');
  if (cut < 0) return 400;
  const p = url.searchParams, sig = p.get('signature'), kid = p.get('key_id');
  // مفتاح جديد ما عندنا: Google بتغيّر مفاتيحها أحياناً، فنعيد الجلب (مرة في الدقيقة على الأكثر)
  let keys = await ssvKeys(env); if (!keys[kid] && !memGet('ssv-refetch')) { memPut('ssv-refetch', 1, 60); memPut('ssv-keys', null, 1); keys = await ssvKeys(env); }
  if (!sig || !keys[kid]) return 400;
  let ok = false;
  try {
    const key = await crypto.subtle.importKey('spki', b64u(keys[kid]), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, derToRaw(b64u(sig)), new TextEncoder().encode(raw.slice(0, cut)));
  } catch (e) { ok = false; }
  if (!ok) return 400;
  // نداء «تحقق من الرابط» من لوحة AdMob ما فيه مستخدم: نقول تمام بس
  const uid = p.get('user_id') || '', nonce = p.get('custom_data') || '', tx = p.get('transaction_id') || '';
  if (!/^[0-9a-f]{24}$/.test(nonce) || !/^[\w-]{2,128}$/.test(uid)) return 200;
  if (tx && !(await hit(env, 'ssvtx:' + tx, 1))) return 200;
  const k = 'adn:' + nonce + ':' + uid, row = await env.DB.prepare('SELECT value FROM counters WHERE key = ?').bind(k).first();
  if (!row || row.value !== 0) return 200;
  await env.DB.prepare("INSERT INTO counters (key, value, updated) VALUES ('ssv:seen', 1, ?1) ON CONFLICT(key) DO UPDATE SET value = value + 1, updated = excluded.updated").bind(nowIso()).run();
  const s = await env.DB.prepare('SELECT * FROM users WHERE uid = ?').bind(uid).first();
  const g = s && s.plan === 'free' && !s.blocked ? await adGrant(env, cfg, uid, s) : null;
  await env.DB.prepare('UPDATE counters SET value = ?, updated = ? WHERE key = ? AND value = 0').bind(g ? 1 : 2, nowIso(), k).run();
  return 200;
}

// ── المشتريات المستردّة من Google Play: النقاط اللي اتصرفت ما بترجع، لكن الرصيد المتبقي من الحزمة بيتخصم مرة وحدة ──
// (كان الواحد يشتري حزمة ويطلب استرداد المبلغ ويحتفظ بالنقاط). يشتغل مع المهمة اليومية، ونافذة يومين أقصر من عمر عدّاد منع التكرار
export async function voidedSweep(env) {
  if (!serverSA(env)) return 0;
  const { data } = await playGet(env, 'purchases/voidedpurchases?type=0&maxResults=1000&startTime=' + (Date.now() - 2 * 864e5));
  let n = 0;
  for (const v of ((data && data.voidedPurchases) || []).slice(0, 1000)) {
    if (!v || !v.purchaseToken) continue;
    const th = await sha256hex(String(v.purchaseToken));
    const row = await env.DB.prepare('SELECT uid, product FROM purchases WHERE token_hash = ?').bind(th).first();
    if (!row || !PACKS[row.product] || !(await hit(env, 'void:' + th, 1))) continue;
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET bonus = max(0, bonus - ?) WHERE uid = ?').bind(PACKS[row.product], row.uid),
      env.DB.prepare('INSERT INTO usage_log (at, uid, model, role) VALUES (?, ?, ?, ?)').bind(nowIso(), row.uid, 'VOIDED', row.product)
    ]);
    n++;
  }
  return n;
}

// ── شراء رصيد إضافي: يتحقق من Google Play بحساب الخدمة، أو عبر Apps Script إلى أن يُضاف ──
export async function topup(env, cfg, user, req) {
  const pts = PACKS[req.productId];
  if (!pts || !req.purchaseToken) return E('bad_request', 'حزمة غير معروفة');
  const th = await sha256hex(String(req.purchaseToken));
  let s = await loadState(env, cfg, user);
  const seen = await env.DB.prepare('SELECT uid FROM purchases WHERE token_hash = ?').bind(th).first();
  if (seen) return { ok: true, already: true, credits: creditsView(cfg, s) };
  if (serverSA(env)) {
    const { data: p } = await playGet(env, 'purchases/products/' + req.productId + '/tokens/' + encodeURIComponent(req.purchaseToken));
    if (!p || p.purchaseState !== 0) return E('not_paid', 'لم نتمكن من تأكيد الدفع من Google Play');
    if (p.obfuscatedExternalAccountId && p.obfuscatedExternalAccountId !== user.uid && p.obfuscatedExternalAccountId !== md5hex(user.uid)) return E('not_paid', 'هذا الشراء مرتبط بحساب آخر');
    // شراء قبل انتقال الحساب لهنا حُسب في Apps Script ودخل مع الرصيد المنقول
    if (s.joined && Number(p.purchaseTimeMillis || 0) < Date.parse(s.joined)) return { ok: true, already: true, credits: creditsView(cfg, s) };
  } else {
    const r = await legacyCall(env, user, { op: 'topup', productId: req.productId, purchaseToken: req.purchaseToken }, 30000);
    if (!r) return E('server', 'خطأ مؤقت في الخادم، أعد المحاولة', { credits: creditsView(cfg, s) });
    if (!r.ok || r.already) {
      if (r.already) await env.DB.prepare('INSERT OR IGNORE INTO purchases (token_hash, uid, product, at) VALUES (?, ?, ?, ?)').bind(th, user.uid, req.productId, nowIso()).run();
      return { ...r, credits: creditsView(cfg, s) };
    }
  }
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO purchases (token_hash, uid, product, at) VALUES (?, ?, ?, ?)').bind(th, user.uid, req.productId, nowIso()).run();
  if (!ins.meta.changes) return { ok: true, already: true, credits: creditsView(cfg, s) };
  s = await addBonus(env, cfg, user, s, pts);
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET bought = 1 WHERE uid = ?').bind(user.uid),
    env.DB.prepare('INSERT INTO usage_log (at, uid, model, role) VALUES (?, ?, ?, ?)').bind(nowIso(), user.uid, 'TOPUP', req.productId)
  ]);
  return { ok: true, added: pts, credits: creditsView(cfg, s) };
}

// ── مفاتيح التطبيقات (الطلبات بمفتاح التطبيق نفسها معطّلة كما في Code.gs: للتطبيقات المنشورة خادمها الخاص) ──
export async function regApp(env, user, req) {
  const id = String(req.appId || '').replace(/[^\w-]/g, '').slice(0, 40); if (!id) return E('bad_request', 'تطبيق غير معروف');
  const key = (await sha256hex(user.uid + '|' + id + '|' + (env.AK_SALT || 'banee'))).slice(0, 24);
  await env.DB.prepare('INSERT INTO app_keys (key, owner, app_id, name, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET name = excluded.name')
    .bind(key, user.uid, id, String(req.name || '').slice(0, 60), nowIso()).run();
  return { ok: true, appKey: key };
}

// ── ذكاء اصطناعي داخل التطبيقات المبنية (المعاينة): يُخصم من رصيد صاحب التطبيق ──
export async function appAsk(env, cfg, user, req) {
  const preview = req.appId === 'preview';
  const m = preview ? { owner: user.uid } : await appMeta(env, req.appId);
  if (!m || !m.owner) return E('no_app', 'التطبيق غير مفعّل على سحابة بانِي');
  // مستخدمو تطبيق منشور: لازم استضافته سارية (الاستضافة الجديدة موقوفة، والقديمة تعمل لحد مدتها)
  if (!preview && m.owner !== user.uid && !(m.hostUntil > Date.now())) return E('no_app', 'التطبيق غير مفعّل على سحابة بانِي');
  const prompt = String(req.prompt || '').slice(0, 6000), system = String(req.system || '').slice(0, 3000);
  if (!prompt) return E('bad_request', 'السؤال فارغ');
  const s = m.owner === user.uid ? await loadState(env, cfg, user) : await env.DB.prepare('SELECT * FROM users WHERE uid = ?').bind(m.owner).first();
  if (!s || s.blocked) return E('owner_credits', 'الخدمة غير متاحة حالياً');
  // المعاينة، وصاحب التطبيق وهو بيستعمل تطبيقه: نفس حواجز طلبات البناء (مجهول، بريد غير مؤكد، سقف اليوم، ميزانية المجاني).
  // كان أي حساب (حتى مجهول) ينشئ تطبيقاً باسمه ويسأل عبر مسار «المنشور» بلا حواجز، فيخلّص ميزانية المجاني اليومية على الكل
  if (preview || m.owner === user.uid) { const g = await gate(env, cfg, user, s); if (g) return g; }
  else {
    const day = utcDay();
    if (await counter(env, 'day:' + day) >= cfg.DAILY_CAP_USD) return E('busy', 'الخدمة مشغولة، حاول بعد قليل');
    if (s.plan === 'free' && !boughtBonus(s) && (await counter(env, 'free:total') >= cfg.FREE_BUDGET_USD || await counter(env, 'freeday:' + day) >= cfg.FREE_DAILY_USD)) return E('busy', 'الخدمة مشغولة، حاول بعد قليل');
  }
  if (!(await hit(env, 'ai:' + req.appId + ':' + user.uid + ':' + hourKey(), cfg.APP_AI_PER_HOUR))) return E('rate', 'وصلت للحد المسموح من الأسئلة هذه الساعة');
  // عدّاد التطبيق كله: للمعاينة لكل مستخدم براهو (كان عدّاد واحد مشترك بين كل مستخدمي بانِي، فزول واحد يقدر يقفله على الكل)
  if (!(await hit(env, 'aiapp:' + req.appId + (preview ? ':' + user.uid : '') + ':' + hourKey(), cfg.APP_AI_PER_APP_HOUR))) return E('rate', 'التطبيق مزدحم، حاول بعد قليل');
  // التطبيق المنشور: سقف يومي على رصيد صاحبه، عشان مستخدمين كتار (أو حسابات مجهولة) ما يصرفوا رصيده كله
  if (!preview && !(await hit(env, 'aiown:' + m.owner + ':' + dayKey(), cfg.APP_AI_PER_OWNER_DAY))) return E('rate', 'التطبيق وصل حده اليومي، حاول غداً');
  s.plan = PLANS[s.plan] ? s.plan : 'free';
  if (planPoints(cfg, s) - (s.used || 0) + (s.bonus || 0) <= 0) return E('owner_credits', 'الخدمة غير متاحة حالياً، أبلغ صاحب التطبيق');
  if (!env.GEMINI_KEY) return E('server', 'الخادم غير مهيأ بعد');
  const body = { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.6, maxOutputTokens: 2000 } };
  if (system) body.systemInstruction = { parts: [{ text: system + '\nأجب بالعربية بوضوح واختصار ما لم يُطلب غير ذلك.' }] };
  if (req.json) body.generationConfig.responseMimeType = 'application/json';
  const chain = [cfg.APP_AI_MODEL].concat(FALLBACK[cfg.APP_AI_MODEL] || []);
  let r, am = cfg.APP_AI_MODEL;
  try {
    for (am of chain) {
      r = await fetch(env.GEMINI_BASE + '/v1beta/models/' + am + ':generateContent', { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_KEY }, body: JSON.stringify(body), signal: AbortSignal.timeout(40000) });
      if (![429, 500, 503, 404].includes(r.status)) break;
    }
  } catch (e) { return E('timeout', 'استغرق الرد وقتاً طويلاً، حاول مرة أخرى'); }
  const data = await r.json().catch(() => ({}));
  if (r.status !== 200) return E('busy', 'الخدمة مشغولة، حاول بعد قليل');
  const c0 = (data.candidates || [])[0] || {}, text = ((c0.content && c0.content.parts) || []).map(p => p.thought ? '' : (p.text || '')).join('');
  const u = data.usageMetadata || {}, p = PRICES[am] || PRICES[cfg.APP_AI_MODEL];
  const inT = u.promptTokenCount || 0, outT = (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0);
  const usd = (inT * p.in + outT * p.out) / 1e6, pts = usd / cfg.POINT_USD, allow = planPoints(cfg, s), iso = nowIso();
  const up = env.DB.prepare('INSERT INTO counters (key, value, updated) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = value + excluded.value, updated = excluded.updated');
  await env.DB.batch([
    env.DB.prepare(`UPDATE users SET used = used + min(?1, max(0, ?2 - used)), bonus = max(0, bonus - max(0, ?1 - max(0, ?2 - used))), app_ai = app_ai + 1 WHERE uid = ?3`).bind(pts, allow, m.owner),
    up.bind('day:' + utcDay(), usd, iso),
    env.DB.prepare('INSERT INTO usage_log (at, uid, model, role, in_t, out_t, usd) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(iso, m.owner, am, 'appAsk', inT, outT, usd),
    // صاحب مجاني ما اشترى نقاط: التكلفة من ميزانية المجاني زي طلبات البناء
    ...(s.plan === 'free' && !s.bought ? [up.bind('free:total', usd, iso), up.bind('freeday:' + utcDay(), usd, iso)] : []),
    // رصيد المجاني مشترك على الجوال: اللي اتصرف هنا يتحسب في رصيد الجوال زي طلبات البناء
    ...(s.plan === 'free' && s.device && s.period ? [up.bind('fd:' + s.device + ':' + s.period, Math.min(pts, Math.max(0, allow - (s.used || 0))), iso)] : [])
  ]);
  return { ok: true, text, points: Math.round(pts) };
}

// ── APK سحابي: GitHub Actions يبني ملف المستخدم وينشره كإصدار (سر GH_TOKEN) ──
async function gh(env, cfg, path, method = 'GET', body) {
  const r = await fetch(env.GH_API + '/repos/' + cfg.BUILD_REPO + path, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { Authorization: 'Bearer ' + env.GH_TOKEN, Accept: 'application/vnd.github+json', 'User-Agent': 'banee-edge', ...(body ? { 'content-type': 'application/json' } : {}) }
  }).catch(() => null);
  if (!r) return { code: 0, json: null };
  const t = await r.text(); let j = null; try { j = JSON.parse(t || 'null'); } catch (e) {}
  return { code: r.status, json: j };
}
// اسم تشغيل البناء في GitHub (المستودع عام): بصمة من المعرّف بدل المعرّف نفسه، عشان ما يقدر أحد يقرأ ملفات التطبيق من اسم التشغيل
async function runTag(id) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('banee-run:' + id)));
  return Array.from(h.slice(0, 8), b => b.toString(16).padStart(2, '0')).join('');
}
async function ownsApk(env, user, id) {
  const d = await fsDoc(env, 'apk/' + id);
  return d && fsVal(d.fields && d.fields.owner) === user.uid;
}
export async function apkBuild(env, cfg, user, req) {
  const id = String(req.id || '');
  if (!ID20.test(id)) return E('bad_request', 'طلب غير صالح');
  // البناء السحابي للحسابات المسجّلة والمؤكدة بس (حسابات مجهولة بلا حد كانت تقدر تشغّل بناءات كثيرة وتشبع GitHub على الكل)،
  // وسقف عام في الساعة لكل المستخدمين
  if (user.anon) return E('anon', MSG.anon);
  if (user.unverified) return E('verify_email', MSG.verifyEmail);
  if (!(await ownsApk(env, user, id))) return E('bad_request', 'لم نجد ملفات التطبيق، أعد المحاولة');
  if (!(await hit(env, 'apkall:' + hourKey(), cfg.APK_ALL_PER_HOUR || 40))) return E('busy', 'البناء السحابي مزدحم الآن، حاول بعد قليل');
  // المحاولة المرفوضة كمان بتزيد العدّاد في hit، فنرجّعها: وإلا البناء الفاشل اللي بيتردّ بعدين ما بيفتح محاولة فعلاً
  if (!(await hit(env, 'apk:' + user.uid + ':' + dayKey(), cfg.APK_PER_DAY))) return (await apkRefund(env, user.uid, dayKey()), E('apk_day', 'وصلت حد البناء السحابي اليوم (' + cfg.APK_PER_DAY + ')، جرّب غداً'));
  const mode = req.mode === 'store' ? 'store' : 'apk', k = /^[0-9a-f]{64}$/.test(String(req.k || '')) ? String(req.k) : '';
  if (mode === 'store' && !k) return E('bad_request', 'طلب غير صالح');
  // k لحزمة المتجر إلزامي، ولـ APK التجربة اختياري: مفتاح التطبيق الثابت فالنسخة الجديدة تتثبت فوق القديمة
  const tag = await runTag(id);
  const body = { event_type: 'apk', client_payload: k ? { id, mode, k, tag } : { id, mode, tag } };
  let r = await gh(env, cfg, '/dispatches', 'POST', body);
  if (r.code !== 204 && (r.code === 0 || r.code >= 500)) { await new Promise(x => setTimeout(x, 1500)); r = await gh(env, cfg, '/dispatches', 'POST', body); } // خطأ مؤقت من GitHub: محاولة تانية
  if (r.code !== 204) {
    console.warn('dispatch', r.code, JSON.stringify(r.json));
    await apkRefund(env, user.uid, dayKey()); // البناء ما بدأ: المحاولة ما تتحسب من حد اليوم
    return E('server', 'تعذّر بدء البناء، حاول بعد قليل');
  }
  await env.DB.prepare('INSERT INTO usage_log (at, uid, model, role) VALUES (?, ?, ?, ?)').bind(nowIso(), user.uid, 'APK', id).run();
  return { ok: true };
}
// ردّ محاولة من حد البناء اليومي (البناء فشل أو ما بدأ)
async function apkRefund(env, uid, day) {
  await env.DB.prepare("UPDATE counters SET value = value - 1 WHERE key = ? AND value > 0").bind('h:apk:' + uid + ':' + day).run();
}
const FAIL_WHY = { build: 'تعذّر بناء تطبيقك هذه المرة (خطأ أثناء التجميع).', publish: 'اكتمل البناء لكن تعذّر حفظ الملفات.', cancelled: 'أُلغي البناء قبل اكتماله.', lost: 'لم يكتمل البناء في الوقت المتوقع.' };
async function apkFailed(env, user, id, why) {
  why = FAIL_WHY[why] ? why : 'build';
  // فشل البناء ما ياكل من حد اليوم (مرة وحدة لكل بناء). «ضاع» ما بيترد لأنه ممكن لسه في الطابور وبيكمل،
  // وفشل التجميع (اللي المستخدم ممكن يسببه بملف ناقص) بيترد مرتين في اليوم بس عشان ما يتحول لبناء بلا حد
  const row = await env.DB.prepare("SELECT at FROM usage_log WHERE model = 'APK' AND role = ? AND uid = ? ORDER BY at DESC LIMIT 1").bind(id, user.uid).first();
  let back = false;
  if (row && why !== 'lost' && (await hit(env, 'apkref:' + id, 1))) {
    const day = String(row.at).slice(0, 10).replace(/-/g, '');
    if (why !== 'build' || (await hit(env, 'apkrefd:' + user.uid + ':' + day, 2))) { await apkRefund(env, user.uid, day); back = true; }
  }
  const tail = back ? ' لم تُحتسب هذه المحاولة من حدك اليومي.' : why === 'lost' ? ' إن اكتمل لاحقاً سيظهر هنا، فتحقّق قبل أن تعيد البناء.' : '';
  return { ok: true, state: 'failed', why, message: FAIL_WHY[why] + tail };
}
export async function apkStatus(env, cfg, user, req) {
  const id = String(req.id || ''); if (!ID20.test(id)) return E('bad_request', 'طلب غير صالح');
  // الملكية أولاً في كل المسارات (حتى «يبني» و«فشل» ما تتكشف لغير صاحب البناء)
  if (!(await ownsApk(env, user, id))) return E('bad_request', 'غير مسموح');
  // R2 الخاص أولاً: روابط موقّعة لصاحب البناء بس، وملف الحالة اللي بيكتبه سير البناء
  const st = await r2Status(env, id);
  if (st && st.state === 'failed') return apkFailed(env, user, id, st.why);
  const r2 = await r2Files(env, id);
  if (r2) return { ok: true, state: 'ready', url: r2['app.apk'] || r2['app.aab'], files: r2, warn: (st && Array.isArray(st.warn) ? st.warn : []).filter(w => /^[a-z_]{1,20}$/.test(w)) };
  const rel = await gh(env, cfg, '/releases/tags/apk-' + id);
  // جاهز لما ملف APK يكمل رفعه (بيترفع آخر حاجة بعد ملف التوقيع وAAB)، ولصاحب البناء بس
  const done = rel.code === 200 && rel.json && (rel.json.assets || []).some(a => a.name === 'app.apk' && (!a.state || a.state === 'uploaded'));
  if (done) {
    const files = {}; rel.json.assets.forEach(a => { if (!a.state || a.state === 'uploaded') files[a.name] = a.browser_download_url; });
    return { ok: true, state: 'ready', url: files['app.apk'], files };
  }
  const runs = await gh(env, cfg, '/actions/runs?event=repository_dispatch&per_page=30');
  const tag = await runTag(id);
  const run = ((runs.json && runs.json.workflow_runs) || []).filter(x => x.display_title === 'apk ' + tag || x.display_title === 'apk ' + id)[0];
  if (run && run.status === 'completed' && run.conclusion !== 'success') return apkFailed(env, user, id, run.conclusion === 'cancelled' ? 'cancelled' : 'build');
  if (!run) {
    // التشغيل طلع من القائمة (أو ما بدأ) ومر وقت طويل: نعلن الفشل بدل «في الطابور» للأبد
    const row = await env.DB.prepare("SELECT at FROM usage_log WHERE model = 'APK' AND role = ? AND uid = ? ORDER BY at DESC LIMIT 1").bind(id, user.uid).first();
    if (row && Date.now() - Date.parse(row.at) > 45 * 60000) return apkFailed(env, user, id, 'lost');
  }
  return { ok: true, state: run ? 'building' : 'queued' };
}
export async function apkKeybox(env, cfg, user, req) {
  const id = String(req.id || ''); if (!ID20.test(id)) return E('bad_request', 'طلب غير صالح');
  if (!(await ownsApk(env, user, id))) return E('bad_request', 'غير مسموح');
  const kb = await r2Bytes(env, id, 'keybox.enc');
  if (kb) { if (kb.length > 20000) return E('server', 'تعذّر جلب ملف التوقيع'); let b = ''; for (const x of kb) b += String.fromCharCode(x); return { ok: true, keybox: btoa(b) }; }
  const rel = await gh(env, cfg, '/releases/tags/apk-' + id), a = rel.json && (rel.json.assets || []).filter(x => x.name === 'keybox.enc')[0];
  if (!a) return { ok: true, keybox: '' };
  const r = await fetch(a.browser_download_url, { headers: { 'User-Agent': 'banee-edge' } }).catch(() => null);
  if (!r || r.status !== 200) return E('server', 'تعذّر جلب ملف التوقيع');
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf.length > 20000) return E('server', 'تعذّر جلب ملف التوقيع');
  let bin = ''; for (const b of buf) bin += String.fromCharCode(b);
  return { ok: true, keybox: btoa(bin) };
}

// ── النشر على حساب Google Play الخاص بالمستخدم (مفتاح خدمة يملكه هو، يُحفظ باسمه فقط) ──
export async function playLink(env, user, req) {
  const sa = parseSA(String(req.key || ''));
  if (!sa || sa.type !== 'service_account' || !/^[^@\s]+@[^@\s]+\.iam\.gserviceaccount\.com$/.test(sa.client_email || '') || !/BEGIN PRIVATE KEY/.test(sa.private_key || ''))
    return E('bad_key', 'هذا ليس ملف مفتاح خدمة صالحاً. حمّل ملف JSON من Google Cloud ← حسابات الخدمة ← المفاتيح');
  const tok = await googleToken(env, sa, SCOPE.play);
  if (!tok) return E('bad_key', 'رفضت Google هذا المفتاح. تأكد أنه حديث ولم يُحذف من Google Cloud');
  await env.DB.prepare('INSERT INTO play_links (uid, email, sa, at) VALUES (?, ?, ?, ?) ON CONFLICT(uid) DO UPDATE SET email = excluded.email, sa = excluded.sa, at = excluded.at')
    .bind(user.uid, sa.client_email, await sealSecret(env, JSON.stringify({ client_email: sa.client_email, private_key: sa.private_key })), nowIso()).run();
  return { ok: true, email: sa.client_email };
}
export async function playLinkRow(env, uid) { return env.DB.prepare('SELECT email, sa FROM play_links WHERE uid = ?').bind(uid).first(); }
async function playApi(env, tok, method, path, body, upload) {
  const r = await fetch(env.PLAY_BASE + '/' + (upload ? 'upload/' : '') + 'androidpublisher/v3/applications/' + path, {
    method, headers: { Authorization: 'Bearer ' + tok, 'content-type': upload ? 'application/octet-stream' : 'application/json', ...(upload && upload.length ? { 'content-length': String(upload.length) } : {}) },
    body: upload ? body : (body ? JSON.stringify(body) : undefined)
  }).catch(() => null);
  if (!r) return { code: 0, json: {} };
  const j = await r.json().catch(() => ({}));
  return { code: r.status, json: j || {} };
}
export async function playPublish(env, cfg, user, req, link) {
  const id = String(req.id || ''), pkg = String(req.pkg || ''), track = ['internal', 'alpha', 'beta', 'production'].includes(req.track) ? req.track : 'internal';
  if (!ID20.test(id) || !PKG.test(pkg)) return E('bad_request', 'طلب غير صالح');
  if (!(await ownsApk(env, user, id))) return E('bad_request', 'غير مسموح');
  let aabBytes = await r2Bytes(env, id, 'app.aab'), asset = null;
  if (!aabBytes) {
    const rel = await gh(env, cfg, '/releases/tags/apk-' + id); asset = rel.json && (rel.json.assets || []).filter(x => x.name === 'app.aab')[0];
    if (!asset) return E('no_aab', 'لم نجد ملف AAB لهذا البناء، ابنِ حزمة Google Play أولاً');
  }
  let sa;
  try { sa = JSON.parse(await openSecret(env, link.sa)); } catch (e) { return E('bad_key', 'مفتاح الربط لم يعد صالحاً، اربط حسابك من جديد'); }
  // مفتاح قديم محفوظ بلا تشفير: نشفّره الآن ما دام السر موجوداً
  if (!isSealed(link.sa) && env.PLAY_ENC_KEY) { const sealed = await sealSecret(env, link.sa); if (isSealed(sealed)) await env.DB.prepare('UPDATE play_links SET sa = ? WHERE uid = ?').bind(sealed, user.uid).run(); }
  const tok = await googleToken(env, sa, SCOPE.play);
  if (!tok) return E('bad_key', 'مفتاح الربط لم يعد صالحاً، اربط حسابك من جديد');
  if (!aabBytes) {
    const aab = await fetch(asset.browser_download_url, { headers: { 'User-Agent': 'banee-edge' } }).catch(() => null);
    if (!aab || aab.status !== 200) return E('server', 'تعذّر جلب ملف AAB');
    aabBytes = new Uint8Array(await aab.arrayBuffer());
  }
  const why = (r) => {
    const m = (r.json && r.json.error && r.json.error.message) || '';
    if (/version ?code.*(already|used)/i.test(m)) return 'رقم الإصدار هذا مرفوع من قبل. ابنِ حزمة جديدة (يزيد الرقم تلقائياً) ثم ارفعها.';
    if (/not found|No application was found/i.test(m) || r.code === 404) return 'التطبيق ' + pkg + ' غير موجود في حسابك بعد. Google تشترط رفع أول نسخة يدوياً: أنشئ التطبيق في Play Console وارفع ملف AAB مرة واحدة، وبعدها يرفع بانِي كل التحديثات.';
    if (r.code === 401 || r.code === 403) return 'حساب الخدمة ' + sa.client_email + ' ليس له صلاحية على هذا التطبيق. أضفه في Play Console ← المستخدمون والأذونات بصلاحية «إصدار التطبيقات».';
    return 'رفضت Google الرفع: ' + m.slice(0, 200);
  };
  const ed = await playApi(env, tok, 'POST', pkg + '/edits', {});
  if (ed.code !== 200 || !ed.json.id) return E('play', why(ed));
  // فشل بعد فتح التعديل: نحذفه، وإلا يفضل تعديل مفتوح في Play Console يعطّل الرفع الجاي
  const fail = async (r) => { await playApi(env, tok, 'DELETE', pkg + '/edits/' + ed.json.id); return E('play', why(r)); };
  const bytes = aabBytes;
  const up = await playApi(env, tok, 'POST', pkg + '/edits/' + ed.json.id + '/bundles?uploadType=media', bytes, bytes);
  if (up.code !== 200 || !up.json.versionCode) return fail(up);
  const rel1 = (status) => ({ track, releases: [{ versionCodes: [String(up.json.versionCode)], status, ...(status === 'completed' ? { releaseNotes: [{ language: 'ar', text: String(req.notes || 'تحسينات وإصلاحات').slice(0, 480) }] } : {}) }] });
  let tr = await playApi(env, tok, 'PUT', pkg + '/edits/' + ed.json.id + '/tracks/' + track, rel1('completed'));
  let draft = false;
  if (tr.code !== 200 && /draft/i.test((tr.json.error && tr.json.error.message) || '')) { draft = true; tr = await playApi(env, tok, 'PUT', pkg + '/edits/' + ed.json.id + '/tracks/' + track, rel1('draft')); }
  if (tr.code !== 200) return fail(tr);
  let cm = await playApi(env, tok, 'POST', pkg + '/edits/' + ed.json.id + ':commit', {});
  // تطبيق عليه «النشر المُدار» أو تحديث مرفوض: Google ترفض الإرسال التلقائي للمراجعة. نحفظ التغيير، وصاحب التطبيق يضغط «إرسال للمراجعة» بنفسه
  let review = false;
  if (cm.code !== 200 && /changesNotSentForReview|sent for review/i.test((cm.json && cm.json.error && cm.json.error.message) || '')) { review = true; cm = await playApi(env, tok, 'POST', pkg + '/edits/' + ed.json.id + ':commit?changesNotSentForReview=true', {}); }
  if (cm.code !== 200) return fail(cm);
  await env.DB.prepare('INSERT INTO usage_log (at, uid, model, role) VALUES (?, ?, ?, ?)').bind(nowIso(), user.uid, 'PLAY', pkg + ' v' + up.json.versionCode + ' ' + track).run();
  return { ok: true, versionCode: up.json.versionCode, track, draft, review };
}

// ── إشعارات من صاحب التطبيق لكل مستخدميه (FCM بحساب خدمة الخادم) ──
export async function pushTokens(env, req) {
  const tokens = []; let pageToken = '';
  for (let guard = 0; guard < 10; guard++) {
    const d = await fsDoc(env, 'apps/' + req.appId + '/devices?pageSize=300' + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''), req.idToken);
    if (!d) break;
    (d.documents || []).forEach(doc => { const t = fsVal((doc.fields || {}).token); if (t) tokens.push(t); });
    if (!d.nextPageToken) break; pageToken = d.nextPageToken;
  }
  return tokens;
}
export async function fcmSend(env, tokens, msg) {
  const tok = await googleToken(env, serverSA(env), SCOPE.fcm);
  if (!tok) return { sent: 0, failed: tokens.length };
  const url = env.FCM_BASE + '/v1/projects/' + env.PROJECT_ID + '/messages:send';
  const res = await Promise.all(tokens.map(t => fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'content-type': 'application/json' },
    body: JSON.stringify({ message: { token: t, notification: { title: msg.title, body: msg.body }, data: { route: msg.route, appId: msg.appId }, android: { priority: 'high' } } }) }).then(r => r.status === 200, () => false)));
  const sent = res.filter(Boolean).length;
  return { sent, failed: res.length - sent };
}
export const PUSH_CHUNK = 40;
export async function push(env, cfg, user, req) {
  const m = await appMeta(env, req.appId);
  if (!m || m.owner !== user.uid) return E('not_owner', 'الإرسال لصاحب التطبيق فقط');
  const title = String(req.title || '').slice(0, 80), body = String(req.body || '').slice(0, 240);
  if (!title) return E('bad_request', 'اكتب عنوان الإشعار');
  if (!(await hit(env, 'push:' + req.appId + ':' + dayKey(), cfg.PUSH_PER_DAY))) return E('rate', 'وصلت لحد الإشعارات اليومي (' + cfg.PUSH_PER_DAY + ')');
  const tokens = await pushTokens(env, req);
  if (!tokens.length) return { ok: true, sent: 0, devices: 0 };
  const msg = { title, body, route: String(req.route || '/'), appId: req.appId };
  // الخطة المجانية تسمح بـ 50 طلباً خارجياً لكل استدعاء: الأجهزة الكثيرة تُرسل على دفعات في Workflow
  if (tokens.length > PUSH_CHUNK && env.PUSH) {
    await env.PUSH.create({ params: { tokens, msg } });
    await env.DB.prepare('INSERT INTO usage_log (at, uid, model, role, in_t) VALUES (?, ?, ?, ?, ?)').bind(nowIso(), user.uid, 'PUSH', req.appId, tokens.length).run();
    return { ok: true, sent: tokens.length, failed: 0, devices: tokens.length, queued: true };
  }
  const { sent, failed } = await fcmSend(env, tokens.slice(0, PUSH_CHUNK), msg);
  await env.DB.prepare('INSERT INTO usage_log (at, uid, model, role, in_t, out_t) VALUES (?, ?, ?, ?, ?, ?)').bind(nowIso(), user.uid, 'PUSH', req.appId, tokens.length, sent).run();
  return { ok: true, sent, failed, devices: tokens.length };
}

// ── تسجيل تطبيق أندرويد في Firebase وإرجاع google-services.json ──
export async function fcmApp(env, user, req) {
  const pkg = String(req.packageName || '');
  if (!PKG.test(pkg)) return E('bad_request', 'معرّف التطبيق غير صالح');
  const m = await appMeta(env, req.appId);
  if (!m || m.owner !== user.uid) return E('not_owner', 'فعّل قاعدة البيانات أولاً');
  const saved = await env.DB.prepare('SELECT owner, config FROM fcm_apps WHERE pkg = ?').bind(pkg).first();
  if (saved) return saved.owner !== user.uid ? E('taken', 'هذا المعرّف مستخدم لتطبيق آخر') : { ok: true, config: saved.config };
  // تسجيل تطبيق جديد في مشروع Firebase المشترك: للحسابات المسجّلة والمؤكدة، ولتطبيق استضافته سارية (الاستضافة الجديدة موقوفة)،
  // وبحد يومي لكل حساب وحد عام: كانت حسابات كثيرة تقدر تحجز أسماء حزم غيرها أو تملأ حد التطبيقات في المشروع
  if (user.anon) return E('anon', MSG.anon);
  if (user.unverified) return E('verify_email', MSG.verifyEmail);
  if (!(m.hostUntil > Date.now())) return E('not_owner', 'الإشعارات متاحة للتطبيقات المستضافة على سحابة بانِي فقط');
  if (!(await hit(env, 'fcmall:' + dayKey(), 30))) return E('rate', 'تسجيل التطبيقات مزدحم اليوم، حاول غداً');
  if (!(await hit(env, 'fcm:' + user.uid + ':' + dayKey(), 3))) return E('rate', 'وصلت لحد تسجيل التطبيقات اليوم، حاول غداً');
  const tok = await googleToken(env, serverSA(env), SCOPE.firebase);
  if (!tok) return E('fb_api', 'إعداد الإشعارات غير مكتمل في الخادم');
  const H = { Authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, base = env.FB_MGMT_BASE + '/v1beta1/projects/' + env.PROJECT_ID;
  const list = await fetch(base + '/androidApps?pageSize=100', { headers: H }).catch(() => null);
  if (!list || list.status !== 200) return E('fb_api', 'إعداد الإشعارات غير مكتمل في الخادم');
  let found = ((await list.json()).apps || []).filter(a => a.packageName === pkg)[0];
  if (!found) {
    const cr = await fetch(base + '/androidApps', { method: 'POST', headers: H, body: JSON.stringify({ packageName: pkg, displayName: String(m.name || pkg).slice(0, 60) }) }).catch(() => null);
    if (!cr || cr.status !== 200) return E('fb_api', 'تعذّر تسجيل التطبيق في Firebase');
    let op = await cr.json();
    for (let k = 0; k < 10 && !op.done; k++) { await scheduler.wait(1500); op = await (await fetch(env.FB_MGMT_BASE + '/v1beta1/' + op.name, { headers: H })).json(); }
    if (!op.done || !op.response) return E('fb_api', 'التسجيل يأخذ وقتاً، حاول بعد دقيقة');
    found = op.response;
  }
  const cfgR = await fetch(env.FB_MGMT_BASE + '/v1beta1/' + found.name + '/config', { headers: H }).catch(() => null);
  if (!cfgR || cfgR.status !== 200) return E('fb_api', 'تعذّر جلب إعدادات Firebase');
  const content = (await cfgR.json()).configFileContents;
  await env.DB.prepare('INSERT OR IGNORE INTO fcm_apps (pkg, owner, config, at) VALUES (?, ?, ?, ?)').bind(pkg, user.uid, content, nowIso()).run();
  return { ok: true, config: content };
}

// ── أخطاء المستخدمين الفعلية والبلاغات (بدل أوراق Google Sheets) ──
export async function clientErr(env, user, req) {
  if (!(await hit(env, 'err:' + user.uid + ':' + hourKey(), 20))) return { ok: true };
  await env.DB.prepare('INSERT INTO client_errors (at, uid, email, place, msg, stack, ua) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(nowIso(), user.uid, user.email, String(req.where || '').slice(0, 80), String(req.msg || '').slice(0, 500), String(req.stack || '').slice(0, 1500), String(req.ua || '').slice(0, 200)).run();
  return { ok: true };
}
export async function report(env, user, req) {
  if (!(await hit(env, 'rep:' + user.uid + ':' + hourKey(), 30))) return { ok: true };
  await env.DB.prepare('INSERT INTO reports (at, uid, email, app_id, text) VALUES (?, ?, ?, ?, ?)')
    .bind(nowIso(), user.uid, user.email, String(req.appId || '').slice(0, 80), String(req.text || '').slice(0, 1500)).run();
  return { ok: true };
}
