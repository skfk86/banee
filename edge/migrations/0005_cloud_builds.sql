-- البناء في السحابة: حالة كل بناء (التطبيق كامل كـ JSON) حتى يكمل والتطبيق مقفول
CREATE TABLE IF NOT EXISTS cloud_builds (
  id TEXT PRIMARY KEY,           -- uid:appId
  uid TEXT NOT NULL,
  app_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',   -- queued | building | review | runtime | ready | failed
  progress INTEGER NOT NULL DEFAULT 0,
  now TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '',
  app TEXT NOT NULL,             -- التطبيق كامل (نفس شكل S.apps في التلفون)
  rounds INTEGER NOT NULL DEFAULT 0,
  instance TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL,
  updated TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS cloud_builds_uid ON cloud_builds (uid, updated);
