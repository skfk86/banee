// خادم بانِي على Cloudflare Workers — المرحلة الأولى.
// نفس عقد الطلبات في server/Code.gs (POST بجسم JSON فيه op و idToken)، فيمكن للتطبيق نقل العمليات واحدة واحدة.
// بلا حالة: لا شيء يُحفظ في ذاكرة العملية إلا كتحسين سرعة؛ كل البيانات في D1.
import { opCloudBuild, opCloudBuildGet, opCloudBuildCancel } from './cloudbuild.js';
import { loadConfig, MSG } from './config.js';
import { verifyUser } from './auth.js';
import { loadState, creditsView } from './credits.js';
import * as O from './ops.js';
import { serverSA, googleToken, SCOPE } from './google.js';
import { WorkflowEntrypoint } from 'cloudflare:workers';
import { legacyCall } from './legacy.js';
import { ask } from './ask.js';
import { memGet, memPut } from './util.js';
import { serveDownload } from './builds.js';
import { devHash } from './referrals.js';
import { providersStatus, providerList, configured } from './providers.js';
import { paidState } from './paid.js';
import { refInfo, refClaim, refSettle } from './referrals.js';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, GET, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' };
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...CORS } });
const MAX_BODY = 2_000_000;

// إرسال الإشعارات لأجهزة كثيرة على دفعات (كل دفعة خطوة لها حدودها الخاصة)
export { BuildJob } from './cloudbuild.js';
export class PushJob extends WorkflowEntrypoint {
  async run(event, step) {
    const { tokens, msg } = event.payload;
    let sent = 0, failed = 0;
    for (let i = 0; i < tokens.length; i += O.PUSH_CHUNK) {
      const r = await step.do('send ' + i, () => O.fcmSend(this.env, tokens.slice(i, i + O.PUSH_CHUNK), msg));
      sent += r.sent; failed += r.failed;
    }
    return { sent, failed };
  }
}

