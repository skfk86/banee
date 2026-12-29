// التحقق من مستخدم Firebase بنفس طريقة Code.gs: accounts:lookup بالمفتاح العام
import { sha256hex, memGet, memPut } from './util.js';

export async function verifyUser(env, idToken) {
  if (typeof idToken !== 'string' || idToken.length < 100 || idToken.length > 4096) return null;
  const ck = 'tok:' + (await sha256hex(idToken));
  const hit = memGet(ck); if (hit) return { ...hit };
  const r = await fetch(env.IDT_BASE + '/v1/accounts:lookup?key=' + env.FIREBASE_API_KEY, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken })
  }).catch(() => null);
  if (!r || r.status !== 200) return null;
  const d = await r.json().catch(() => ({}));
  const u = (d.users || [])[0];
  if (!u || !u.localId) return null;
  // حساب مجهول (Anonymous): بلا بريد وبلا مزوّد دخول. ما ياخد نقاط مجانية، لأن فتح حسابات مجهولة كثيرة بيدي ذكاء مجاني بلا حد
  const anon = !u.email && !(u.providerUserInfo || []).length && !u.phoneNumber;
  // حساب بريد وكلمة سر ما أكّد بريده: ممكن إيميلات وهمية بلا حد، فما ياخد نقاط مجانية لحد ما يأكد. Google متحقق أصلاً
  const provs = (u.providerUserInfo || []).map(p => p.providerId);
  const unverified = !!u.email && !u.emailVerified && provs.length > 0 && provs.every(p => p === 'password');
  const user = { uid: String(u.localId).slice(0, 128), email: String(u.email || '').slice(0, 200), anon, unverified };
  // خانة plan في التوكن نفسه (custom claim يكتبها الخادم): نقراها عشان نعرف لو محتاجة تحديث. التوكن اتأكد فوق من Google
  let exp = 0;
  try { const p = JSON.parse(atob(idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); user.claimPlan = typeof p.plan === 'string' ? p.plan : ''; exp = Number(p.exp) || 0; } catch (e) { user.claimPlan = ''; }
  // الحفظ المؤقت ما يتعدّى انتهاء التوكن نفسه (كان ١٠ دقائق ثابتة، فتوكن منتهي بيفضل شغال)
  const ttl = Math.min(600, exp ? Math.floor(exp - Date.now() / 1000) : 600);
  if (ttl > 0) memPut(ck, user, ttl);
  return { ...user };
}
