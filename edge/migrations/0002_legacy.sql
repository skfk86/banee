-- خطة المشترك كما يراها خادم Apps Script (يتحقق من Google Play بنفسه) إلى أن يُضاف حساب خدمة للـ Worker
CREATE TABLE IF NOT EXISTS legacy_plan (uid TEXT PRIMARY KEY, plan TEXT NOT NULL, why TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL DEFAULT 0);
