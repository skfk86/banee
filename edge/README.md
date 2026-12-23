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

## المحركات المجانية المتعددة (الخطة المجانية وخطة «مفتاحك» على المفتاح العام)
`src/providers.js`: كل مزوّد له حصته المجانية المستقلة. المستخدم يختار محركاً من التطبيق أو «تلقائي»، ولو خلصت حصة المحرك (أو ازدحم في الدقيقة) ينتقل الخادم فوراً للتالي. الطلب والرد بصيغة Gemini فلا يتغير شيء في التطبيق.
- `GET /providers`: قائمة المحركات المهيأة وحالتها الآن (متاح، مزدحم، خلصت حصته وموعد عودتها). بلا أسرار.
- المزوّد بلا سر يُتخطى ولا يظهر في التطبيق، فتُضاف المفاتيح واحداً واحداً.
- تعديل بلا نشر عبر KV (`cfg`): `{"PROVIDERS": {"groq": {"off": true}}, "AUTO_ORDER": ["cerebras", "gemini"], "GEMINI_ONLY": true}`.

| السر | المحرك | من أين |
|---|---|---|
| `GEMINI_KEY` | Gemini وGemma (نفس المفتاح، حصص منفصلة) | aistudio.google.com |
| `CEREBRAS_KEY` | Cerebras | cloud.cerebras.ai |
| `GROQ_KEY` | Groq | console.groq.com/keys |
| `NVIDIA_KEY` | NVIDIA | build.nvidia.com |
| `OPENROUTER_KEY` | OpenRouter (النماذج المجانية فقط) | openrouter.ai/keys |
| `CF_ACCOUNT_ID` و `CF_AI_TOKEN` | Workers AI | لوحة Cloudflare ← AI ← Workers AI ← Use REST API |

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

## فحص المفاتيح

`GET /health?check=1` يرجّع حالة كل مفتاح (قراءة فقط، والنتيجة محفوظة 10 دقائق):

- `gemini`: مفتاح Gemini
- `sa`: حساب الخدمة GOOGLE_SA_JSON، يجرّب قراءة تطبيقات أندرويد في Firebase
- `play`: هل حساب الخدمة بيطلع رمز Google Play
- `gh`: رمز GitHub GH_TOKEN، يجرّب قراءة سير العمل في المستودع

`valid` يعني شغّال، و`missing` يعني السر ما اتضاف، و`error_...` فيه رقم الخطأ.

## الدعوات بالنقاط والخطة السنوية

- `refInfo` (كود المستخدم وإحصائياته وآخر المدعوين) و `refClaim` (المدعو يدخل كود صديقه خلال 14 يوماً من إنشاء حسابه).
- لا نقاط مقابل تنزيل أو تقييم: الدعوة تتأهل فقط لما Google Play يؤكد اشتراكاً مدفوعاً للمدعو، وبعد `REF_HOLD_DAYS` (3 أيام) نعيد السؤال من Google Play ثم نمنح النقاط للاثنين (الـ cron اليومي، أو فوراً لما صاحب الدعوة يفتح شاشتها).
- يُرفض: دعوة النفس، نفس الجوال أو نفس البريد، من اشترك أو اشترى قبل كده، شراء الاختبار، الاشتراك الملغى أو المسترد. سقف لكل صاحب دعوة: 20 مكافأة شهرياً و200 إجمالاً.
- الخطة السنوية: خطة أساسية باسم `yearly` داخل نفس الاشتراك في Play Console. رصيدها يتجدد شهرياً، ومعها هدية ترحيب مرة واحدة (`YEARLY_BONUS`).
- كل القيم قابلة للتعديل من KV (`cfg`) بلا نشر: `REF_POINTS`، `REF_POINTS_YEARLY`، `REF_INVITEE_POINTS`، `REF_HOLD_DAYS`، `REF_CLAIM_DAYS`، `REF_MONTH_CAP`، `REF_TOTAL_CAP`، `YEARLY_BONUS`.
- جداول جديدة في الترحيل `0004_referrals.sql`.
