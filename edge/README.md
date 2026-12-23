# banee-edge — خادم بانِي على Cloudflare Workers (المرحلة الأولى)

بديل تدريجي لـ `server/Code.gs`. نفس شكل الطلبات والردود (`POST` بجسم JSON فيه `op` و `idToken`، والرد دائماً 200 مع `ok`).

| العملية | الحالة |
|---|---|
| `balance` | منقولة |
| `ask` (Gemini بمفتاح الخادم) | منقولة: رصيد، سقف يومي، حدود الغش 40/دقيقة و300/ساعة، موديل احتياطي، خصم حسب الاستهلاك |
| `deleteAccount` | منقولة |
| باقي العمليات | ترد `not_here`، والتطبيق يرسلها لـ Apps Script كما الآن |

## الموارد (الخطة المجانية فقط)
- D1 `banee-edge` (المستخدمون، العدادات، سجل الاستهلاك)
- KV `BANEE_CONFIG` (تعديل الإعدادات بلا نشر: المفتاح `cfg` بقيمة JSON)
- لا R2 ولا أي خدمة تحتاج بطاقة.

## الأسرار
- `GEMINI_KEY` مطلوب لـ `ask`.
- `PLAY_SA_JSON` اختياري (حساب خدمة للتحقق من اشتراكات Google Play). بدونه يعامل الجميع كخطة مجانية، مع مهلة 3 أيام لمن عنده اشتراك معروف.

## النشر
النشر عن طريق Cloudflare Workers Builds المربوط بالمستودع: الـ Worker اسمه `banee-edge`، والمجلد `/edge`، وفرع الإنتاج حالياً `claude/edge-phase1` (يرجع لـ main بعد الدمج). مفتاح Gemini يُضاف من لوحة Cloudflare كسر باسم `GEMINI_KEY`.

## التشغيل
```
npm install
npm test        # يشغّل wrangler dev محلياً مقابل خادم Google وهمي (12 اختباراً)
npm run deploy  # يحتاج CLOUDFLARE_API_TOKEN
```

الـ CI في `.github/workflows/edge.yml`: الاختبارات مع كل تغيير في `edge/`، والنشر فقط من main أو بتشغيل يدوي، وبشرط وجود أسرار Cloudflare.
