// الدعوات بالنقاط + هدية الخطة السنوية.
// القاعدة: لا نقاط مقابل تنزيل أو تقييم. صاحب الدعوة يكسب فقط لما المدعو يشترك اشتراكاً مدفوعاً يؤكده Google Play،
// وبعد مدة تأكيد (REF_HOLD_DAYS) نعيد السؤال من Google Play، فلو استرجع المدعو فلوسه أو كان شراء اختبار لا تُحتسب.
import { loadState, creditsView } from './credits.js';
import { playGet } from './play.js';
import { sha256hex, md5hex, nowIso } from './util.js';

const E = (code, message, extra) => ({ ok: false, error: { code, message }, ...(extra || {}) });
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // بلا 0/O و 1/I/L حتى لا تختلط الحروف
const PAID = /SUBSCRIPTION_STATE_(ACTIVE|IN_GRACE_PERIOD|CANCELED)/;
const DAY = 864e5;
const STORE_URL = 'https://play.google.com/store/apps/details?id=';

export function normCode(raw) { return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^BANEE/, '').slice(0, 12); }
// نفس البريد بشكل آخر (نقاط Gmail أو +وسم) يُعامل كحساب واحد
export function normEmail(e) {
  let [u, d] = String(e || '').toLowerCase().trim().split('@');
  if (!u || !d) return '';
  u = u.split('+')[0];
  if (d === 'gmail.com' || d === 'googlemail.com') { u = u.replace(/\./g, ''); d = 'gmail.com'; }
  return u + '@' + d;
}
export const devHash = async (env, raw) => /^[\w-]{8,80}$/.test(String(raw || '')) ? (await sha256hex('dev|' + raw + '|' + (env.AK_SALT || 'banee'))).slice(0, 32) : '';
const mask = e => { const [u, d] = String(e || '').split('@'); return u && d ? u.slice(0, 2) + '•••@' + d : ''; };

async function codeFor(env, uid) {
  const row = await env.DB.prepare('SELECT code FROM ref_codes WHERE uid = ?').bind(uid).first();
  if (row) return row.code;
  for (let n = 0; n < 6; n++) {
    const h = await sha256hex('ref|' + uid + '|' + n);
    let c = '';
    for (let i = 0; i < 6; i++) c += ALPHA[parseInt(h.slice(i * 2, i * 2 + 2), 16) % ALPHA.length];
    const ins = await env.DB.prepare('INSERT OR IGNORE INTO ref_codes (code, uid, at) VALUES (?, ?, ?)').bind(c, uid, nowIso()).run();
    if (ins.meta.changes) return c;
    const again = await env.DB.prepare('SELECT code FROM ref_codes WHERE uid = ?').bind(uid).first(); // طلبان متزامنان
    if (again) return again.code;
  }
  throw new Error('ref code collision');
}

// يُستدعى من loadState لما Google Play يؤكد اشتراكاً مدفوعاً: دعوة المستخدم تنتقل من «انضم» إلى «اشترك»
export async function refQualify(env, cfg, user, plan) {
  if (plan.test && !cfg.REF_ALLOW_TEST) {
    await env.DB.prepare("UPDATE referrals SET state = 'rejected', why = 'test_purchase' WHERE invitee = ? AND state = 'joined'").bind(user.uid).run();
    return;
  }
  if (!user.planToken) return;
  await env.DB.prepare("UPDATE referrals SET state = 'qualified', plan = ?, yearly = ?, token = ?, qualified_at = ? WHERE invitee = ? AND state = 'joined'")
    .bind(plan.name, plan.yearly ? 1 : 0, user.planToken, Date.now(), user.uid).run();
}

// هدية الترحيب بالسنوي: مرة واحدة لكل رمز اشتراك سنوي
export async function yearlyWelcome(env, cfg, user, plan) {
  const pts = Number(cfg.YEARLY_BONUS) || 0;
  if (!pts || !plan.th || (plan.test && !cfg.REF_ALLOW_TEST)) return null;
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO purchases (token_hash, uid, product, at) VALUES (?, ?, ?, ?)').bind('yearly:' + plan.th, user.uid, 'yearly_bonus:' + plan.name, nowIso()).run();
  if (!ins.meta.changes) return null;
  const [r] = await env.DB.batch([
    env.DB.prepare('UPDATE users SET bonus = bonus + ? WHERE uid = ? RETURNING bonus').bind(pts, user.uid),
    env.DB.prepare('INSERT INTO usage_log (at, uid, model, role, out_t) VALUES (?, ?, ?, ?, ?)').bind(nowIso(), user.uid, 'YEARLY_BONUS', plan.name, pts)
  ]);
  return r.results[0] || null;
}

