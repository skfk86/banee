// الإعدادات منقولة كما هي من server/Code.gs (تبقى القيم نفسها حتى يتصرف الخادمان بنفس الطريقة).
// يمكن تعديل أي قيمة بدون نشر جديد: ضع JSON في KV (المفتاح "cfg") مثل {"DAILY_CAP_USD": 5}.
export const CFG = {
  POINT_USD: 0.00075,
  // سقف صرف يومي لكل الخادم بالدولار (حماية من هجوم أو خطأ يصرف الحصة كلها). يتغير بدون نشر من KV: {"DAILY_CAP_USD": 80}
  DAILY_CAP_USD: 50,
  MAX_OUTPUT_TOKENS: 12000,
  MAX_INPUT_CHARS: 600000,
  ABUSE: { perMinute: 40, perHour: 300, monthPoints: 66000 },
  FREE_MODEL: 'gemini-3.5-flash-lite',
  DEFAULT_MODEL: 'gemini-3.7-flash',
  FOUNDERS: 0,
  FREE_BUDGET_USD: 1e9,
  FREE_DAILY_USD: 5,
  FREE_REFILL_HOURS: 4,
  FREE_DAY_POINTS: 250,
  AD_POINTS: 15,
  AD_PER_DAY: 10,
  TIMEOUT_MS: 40000,
  AD_MIN_GAP_MS: 20000,
  FREE_APPS_PER_DAY: 1,
  NET_PER_HOUR: 120,
  NET_PER_DAY_ALL: 15000,
  APP_AI_MODEL: 'gemini-3.5-flash-lite',
  APP_AI_PER_HOUR: 20,
  APP_AI_PER_APP_HOUR: 200,
  APP_AI_PER_OWNER_DAY: 600,  // أسئلة الذكاء في كل التطبيقات المنشورة لصاحب واحد في اليوم
  CLOUD_BUILD_OFF: true,      // البناء في السحابة مقفول لحدي ما يتوصّل في التطبيق (يتفتح بـ {"CLOUD_BUILD_OFF": false} في KV)
  CLOUD_BUILDS_PER_DAY: 6,
  PUSH_PER_DAY: 10,
  APK_PER_DAY: 3, APK_ALL_PER_HOUR: 40,
  BUILD_REPO: 'skfk86/banee',
  // الدعوات: النقاط تُمنح فقط بعد اشتراك مدفوع حقيقي، ثم مدة تأكيد (لو استرجع المدعو فلوسه لا تُحتسب)
  REF_POINTS: 2000,
  REF_POINTS_YEARLY: 6000,
  REF_INVITEE_POINTS: 500,
  REF_HOLD_DAYS: 3,
  REF_CLAIM_DAYS: 14,
  REF_MONTH_CAP: 20,
  REF_TOTAL_CAP: 200,
  REF_ALLOW_TEST: false,
  // الخطة السنوية: هدية ترحيب مرة واحدة لكل اشتراك سنوي، والنقاط الشهرية تتجدد كل شهر كالشهري
  YEARLY_BONUS: 3000,
  // المحرك المدفوع للمشتركين (DeepSeek، تفاصيله في paid.js). بيشتغل براهو لما يتضاف السر DEEPSEEK_KEY
  PAID_BUDGET_USD: 20,     // جملة اللي اتشحن في DeepSeek من البداية. كل ما تشحن زِد الرقم في KV
  PAID_RESERVE_PCT: 0.15,  // تحت 15% من الرصيد المدفوع بيقف والمشتركين بيكملوا بالمجاني
  PAID_RESERVE_USD: 0,     // رقم ثابت بدل النسبة لو حبيت (مثلاً 15 لما الرصيد يبقى 100)
  PAID_DAILY_USD: 0,       // 0 = الرصيد المتبقي ÷ 30 تلقائياً
  PAID_OFF: false,         // true يقفل المدفوع فوراً بلا نشر
  // نقاط الشهر للمشترك لما DeepSeek شغّال: 35% من صافي الاشتراك (بعد الضريبة ورسوم جوجل) ÷ سعر النقطة
  PAID_POINTS: { starter: 3000, pro: 6300, business: 16200 }
};

