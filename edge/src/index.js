// خادم بانِي على Cloudflare Workers — المرحلة الأولى.
// نفس عقد الطلبات في server/Code.gs (POST بجسم JSON فيه op و idToken)، فيمكن للتطبيق نقل العمليات واحدة واحدة.
// بلا حالة: لا شيء يُحفظ في ذاكرة العملية إلا كتحسين سرعة؛ كل البيانات في D1.
import { loadConfig, MSG } from './config.js';
import { verifyUser } from './auth.js';
import { loadState, creditsView, addBonus } from './credits.js';
import { legacyCall } from './legacy.js';
import { ask } from './ask.js';
import { memGet, memPut } from './util.js';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, GET, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' };
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...CORS } });
const MAX_BODY = 2_000_000;

export default {
  async fetch(request, env) {
    const t0 = Date.now(), url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (request.method === 'GET') {
      if (url.pathname === '/' || url.pathname === '/health') {
        const out = { ok: true, service: 'banee-edge', time: new Date().toISOString(), gemini: env.GEMINI_KEY ? 'set' : 'missing' };
        // ?check=1 يتأكد إن مفتاح Gemini صالح بطلب معلومات موديل (مجاني، بلا توكنز)، والنتيجة محفوظة 10 دقائق
        if (url.searchParams.get('check') === '1' && env.GEMINI_KEY) {
          let v = memGet('gemini-check');
          if (!v) {
            const cfg = await loadConfig(env);
            const r = await fetch(env.GEMINI_BASE + '/v1beta/models/' + cfg.FREE_MODEL, { headers: { 'x-goog-api-key': env.GEMINI_KEY } }).catch(() => null);
            v = { status: r ? r.status : 0 };
            memPut('gemini-check', v, 600);
          }
          out.gemini = v.status === 200 ? 'valid' : 'error_' + v.status;
        }
        return json(out);
      }
      return json({ ok: false, error: { code: 'not_found', message: 'غير موجود' } }, 404);
    }
    if (request.method !== 'POST') return json({ ok: false, error: { code: 'bad_request', message: 'غير مسموح' } }, 405);
    const len = Number(request.headers.get('content-length') || 0);
    if (len > MAX_BODY) return json({ ok: false, error: { code: 'too_big', message: MSG.tooBig } });
    const raw = await request.text();
    if (raw.length > MAX_BODY) return json({ ok: false, error: { code: 'too_big', message: MSG.tooBig } });
    let req; try { req = JSON.parse(raw || '{}'); } catch (e) { return json({ ok: false, error: { code: 'bad_request', message: 'طلب غير صالح' } }); }
    try {
      const cfg = await loadConfig(env);
      // مفتاح إيقاف من KV: {"PROXY_ALL": true} يرجّع كل الطلبات لـ Apps Script كما كانت، بلا نشر جديد
      if (cfg.PROXY_ALL && env.LEGACY_URL) {
        const r = await fetch(env.LEGACY_URL, { method: 'POST', body: raw, redirect: 'follow' });
        return new Response(await r.text(), { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', ...CORS } });
      }
      const user = await verifyUser(env, req.idToken);
      if (!user) return json({ ok: false, error: { code: 'auth', message: MSG.auth } });
      user.planToken = typeof req.planToken === 'string' ? req.planToken.slice(0, 400) : '';
      user.planClaim = typeof req.planClaim === 'string' ? req.planClaim.slice(0, 40) : '';
      user.refresh = !!req.refresh;
      user.idToken = req.idToken;
      if (req.op === 'balance') return json({ ok: true, credits: creditsView(cfg, await loadState(env, cfg, user)) });
      if (req.op === 'ask') return json(await ask(env, cfg, user, req, raw.length, t0));
      if (req.op === 'topup' || req.op === 'adReward') {
        // Apps Script يتحقق من Google Play (الشراء) أو من حد الإعلانات ويمنع التكرار، ثم نضيف النقاط هنا
        const body = req.op === 'topup' ? { op: 'topup', productId: req.productId, purchaseToken: req.purchaseToken } : { op: 'adReward' };
        // الحالة أولاً: المستخدم الجديد هنا يُنقل رصيده قبل الشراء، فلا تُحسب النقاط مرتين
        let s = await loadState(env, cfg, user);
        const r = await legacyCall(env, user, body, 30000);
        if (!r) return json({ ok: false, error: { code: 'server', message: 'خطأ مؤقت في الخادم، أعد المحاولة' }, credits: creditsView(cfg, s) });
        const added = Number(r.added) || 0;
        if (r.ok && !r.already && added > 0) s = await addBonus(env, cfg, user, s, added);
        if (r.ok && req.op === 'adReward') {
          const day = new Date().toISOString().slice(0, 10);
          const a = await env.DB.prepare('UPDATE users SET ad_n = CASE WHEN ad_day = ?1 THEN ad_n + 1 ELSE 1 END, ad_day = ?1 WHERE uid = ?2 RETURNING ad_n, ad_day').bind(day, user.uid).first();
          if (a) { s.ad_n = a.ad_n; s.ad_day = a.ad_day; }
        }
        return json({ ...r, credits: creditsView(cfg, s) });
      }
      if (req.op === 'deleteAccount') {
        await legacyCall(env, user, { op: 'deleteAccount' });
        await env.DB.prepare('DELETE FROM legacy_plan WHERE uid = ?').bind(user.uid).run();
        await env.DB.batch([env.DB.prepare('DELETE FROM users WHERE uid = ?').bind(user.uid), env.DB.prepare('DELETE FROM token_owner WHERE uid = ?').bind(user.uid), env.DB.prepare('INSERT INTO usage_log (at, uid, model) VALUES (?, ?, ?)').bind(new Date().toISOString(), user.uid, 'DELETE_ACCOUNT')]);
        return json({ ok: true });
      }
      // العمليات الأخرى (بناء APK، النشر، الإعلانات...) ما زالت على Apps Script: التطبيق يرسلها هناك
      return json({ ok: false, error: { code: 'not_here', message: MSG.notHere } });
    } catch (e) {
      console.error('banee-edge', e && e.stack || e);
      return json({ ok: false, error: { code: 'server', message: 'خطأ مؤقت في الخادم، أعد المحاولة' } });
    }
  }
};
