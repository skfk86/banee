# banee-edge — خادم بانِي على Cloudflare Workers (المرحلة الأولى)

بديل تدريجي لـ `server/Code.gs`. نفس شكل الطلبات والردود (`POST` بجسم JSON فيه `op` و `idToken`، والرد دائماً 200 مع `ok`).

كل عمليات Code.gs منقولة: الرصيد، طلبات الذكاء، الشراء، الإعلانات، حد التطبيقات، البيانات الحية (fetch)، ذكاء التطبيقات المبنية (appAsk)، مفاتيح التطبيقات، بناء APK السحابي، النشر على Google Play، الإشعارات، تسجيل Firebase، الأخطاء والبلاغات، حذف الحساب.

ما يحتاج سراً لم يُضف بعد يرجع مؤقتاً لـ Apps Script (LEGACY_URL)، ويتوقف الرجوع له تلقائياً عند إضافة السر:
| السر | ما يفعّله هنا بدل Apps Script |
|---|---|
| `GOOGLE_SA_JSON` | التحقق من اشتراكات Google Play والمشتريات، الإشعارات (FCM)، تسجيل تطبيقات Firebase |
| `GH_TOKEN` | بناء APK السحابي، والنشر على Google Play |

رصيد كل مستخدم يُنقل من Apps Script أول مرة يظهر هنا (المستخدم، الإضافي، رقمه، الحظر).

## الموارد (الخطة المجانية فقط)
- D1 `banee-edge` (المستخدمون، العدادات، سجل الاستهلاك)
- KV `BANEE_CONFIG` (تعديل الإعدادات بلا نشر: المفتاح `cfg` بقيمة JSON)
- لا R2 ولا أي خدمة تحتاج بطاقة.

## الأسرار
- `GEMINI_KEY` مطلوب لطلبات الذكاء.
- `GOOGLE_SA_JSON` و `GH_TOKEN`: انظر الجدول أعلاه.

## النشر
النشر عن طريق Cloudflare Workers Builds المربوط بالمستودع: الـ Worker اسمه `banee-edge`، والمجلد `/edge`، وفرع الإنتاج حالياً `claude/edge-phase1` (يرجع لـ main بعد الدمج). مفتاح Gemini يُضاف من لوحة Cloudflare كسر باسم `GEMINI_KEY`.

## التشغيل
```
npm install
npm test        # يشغّل wrangler dev محلياً مقابل خادم Google وهمي (25 اختباراً)
npm run deploy  # يحتاج CLOUDFLARE_API_TOKEN
```

الـ CI في `.github/workflows/edge.yml`: الاختبارات مع كل تغيير في `edge/`، والنشر فقط من main أو بتشغيل يدوي، وبشرط وجود أسرار Cloudflare.