// معرّف الخطة الأساسية السنوية في Play Console (الاسم المقترح: yearly)
export const YEARLY_BASE = /year|annual/i;

export const PACKS = { banee_credits_small: 1360, banee_credits_large: 4000 };

export const PLANS = {
  free: { points: 250, product: null },
  key: { points: 750, product: 'banee_key' },
  starter: { points: 4000, product: 'banee_starter' },
  pro: { points: 8500, product: 'banee_pro' },
  business: { points: 22000, product: 'banee_business' }
};

export const PRICES = {
  'gemini-3.8-flash': { in: 0.75, out: 3.75 },
  'gemini-3.7-flash': { in: 0.75, out: 3.75 },
  'gemini-3.6-flash': { in: 0.75, out: 3.75 },
  'gemini-3.5-flash': { in: 1.50, out: 9.00 },
  'gemini-3.5-flash-lite': { in: 0.30, out: 2.50 },
  'gemini-3.1-flash-lite': { in: 0.25, out: 1.50 },
  'gemini-flash-latest': { in: 1.50, out: 9.00 },
  'gemini-flash-lite-latest': { in: 0.30, out: 2.50 },
  'gemini-2.5-flash': { in: 0.30, out: 2.50 },
  'gemini-2.5-flash-lite': { in: 0.10, out: 0.40 }
};

export const FALLBACK = {
  'gemini-3.8-flash': ['gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash'],
  'gemini-3.7-flash': ['gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3.5-flash'],
  'gemini-3.6-flash': ['gemini-3.7-flash', 'gemini-3.8-flash', 'gemini-3.5-flash'],
  'gemini-3.5-flash': ['gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.8-flash'],
  'gemini-flash-latest': ['gemini-3.7-flash', 'gemini-3.6-flash'],
  'gemini-3.5-flash-lite': ['gemini-3.1-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.5-flash', 'gemini-3.6-flash', 'gemini-3.7-flash', 'gemini-3.8-flash'],
  'gemini-flash-lite-latest': ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']
};

export const MSG = {
  auth: 'سجّل دخولك مرة أخرى',
  blocked: 'أُوقف حسابك لاستخدام غير طبيعي. تواصل مع الدعم.',
  busyFree: 'الخادم المجاني يواجه ضغطاً كبيراً الآن. مشروعك محفوظ، وتستطيع المتابعة من حيث توقفت لاحقاً، أو اشترك بمفتاحك الخاص لتبني الآن بلا انتظار.',
  noCredits: 'نفد رصيدك',
  anon: 'سجّل دخولك بالبريد أو بحساب Google لتحصل على النقاط المجانية',
  verifyEmail: 'أكّد بريدك من الرابط الذي أرسلناه إليك لتحصل على النقاط المجانية',
  freeEnded: 'انتهت المقاعد المجانية. اشترك لتكمل البناء من حيث توقف.',
  tooBig: 'المحادثة طويلة جداً. ابدأ محادثة جديدة أو قلّل حجم الملفات المرسلة.',
  timeout: 'استغرق الطلب وقتاً طويلاً، سنعيد المحاولة',
  busyNow: 'كل المحركات المجانية مزدحمة هذه الدقيقة، سنعيد المحاولة تلقائياً',
  server: 'الخادم غير مهيأ بعد',
  notHere: 'هذه العملية لم تنتقل للخادم الجديد بعد',
  bad: 'طلب غير صالح',
  unknown: 'طلب غير معروف'
};

// يدمج تعديلات KV (إن وُجدت) فوق القيم الافتراضية. تُقرأ مرة لكل طلب (قراءة KV مجانية حتى 100 ألف يومياً)
export async function loadConfig(env) {
  let over = null;
  try { over = env.CONFIG ? await env.CONFIG.get('cfg', 'json') : null; } catch (e) { over = null; }
  const c = over && typeof over === 'object' ? { ...CFG, ...over, ABUSE: { ...CFG.ABUSE, ...(over.ABUSE || {}) }, PAID_POINTS: { ...CFG.PAID_POINTS, ...(over.PAID_POINTS || {}) } } : { ...CFG };
  c.PAID_ON = !!(env && env.DEEPSEEK_KEY) && !c.PAID_OFF;
  return c;
}
