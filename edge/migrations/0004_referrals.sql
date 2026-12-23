-- الدعوات بالنقاط: كل مستخدم له كود، والمدعو يُربط بكود صديقه مرة واحدة فقط
CREATE TABLE IF NOT EXISTS ref_codes (code TEXT PRIMARY KEY, uid TEXT NOT NULL UNIQUE, at TEXT NOT NULL DEFAULT '');
-- state: joined (أدخل الكود) ← qualified (اشترك فعلاً، بانتظار مدة التأكيد) ← rewarded / capped / rejected
-- token: رمز اشتراك المدعو، يُحفظ فقط حتى فحص ما بعد مدة التأكيد ثم يُمسح
CREATE TABLE IF NOT EXISTS referrals (
  invitee TEXT PRIMARY KEY,
  inviter TEXT NOT NULL,
  code TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'joined',
  why TEXT NOT NULL DEFAULT '',
  plan TEXT NOT NULL DEFAULT '',
  yearly INTEGER NOT NULL DEFAULT 0,
  token TEXT NOT NULL DEFAULT '',
  device TEXT NOT NULL DEFAULT '',
  points INTEGER NOT NULL DEFAULT 0,
  invitee_points INTEGER NOT NULL DEFAULT 0,
  tries INTEGER NOT NULL DEFAULT 0,
  at TEXT NOT NULL DEFAULT '',
  qualified_at INTEGER NOT NULL DEFAULT 0,
  rewarded_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS referrals_inviter ON referrals(inviter, state);
CREATE INDEX IF NOT EXISTS referrals_state ON referrals(state, qualified_at);
-- بصمة الجهاز (مُجزّأة) لمنع دعوة النفس من نفس الجوال
ALTER TABLE users ADD COLUMN device TEXT NOT NULL DEFAULT '';
