// البناء في السحابة: نفس محرك البناء بتاع التطبيق (engine.gen.js المولَّد من www/index.html) يشتغل هنا في Cloudflare Workflows،
// فالبناء بيكمل لو التطبيق اتقفل. كل جولة = خطوة Workflow محفوظة: تشغّل المحرك من آخر نقطة حفظ لحدي عدد معيّن من طلبات الذكاء ثم تحفظ.
// التشغيل الحي للشاشات والتصوير محتاجين متصفح: الخادم بيوقف عندهم (status = runtime) والتلفون بيكمّلهم في دقايق لما يتفتح.
import { WorkflowEntrypoint } from 'cloudflare:workers';
import { ask as serverAsk, gate } from './ask.js';
import { loadState } from './credits.js';
import { hit } from './ops.js';
import { runRound, MAX_ROUNDS, MAX_APP_CHARS } from './core-runner.js';
import { loadConfig } from './config.js';
import { nowIso } from './util.js';

export async function loadBuild(env, id) {
  return env.DB.prepare('SELECT * FROM cloud_builds WHERE id = ?').bind(id).first();
}
export async function saveBuild(env, id, app, state, extra = {}) {
  const raw = JSON.stringify(app);
  if (raw.length > MAX_APP_CHARS) throw new Error('التطبيق أكبر من حد التخزين في السحابة');
  const status = state === 'yield' ? 'building' : state;
  await env.DB.prepare('UPDATE cloud_builds SET status = ?, progress = ?, now = ?, error = ?, app = ?, rounds = rounds + ?, updated = ? WHERE id = ?')
    .bind(status, Math.round(app.progress || 0), String(app.now || '').slice(0, 200), String(app.error || '').slice(0, 500), raw, extra.round ? 1 : 0, nowIso(), id).run();
}

export class BuildJob extends WorkflowEntrypoint {
  async run(event, step) {
    const { id, uid, who } = event.payload;
    // نفس صفات صاحب الطلب (مجهول؟ بريده مؤكد؟ جواله، ورمز اشتراكه) عشان حواجز المجاني والاشتراك تنطبق على البناء في السحابة كمان
    const user = { uid, idToken: '', refresh: false, planToken: '', planClaim: '', ...(who || {}) };
    for (let round = 1; round <= MAX_ROUNDS; round++) {
      const r = await step.do('round ' + round, { retries: { limit: 3, delay: '20 seconds', backoff: 'exponential' }, timeout: '15 minutes' }, async () => {
        const row = await loadBuild(this.env, id);
        if (!row || row.status === 'cancelled') return { state: 'cancelled' };
        const cfg = await loadConfig(this.env);
        const app = JSON.parse(row.app);
        const out = await runRound(this.env, cfg, user, app, { serverAsk });
        await saveBuild(this.env, id, out.app, out.state, { round: true });
        return { state: out.state, progress: Math.round(out.app.progress || 0) };
      });
      if (r.state !== 'yield') return r;
      // حد الدقيقة في المحرك المجاني: فاصل قصير بين الجولات
      await step.sleep('pause ' + round, '3 seconds');
    }
    await saveBuild(this.env, id, JSON.parse((await loadBuild(this.env, id)).app), 'failed');
    return { state: 'failed', reason: 'max_rounds' };
  }
}

// ── عمليات التطبيق ──
// cloudBuild: يرفع التطبيق ويبدأ البناء في السحابة (أو يكمّله)
export async function opCloudBuild(env, cfg, user, req) {
  if (cfg.CLOUD_BUILD_OFF) return { ok: false, error: { code: 'off', message: 'البناء في السحابة متوقف مؤقتاً' } };
  if (!env.BUILD) return { ok: false, error: { code: 'off', message: 'البناء في السحابة غير مفعّل بعد' } };
  const app = req.app;
  if (!app || typeof app !== 'object' || !app.id || !app.desc) return { ok: false, error: { code: 'bad_request', message: 'طلب غير صالح' } };
  const appId = String(app.id).slice(0, 40), id = user.uid + ':' + appId;
  const raw = JSON.stringify(app);
  if (raw.length > MAX_APP_CHARS) return { ok: false, error: { code: 'too_big', message: 'التطبيق كبير على البناء في السحابة' } };
  const s = await loadState(env, cfg, user);
  const g = await gate(env, cfg, user, s);
  if (g) return g;
  const old = await loadBuild(env, id);
  if (old && ['queued', 'building'].includes(old.status) && old.instance) {
    // لو ما قدرنا نعرف حالة البناء الشغال نعتبره شغال، عشان ما يبدأ بناء تاني يصرف مرتين
    try { const inst = await env.BUILD.get(old.instance); const st = await inst.status(); if (['queued', 'running', 'waiting'].includes(st.status)) return { ok: true, id, status: old.status, running: true }; }
    catch (e) { return { ok: true, id, status: old.status, running: true }; }
  }
  if (!(await hit(env, 'cb:' + user.uid + ':' + new Date().toISOString().slice(0, 10), cfg.CLOUD_BUILDS_PER_DAY))) return { ok: false, error: { code: 'rate', message: 'وصلت لحد البناء في السحابة اليوم، كمّل من الجوال أو حاول غداً' } };
  const t = nowIso();
  app.status = 'building'; app.error = '';
  await env.DB.prepare('INSERT INTO cloud_builds (id, uid, app_id, status, app, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET status = excluded.status, app = excluded.app, error = \'\', updated = excluded.updated')
    .bind(id, user.uid, appId, 'queued', JSON.stringify(app), t, t).run();
  const who = { anon: !!user.anon, unverified: !!user.unverified, device: user.device || '', planToken: user.planToken || '', planClaim: user.planClaim || '', email: user.email || '' };
  const inst = await env.BUILD.create({ params: { id, uid: user.uid, who } });
  await env.DB.prepare('UPDATE cloud_builds SET instance = ? WHERE id = ?').bind(inst.id, id).run();
  return { ok: true, id, status: 'queued' };
}
// cloudBuildGet: حالة البناء؛ التطبيق كامل فقط لما يتغيّر (since) أو يخلص
export async function opCloudBuildGet(env, user, req) {
  const id = user.uid + ':' + String(req.appId || '').slice(0, 40);
  const row = await loadBuild(env, id);
  if (!row) return { ok: false, error: { code: 'not_found', message: 'ما في بناء في السحابة لهذا التطبيق' } };
  const out = { ok: true, status: row.status, progress: row.progress, now: row.now, error: row.error, updated: row.updated };
  if (req.full || !req.since || row.updated > req.since || ['ready', 'review', 'runtime', 'failed'].includes(row.status)) out.app = JSON.parse(row.app);
  return out;
}
export async function opCloudBuildCancel(env, user, req) {
  const id = user.uid + ':' + String(req.appId || '').slice(0, 40);
  const row = await loadBuild(env, id);
  if (!row) return { ok: true };
  try { if (row.instance) await (await env.BUILD.get(row.instance)).terminate(); } catch (e) {}
  await env.DB.prepare("UPDATE cloud_builds SET status = 'cancelled', updated = ? WHERE id = ?").bind(nowIso(), id).run();
  return { ok: true };
}
