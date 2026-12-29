-- التبديل بين المجاني والمدفوع ما بيصفّر الاستهلاك: نحفظ استهلاك النوع التاني (فترته وكم صرف) ونرجّعه لو رجع لنفس الفترة
ALTER TABLE users ADD COLUMN alt_period TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN alt_used REAL NOT NULL DEFAULT 0;