// بعد مدة التأكيد: نعيد سؤال Google Play عن اشتراك المدعو، ثم نمنح النقاط للاثنين في دفعة واحدة ذرّية
async function settleOne(env, cfg, row) {
  const { status, data: sub } = await playGet(env, 'purchases/subscriptionsv2/tokens/' + encodeURIComponent(row.token));
  if (!sub) {
    // Google لم يرد (صلاحيات أو عطل): نعيد المحاولة في المرة القادمة، وبعد ١٠ محاولات تُرفض
    const tries = row.tries + 1;
    await env.DB.prepare("UPDATE referrals SET tries = ?, state = CASE WHEN ? >= 10 THEN 'rejected' ELSE state END, why = ?, token = CASE WHEN ? >= 10 THEN '' ELSE token END WHERE invitee = ?")
      .bind(tries, tries, 'play_api:' + status, tries, row.invitee).run();
    return 'retry';
  }
  const item = (sub.lineItems || [])[0] || {};
  const acct = sub.externalAccountIdentifiers && sub.externalAccountIdentifiers.obfuscatedExternalAccountId;
  let why = '';
  if (!PAID.test(sub.subscriptionState || '') || Date.parse(item.expiryTime || 0) < Date.now()) why = 'not_paid:' + (sub.subscriptionState || '');
  else if (acct && acct !== row.invitee && acct !== md5hex(row.invitee)) why = 'account_mismatch';
  else if (sub.testPurchase && !cfg.REF_ALLOW_TEST) why = 'test_purchase';
  if (why) {
    await env.DB.prepare("UPDATE referrals SET state = 'rejected', why = ?, token = '' WHERE invitee = ? AND state = 'qualified'").bind(why, row.invitee).run();
    return 'rejected';
  }
  // سقف صاحب الدعوة: شهرياً وإجمالياً. فوق السقف المدعو ياخد هديته وصاحب الدعوة لا
  const month = nowIso().slice(0, 7);
  const c = await env.DB.prepare("SELECT SUM(CASE WHEN substr(rewarded_at, 1, 7) = ? THEN 1 ELSE 0 END) AS m, COUNT(*) AS t FROM referrals WHERE inviter = ? AND state = 'rewarded'")
    .bind(month, row.inviter).first();
  const capped = (c.m || 0) >= cfg.REF_MONTH_CAP || (c.t || 0) >= cfg.REF_TOTAL_CAP;
  const inv = capped ? 0 : (row.yearly ? cfg.REF_POINTS_YEARLY : cfg.REF_POINTS), mine = cfg.REF_INVITEE_POINTS, stamp = nowIso() + '#' + crypto.randomUUID().slice(0, 8);
  const state = capped ? 'capped' : 'rewarded';
  // الحالة تتغير أولاً بختم فريد، والنقاط تُضاف فقط لو هذا الختم بالذات هو اللي غيّرها (يمنع المنح مرتين من فحصين متزامنين)
  const granted = "EXISTS (SELECT 1 FROM referrals WHERE invitee = ? AND rewarded_at = ?)";
  const res = await env.DB.batch([
    env.DB.prepare("UPDATE referrals SET state = ?, why = ?, token = '', points = ?, invitee_points = ?, rewarded_at = ? WHERE invitee = ? AND state = 'qualified'")
      .bind(state, capped ? 'cap' : 'ok', inv, mine, stamp, row.invitee),
    env.DB.prepare('UPDATE users SET bonus = bonus + ? WHERE uid = ? AND ' + granted).bind(inv, row.inviter, row.invitee, stamp),
    env.DB.prepare('UPDATE users SET bonus = bonus + ? WHERE uid = ? AND ' + granted).bind(mine, row.invitee, row.invitee, stamp),
    env.DB.prepare('INSERT INTO usage_log (at, uid, model, role, out_t) SELECT ?, ?, ?, ?, ? WHERE ' + granted).bind(nowIso(), row.inviter, 'REF', row.invitee.slice(0, 40), inv, row.invitee, stamp),
    env.DB.prepare('INSERT INTO usage_log (at, uid, model, role, out_t) SELECT ?, ?, ?, ?, ? WHERE ' + granted).bind(nowIso(), row.invitee, 'REF_GIFT', row.inviter.slice(0, 40), mine, row.invitee, stamp)
  ]);
  return res[0].meta.changes ? state : 'done';
}