export default {
  // تنظيف يومي: عدّادات النوافذ الزمنية القديمة، والسجلات الأقدم من 90 يوماً
  async scheduled(event, env) {
    const d3 = new Date(Date.now() - 3 * 864e5).toISOString(), d90 = new Date(Date.now() - 90 * 864e5).toISOString();
    await env.DB.batch([
      env.DB.prepare("DELETE FROM counters WHERE key LIKE 'h:%' AND updated < ?").bind(d3),
      env.DB.prepare("DELETE FROM counters WHERE key LIKE 'dead:%' AND updated < ?").bind(d3),
      env.DB.prepare("DELETE FROM counters WHERE key LIKE 'fd:%' AND updated < ?").bind(d3),
      env.DB.prepare("DELETE FROM counters WHERE key LIKE 'adn:%' AND updated < ?").bind(d3),
      env.DB.prepare("DELETE FROM counters WHERE key LIKE 'lock:%' AND updated < ?").bind(d3),
      env.DB.prepare("DELETE FROM counters WHERE key LIKE 'pdead:%' AND value < ?").bind(Date.now()),
      env.DB.prepare('DELETE FROM client_errors WHERE at < ?').bind(d90),
      env.DB.prepare('DELETE FROM usage_log WHERE at < ?').bind(d90)
    ]);
    // الدعوات اللي عدّت مدة التأكيد: نسأل Google Play مرة أخرى ثم نمنح النقاط
    if (serverSA(env)) await refSettle(env, await loadConfig(env));
    if (serverSA(env)) await O.voidedSweep(env).catch(e => console.warn('voided', e && e.message));
  },
  async fetch(request, env) {
    const t0 = Date.now(), url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (request.method === 'GET') {
      // نداء AdMob للتحقق من مكافأة الإعلان (رابط يتضبط في وحدة الإعلان بمكافأة في لوحة AdMob)
      if (url.pathname === '/admob-ssv') return new Response(null, { status: await O.ssvCallback(env, await loadConfig(env), url).catch(() => 500) });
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
        out.sa = serverSA(env) ? 'set' : 'missing';
        out.gh = env.GH_TOKEN ? 'set' : 'missing';
        // ?check=1 يجرّب حساب الخدمة (قراءة تطبيقات أندرويد في Firebase) ورمز GitHub (قراءة سير العمل)، قراءة فقط، والنتيجة محفوظة 10 دقائق
        if (url.searchParams.get('check') === '1') {
          let c = memGet('keys-check');
          if (!c) {
            c = {};
            const sa = serverSA(env);
            if (sa) {
              const tok = await googleToken(env, sa, SCOPE.firebase);
              if (!tok) c.sa = 'error_token';
              else {
                const r = await fetch(env.FB_MGMT_BASE + '/v1beta1/projects/' + env.PROJECT_ID + '/androidApps?pageSize=1', { headers: { Authorization: 'Bearer ' + tok } }).catch(() => null);
                c.sa = r && r.ok ? 'valid' : 'error_' + (r ? r.status : 0);
              }
              c.play = (await googleToken(env, sa, SCOPE.play)) ? 'token_ok' : 'error_token';
            }
            if (env.GH_TOKEN) {
              const cfg = await loadConfig(env);
              const r = await fetch(env.GH_API + '/repos/' + cfg.BUILD_REPO + '/actions/workflows?per_page=1', { headers: { Authorization: 'Bearer ' + env.GH_TOKEN, 'User-Agent': 'banee-edge', Accept: 'application/vnd.github+json' } }).catch(() => null);
              c.gh = r && r.ok ? 'valid' : 'error_' + (r ? r.status : 0);
            }
            memPut('keys-check', c, 600);
          }
          Object.assign(out, c);
        }
        out.providers = providerList(await loadConfig(env)).filter(p => configured(env, p)).map(p => p.id);
        { const pc = await loadConfig(env); out.paid = pc.PAID_ON ? (await paidState(env, pc)).state : 'off'; }
        return json(out);
      }
      // قائمة المحركات المجانية وحالتها الآن (للتطبيق، بلا أسرار)، محفوظة 30 ثانية داخل العزلة
      if (url.pathname.startsWith('/dl/')) return serveDownload(env, url);
      if (url.pathname === '/providers') {
        let v = memGet('prov-status');
        if (!v) {
          const cfg = await loadConfig(env);
          v = await providersStatus(env, cfg);
          // محرك المشتركين (بلا أرقام الرصيد): التطبيق بيعرضه للمشتركين بس
          if (cfg.PAID_ON) v.paid = { name: 'DeepSeek', state: (await paidState(env, cfg)).state };
          memPut('prov-status', v, 30);
        }
        return new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=30', ...CORS } });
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
      // التطبيقات المنشورة لها خادمها الخاص، فلا تمر من هنا (كما في Code.gs)
      if (req.appKey) return json({ ok: false, error: { code: 'own_server', message: 'هذه الميزة غير مفعّلة من صاحب التطبيق بعد' } });
      const user = await verifyUser(env, req.idToken);
      if (!user) return json({ ok: false, error: { code: 'auth', message: MSG.auth } });
      user.planToken = typeof req.planToken === 'string' ? req.planToken.slice(0, 400) : '';
      user.planClaim = typeof req.planClaim === 'string' ? req.planClaim.slice(0, 40) : '';
      user.refresh = !!req.refresh;
      user.idToken = req.idToken;
      // بصمة الجوال (مُشفّرة): الرصيد المجاني واحد للجوال، مهما بدّل المستخدم بين حساباته عليه
      user.device = await devHash(env, req.device);
      if (!user.device) { const ip = String(request.headers.get('cf-connecting-ip') || '').replace(/[^\w]/g, '-'); user.ipDev = ip ? await devHash(env, 'ip-' + ip.padEnd(8, '-')) : ''; }
      if (req.op === 'balance') return json({ ok: true, credits: creditsView(cfg, await loadState(env, cfg, user)) });
      if (req.op === 'ask') return json(await ask(env, cfg, user, req, raw.length, t0));
      if (req.op === 'topup') return json(await O.topup(env, cfg, user, req));
      if (req.op === 'adReward') return json(await O.adReward(env, cfg, user, req));
      if (req.op === 'adNonce') return json(await O.adNonce(env, cfg, user));
      if (req.op === 'newApp') return json(await O.newApp(env, cfg, user, req));
      if (req.op === 'regApp') return json(await O.regApp(env, user, req));
      if (req.op === 'fetch') return json(await O.netFetch(env, cfg, user, req));
      if (req.op === 'appAsk') return json(await O.appAsk(env, cfg, user, req));
      if (req.op === 'clientErr') return json(await O.clientErr(env, user, req));
      if (req.op === 'report') return json(await O.report(env, user, req));
      if (req.op === 'refInfo') return json(await refInfo(env, cfg, user, req));
      if (req.op === 'refClaim') return json(await refClaim(env, cfg, user, req));
      if (req.op === 'cloudBuild') return json(await opCloudBuild(env, cfg, user, req));
      if (req.op === 'cloudBuildGet') return json(await opCloudBuildGet(env, user, req));
      if (req.op === 'cloudBuildCancel') return json(await opCloudBuildCancel(env, user, req));
      // ما يحتاج سراً لم يُضف بعد يرجع لـ Apps Script مؤقتاً (نفس الطلب كما هو)
      const fwd = async () => {
        const { idToken, planToken, planClaim, ...body } = req;
        return json((await legacyCall(env, user, body, 300000)) || { ok: false, error: { code: 'server', message: 'خطأ مؤقت في الخادم، أعد المحاولة' } });
      };
      if (req.op === 'apkBuild') return env.GH_TOKEN ? json(await O.apkBuild(env, cfg, user, req)) : fwd();
      if (req.op === 'apkStatus') return env.GH_TOKEN ? json(await O.apkStatus(env, cfg, user, req)) : fwd();
      if (req.op === 'apkKeybox') return env.GH_TOKEN ? json(await O.apkKeybox(env, cfg, user, req)) : fwd();
      if (req.op === 'playLink') return json(await O.playLink(env, user, req));
      if (req.op === 'playStatus') {
        const l = await O.playLinkRow(env, user.uid);
        if (l || !env.LEGACY_URL) return json({ ok: true, email: l ? l.email : '' });
        return fwd();
      }
      if (req.op === 'playUnlink') {
        await env.DB.prepare('DELETE FROM play_links WHERE uid = ?').bind(user.uid).run();
        if (env.LEGACY_URL) await legacyCall(env, user, { op: 'playUnlink' });
        return json({ ok: true });
      }
      if (req.op === 'playPublish') {
        const l = await O.playLinkRow(env, user.uid);
        if (!l) return env.LEGACY_URL ? fwd() : json({ ok: false, error: { code: 'not_linked', message: 'اربط حساب Google Play أولاً' } });
        return env.GH_TOKEN ? json(await O.playPublish(env, cfg, user, req, l)) : fwd();
      }
      if (req.op === 'push') return serverSA(env) ? json(await O.push(env, cfg, user, req)) : fwd();
      if (req.op === 'fcmApp') return serverSA(env) ? json(await O.fcmApp(env, user, req)) : fwd();
      if (req.op === 'deleteAccount') {
        await legacyCall(env, user, { op: 'deleteAccount' });
        await env.DB.batch([
          // سجل شاهد بدل الحذف: البريد يتمسح، لكن الاستهلاك والحظر والعدّادات تبقى. الحذف كان يصفّرها وحساب Firebase باقٍ،
          // فالمشترك يعيد تعبئة نقاطه والمحظور يفك حظره بنفسه. وربط رموز الاشتراك يبقى عشان ما يتطالب بيه من جديد
          env.DB.prepare("UPDATE users SET email = '', bonus = 0, last = '' WHERE uid = ?").bind(user.uid),
          env.DB.prepare('DELETE FROM legacy_plan WHERE uid = ?').bind(user.uid),
          env.DB.prepare('DELETE FROM play_links WHERE uid = ?').bind(user.uid),
          env.DB.prepare('DELETE FROM cloud_builds WHERE uid = ?').bind(user.uid),
          env.DB.prepare('DELETE FROM ref_codes WHERE uid = ?').bind(user.uid),
          env.DB.prepare("DELETE FROM referrals WHERE invitee = ? AND state NOT IN ('rewarded', 'capped')").bind(user.uid),
          env.DB.prepare("UPDATE referrals SET token = '' WHERE invitee = ?").bind(user.uid),
          env.DB.prepare('INSERT INTO usage_log (at, uid, model) VALUES (?, ?, ?)').bind(new Date().toISOString(), user.uid, 'DELETE_ACCOUNT')
        ]);
        return json({ ok: true });
      }
      return json({ ok: false, error: { code: 'bad_request', message: MSG.unknown } });
    } catch (e) {
      console.error('banee-edge', e && e.stack || e);
      return json({ ok: false, error: { code: 'server', message: 'خطأ مؤقت في الخادم، أعد المحاولة' } });
    }
  }
};
