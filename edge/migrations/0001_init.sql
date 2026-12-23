-- بيانات خادم بانِي على D1 (بديل Script Properties في Apps Script)
CREATE TABLE IF NOT EXISTS users (
  uid TEXT PRIMARY KEY,
  email TEXT NOT NULL DEFAULT '',
  no INTEGER NOT NULL DEFAULT 0,
  plan TEXT NOT NULL DEFAULT 'free',
  period TEXT NOT NULL DEFAULT '',
  used REAL NOT NULL DEFAULT 0,
  bonus REAL NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  blocked INTEGER NOT NULL DEFAULT 0,
  block_reason TEXT NOT NULL DEFAULT '',
  blocked_at TEXT NOT NULL DEFAULT '',
  mk TEXT NOT NULL DEFAULT '', mc INTEGER NOT NULL DEFAULT 0,
  hk TEXT NOT NULL DEFAULT '', hc INTEGER NOT NULL DEFAULT 0,
  ad_day TEXT NOT NULL DEFAULT '', ad_n INTEGER NOT NULL DEFAULT 0,
  joined TEXT NOT NULL DEFAULT '',
  last TEXT NOT NULL DEFAULT ''
);
-- عدّادات عامة: إنفاق اليوم، ميزانية المجاني، الموديلات التي انتهت حصتها اليوم
CREATE TABLE IF NOT EXISTS counters (key TEXT PRIMARY KEY, value REAL NOT NULL DEFAULT 0, updated TEXT NOT NULL DEFAULT '');
-- كل رمز اشتراك Google Play يُربط بحساب واحد فقط
CREATE TABLE IF NOT EXISTS token_owner (token_hash TEXT PRIMARY KEY, uid TEXT NOT NULL, at TEXT NOT NULL DEFAULT '');
-- سجل الاستهلاك (بديل ورقة log في Google Sheets)
CREATE TABLE IF NOT EXISTS usage_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL, uid TEXT NOT NULL, model TEXT NOT NULL, role TEXT NOT NULL DEFAULT '',
  in_t INTEGER NOT NULL DEFAULT 0, out_t INTEGER NOT NULL DEFAULT 0, usd REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS usage_log_at ON usage_log(at);
CREATE INDEX IF NOT EXISTS usage_log_uid ON usage_log(uid, at);