// يُشغَّل من الـ cron اليومي، ومن شاشة الدعوات لصاحبها حتى يرى نقاطه فوراً بعد مدة التأكيد
export async function refSettle(env, cfg, inviter) {
  const due = Date.now() - cfg.REF_HOLD_DAYS * DAY;
  const q = inviter
    ? env.DB.prepare("SELECT * FROM referrals WHERE inviter = ? AND state = 'qualified' AND qualified_at <= ? LIMIT 20").bind(inviter, due)
    : env.DB.prepare("SELECT * FROM referrals WHERE state = 'qualified' AND qualified_at <= ? ORDER BY qualified_at LIMIT 200").bind(due);
  const rows = (await q.all()).results || [];
  const out = { rewarded: 0, capped: 0, rejected: 0, retry: 0, done: 0 };
  for (const row of rows) { const r = await settleOne(env, cfg, row); out[r] = (out[r] || 0) + 1; }
  return out;
}

// شاشة الدعوات: الكود، الإحصائيات، آخر المدعوين (بريد مخفي جزئياً)، وهل يقدر المستخدم يدخل كود صديق
export async function refInfo(env, cfg, user, req) {
  let s = await loadState(env, cfg, user);
  const dev = await devHash(env, req.device);
  // البصمة تتربط مرة وحدة بس (زي loadState): كان كل طلب ببصمة جديدة يدي الحساب رصيد مجاني جديد ويتجاوز فحص «نفس الجوال»
  if (dev && !s.device) await env.DB.prepare("UPDATE users SET device = ? WHERE uid = ? AND device = ''").bind(dev, user.uid).run();
  await refSettle(env, cfg, user.uid);
  s = await env.DB.prepare('SELECT * FROM users WHERE uid = ?').bind(user.uid).first().then(r => ({ ...s, ...r, plan: s.plan, planWhy: s.planWhy, cycle: s.cycle, founder: s.founder }));
  const code = await codeFor(env, user.uid);
  const month = nowIso().slice(0, 7);
  const st = await env.DB.prepare(`SELECT COUNT(*) AS joined,
      SUM(CASE WHEN state IN ('qualified', 'rewarded', 'capped') THEN 1 ELSE 0 END) AS subscribed,
      SUM(CASE WHEN state = 'qualified' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN state = 'rewarded' THEN 1 ELSE 0 END) AS rewarded,
      SUM(CASE WHEN state = 'rewarded' AND substr(rewarded_at, 1, 7) = ? THEN 1 ELSE 0 END) AS month,
      SUM(points) AS points FROM referrals WHERE inviter = ?`).bind(month, user.uid).first();
  const list = ((await env.DB.prepare(`SELECT r.state, r.why, r.points, r.yearly, r.at, r.qualified_at, u.email FROM referrals r LEFT JOIN users u ON u.uid = r.invitee
      WHERE r.inviter = ? ORDER BY r.at DESC LIMIT 15`).bind(user.uid).all()).results || [])
    .map(r => ({ who: mask(r.email) || 'حساب محذوف', state: r.state, why: String(r.why || '').split(':')[0], points: r.points || 0, yearly: !!r.yearly, at: r.at,
      readyAt: r.state === 'qualified' ? r.qualified_at + cfg.REF_HOLD_DAYS * DAY : 0 }));
  const mine = await env.DB.prepare('SELECT state, why, invitee_points FROM referrals WHERE invitee = ?').bind(user.uid).first();
  const claim = mine ? { state: mine.state, points: mine.invitee_points || 0 } : (await canClaim(env, cfg, user, s)).ok ? { state: 'open' } : { state: 'closed' };
  return {
    ok: true, code, link: STORE_URL + env.PACKAGE_NAME,
    stats: { joined: st.joined || 0, subscribed: st.subscribed || 0, pending: st.pending || 0, rewarded: st.rewarded || 0, points: st.points || 0, month: st.month || 0 },
    rules: { points: cfg.REF_POINTS, yearlyPoints: cfg.REF_POINTS_YEARLY, inviteePoints: cfg.REF_INVITEE_POINTS, holdDays: cfg.REF_HOLD_DAYS, claimDays: cfg.REF_CLAIM_DAYS, monthCap: cfg.REF_MONTH_CAP },
    list, claim, credits: creditsView(cfg, s)
  };
}

// من يقدر يدخل كود دعوة: حساب جديد (خلال REF_CLAIM_DAYS من أول ظهور)، لم يشترك أو يشترِ رصيداً قبل كده
async function canClaim(env, cfg, user, s) {
  if (s.blocked) return E('blocked', 'أُوقف حسابك. تواصل مع الدعم.');
  if (s.plan !== 'free' || s.bought) return E('already_sub', 'كود الدعوة للمشتركين الجدد فقط، وأنت مشترك أو اشتريت من قبل');
  const owned = await env.DB.prepare('SELECT 1 AS x FROM token_owner WHERE uid = ? LIMIT 1').bind(user.uid).first();
  if (owned) return E('already_sub', 'كود الدعوة للمشتركين الجدد فقط، وأنت اشتركت من قبل');
  if (s.joined && Date.now() - Date.parse(s.joined) > cfg.REF_CLAIM_DAYS * DAY) return E('too_late', 'كود الدعوة يُدخل خلال ' + cfg.REF_CLAIM_DAYS + ' يوماً من إنشاء الحساب');
  return { ok: true };
}

export async function refClaim(env, cfg, user, req) {
  const code = normCode(req.code);
  if (!/^[A-Z0-9]{6}$/.test(code)) return E('bad_code', 'الكود غير صحيح، تأكد منه وأعد المحاولة');
  const s = await loadState(env, cfg, user);
  const mine = await env.DB.prepare('SELECT state FROM referrals WHERE invitee = ?').bind(user.uid).first();
  if (mine) return E('already', 'أدخلت كود دعوة من قبل، والكود يُستخدم مرة واحدة لكل حساب');
  const c = await canClaim(env, cfg, user, s); if (!c.ok) return c;
  const owner = await env.DB.prepare('SELECT r.uid, u.email, u.device, u.blocked FROM ref_codes r LEFT JOIN users u ON u.uid = r.uid WHERE r.code = ?').bind(code).first();
  if (!owner || owner.blocked) return E('bad_code', 'الكود غير صحيح، تأكد منه وأعد المحاولة');
  if (owner.uid === user.uid || (owner.email && normEmail(owner.email) === normEmail(user.email))) return E('self', 'ما تقدر تستخدم كود الدعوة حقك. شاركه مع أصدقائك');
  const dev = await devHash(env, req.device);
  const seen = Array.isArray(req.seen) ? req.seen.slice(0, 20).map(String) : [];
  if ((dev && owner.device && dev === owner.device) || seen.includes(owner.uid)) return E('same_device', 'هذا الكود لحساب آخر على نفس الجوال، والدعوات تُحتسب بين أشخاص مختلفين فقط');
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO referrals (invitee, inviter, code, state, device, at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(user.uid, owner.uid, code, 'joined', dev, nowIso()).run();
  if (!ins.meta.changes) return E('already', 'أدخلت كود دعوة من قبل، والكود يُستخدم مرة واحدة لكل حساب');
  if (dev) await env.DB.prepare("UPDATE users SET device = ? WHERE uid = ? AND device = ''").bind(dev, user.uid).run();
  return { ok: true, points: cfg.REF_INVITEE_POINTS, message: 'تم! لما تشترك في بانِي تاخد ' + cfg.REF_INVITEE_POINTS + ' نقطة هدية، وصديقك ياخد نقاطه كمان' };
}
