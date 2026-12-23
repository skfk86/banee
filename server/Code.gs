/**
 * بانِي — خادم Gemini على Google Apps Script
 * ------------------------------------------------------------
 * - مفتاح Gemini محفوظ هنا فقط (Script Properties ← GEMINI_KEY)، ولا يصل للتطبيق أبداً.
 * - يقبل فقط مستخدمي بانِي المسجّلين في Firebase.
 * - يتحقق من اشتراك Google Play مباشرة من Google (Play Developer API).
 * - يخصم الرصيد حسب الرموز المستهلكة فعلاً، ويوقف تلقائياً من يتجاوز حدود الغش.
 * - يوقف كل الطلبات إذا تجاوز إنفاق اليوم الحد الذي تحدده.
 */

// ═════════════ الإعدادات ═════════════
var CFG = {
  PROJECT_ID: 'bani-b28a0',
  FIREBASE_API_KEY: 'AIzaSyADAJ2MGzx58Bh-8gudT_JUBmBExYLrn6Q', // مفتاح Firebase العام (ليس سراً)
  PACKAGE_NAME: 'com.alloush.banee',
  // ── Claude: يكتب الكود (الشاشات، الإصلاح، الوكيل، المراجعة) لخطط محددة، وGemini يكمل الباقي ويحلّ محله عند أي عطل
  // يعمل فقط إذا أضفت Script Property باسم CLAUDE_KEY (مفتاح من console.anthropic.com)
  CLAUDE: {
    MODEL: 'claude-sonnet-5-5',
    PRICE: { in: 2.00, out: 10.00, cacheWrite: 2.50, cacheRead: 0.20 }, // دولار لكل مليون رمز
    ONLY: false,                                           // Gemini هو الأساس. true = كل أدوار المشتركين على Claude بلا رجوع إلى Gemini
    FREE_ON_GEMINI: true,                                  // المجاني والتجربة على Gemini المجاني من Google (لا تكلفة عليك)، والمدفوع على Claude
    ROLES: ['screen', 'fixer', 'agent', 'reviewer'],      // (عند ONLY: false) أدوار كتابة الكود ومراجعته فقط
    PLANS: [],                                             // Claude اختياري: أضف هنا الخطط التي تريدها عليه (مثل 'pro', 'business') بعد وضع CLAUDE_KEY
    TESTERS: [],                                           // بريد حسابات تجرّب Claude دائماً؛ الأفضل وضعها في Script Property باسم CLAUDE_TESTERS (المستودع عام)
    DAILY_USD: 5,                                          // سقف إنفاق Claude اليومي للخادم كله
    // عمق التفكير لكل دور: كتابة الشاشات والوكلاء أعلى، والمهام القصيرة (تحليل، محتوى، حكم) أقل
    EFFORT: { screen: 'high', fixer: 'high', agent: 'high', editor: 'high', planner: 'high', stylist: 'high', reviewer: 'medium', tester: 'medium', reqcheck: 'medium', judge: 'low', analyst: 'low', designer: 'medium', content: 'medium', specwriter: 'high' },
    MAX_TOKENS: 32000
  },
  // ── مزوّد متوافق مع OpenAI (DeepSeek افتراضياً): يعمل بإضافة Script Property باسم ALT_KEY. Claude له الأولوية إن كان مفعّلاً
  // راجع اسم الموديل وأسعاره من موقع المزوّد قبل التفعيل؛ القيم هنا افتراضية
  ALT: {
    URL: 'https://api.deepseek.com/chat/completions', MODEL: 'deepseek-chat',
    PRICE: { in: 0.30, out: 1.20 },                        // دولار لكل مليون رمز (عدّلها حسب أسعار المزوّد الحالية)
    ROLES: ['screen', 'fixer', 'agent', 'reviewer'], PLANS: [], DAILY_USD: 5, MAX_TOKENS: 8192
  },
  BUILD_REPO: 'skfk86/banee',  // مستودع عام فيه سير العمل cloud-apk.yml (روابط الـ APK من إصداراته)
  APK_PER_DAY: 3,               // بناء APK سحابي لكل مستخدم يومياً

  POINT_USD: 0.00075,            // قيمة النقطة الواحدة بالدولار
  DAILY_CAP_USD: 1e9,            // المفتاح على خطة Google المجانية: لا تكلفة، والحد هو حصة Google نفسها
  MAX_OUTPUT_TOKENS: 12000,
  MAX_INPUT_CHARS: 600000,       // حد حجم الطلب (≈١٥٠ ألف رمز) حتى لا يتجاوز طلب واحد رصيد صاحبه بكثير      // حتى لا يتجاوز الطلب حد الـ 60 ثانية
  ABUSE: { perMinute: 40, perHour: 300, monthPoints: 66000 }, // لا يصلها أي مستخدم حقيقي
  FREE_MODEL: 'gemini-3.5-flash-lite',
  // ── برنامج المؤسسين: أنت تتحمل تكلفة أول المستخدمين، بميزانية تحددها أنت ولا تتجاوزها أبداً ──
  FOUNDERS: 0,              // ضع رقماً (مثلاً 100) إذا أردت لاحقاً رصيداً مجانياً لأول المستخدمين
  FOUNDER_POINTS: 1500,     // رصيدهم المجاني (يكفي لبناء تطبيق كامل وتجربته)
  FREE_BUDGET_USD: 1e9,     // لا ميزانية: مفتاح الخادم مجاني من Google
  FREE_DAILY_USD: 1e9,
  FREE_REFILL_HOURS: 4,      // نقاط المجاني تتجدد كل ٤ ساعات
  FREE_DAY_POINTS: 250,     // نقاط المجاني اليومية (تتجدد كل يوم) لتوزيع حصة Google المجانية بعدل بين المستخدمين
  // ── قدرات التطبيقات المبنية ──
  NET_PER_HOUR: 120,        // طلبات البيانات الحية لكل مستخدم في الساعة
  APP_AI_PER_HOUR: 20,      // أسئلة الذكاء الاصطناعي لكل مستخدم في كل تطبيق في الساعة (تُخصم من رصيد صاحب التطبيق)
  APP_AI_PER_APP_HOUR: 200, // سقف كل تطبيق في الساعة (يحمي رصيدك من الحسابات المجهولة)
  NET_PER_DAY_ALL: 15000,   // سقف يومي عام للبيانات الحية (يحمي حصة UrlFetch المشتركة مع Gemini)
  APP_AI_MODEL: 'gemini-3.5-flash-lite',
  PUSH_PER_DAY: 10,         // إشعارات يرسلها صاحب التطبيق يومياً
  // ── إعلانات بانِي للمستخدمين غير المشتركين ──
  FREE_APPS_PER_DAY: 1,     // تطبيقات جديدة يومياً للمستخدم المجاني (التعديل والإصلاح بلا حد)
  AD_POINTS: 15,             // نقاط كل إعلان بمكافأة (≈ قيمة الإعلان الفعلية، فلا خسارة). عدّلها بعد معرفة دخلك من AdMob
  AD_PER_DAY: 10,           // أقصى إعلانات بمكافأة لكل حساب يومياً
  AD_MIN_GAP_MS: 20000      // أقل مدة بين مكافأتين (طول الإعلان)
};

// الرصيد الشهري لكل خطة (نقاط). المجانية رصيد مرة واحدة.
var PLANS = {
  free:     { points: 250,   product: null },   // تتجدد يومياً (FREE_DAY_POINTS)
  key:      { points: 750,   product: 'banee_key' }, // على المفتاح العام: ثلاثة أضعاف المجاني كل ٤ ساعات (ومع مفتاحه الخاص بلا نقاط) // مفتاح المستخدم الخاص للبناء؛ والنقاط اليومية للذكاء داخل تطبيقاته المنشورة
  starter:  { points: 4000,  product: 'banee_starter' },
  pro:      { points: 8500,  product: 'banee_pro' },
  business: { points: 22000, product: 'banee_business' }
};
// حزم الرصيد الإضافي (منتجات Google Play استهلاكية)
var PACKS = { banee_credits_small: 1360, banee_credits_large: 4000 };

// أسعار Gemini بالدولار لكل مليون رمز. عدّلها إذا غيّرت Google الأسعار، والخطط تبقى رابحة تلقائياً.
var PRICES = {
  'gemini-3.8-flash':         { in: 0.75, out: 3.75 },
  'gemini-3.7-flash':         { in: 0.75, out: 3.75 },
  'gemini-3.6-flash':         { in: 0.75, out: 3.75 },
  'gemini-3.5-flash':         { in: 1.50, out: 9.00 },
  'gemini-3.5-flash-lite':    { in: 0.30, out: 2.50 },
  'gemini-3.1-flash-lite':    { in: 0.25, out: 1.50 },
  'gemini-flash-latest':      { in: 1.50, out: 9.00 },   // نفترض الأغلى احتياطاً
  'gemini-flash-lite-latest': { in: 0.30, out: 2.50 },
  'gemini-2.5-flash':         { in: 0.30, out: 2.50 },
  'gemini-2.5-flash-lite':    { in: 0.10, out: 0.40 }
};

// الموديل البديل عند الازدحام (بنفس التكلفة أو أرخص)
var FALLBACK = {
  'gemini-3.8-flash': ['gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash'],
  'gemini-3.7-flash': ['gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3.5-flash'],
  'gemini-3.6-flash': ['gemini-3.7-flash', 'gemini-3.8-flash', 'gemini-3.5-flash'],
  'gemini-3.5-flash': ['gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.8-flash'],
  'gemini-flash-latest': ['gemini-3.7-flash', 'gemini-3.6-flash'],
  'gemini-3.5-flash-lite': ['gemini-3.1-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.5-flash', 'gemini-3.6-flash', 'gemini-3.7-flash', 'gemini-3.8-flash'],
  'gemini-flash-lite-latest': ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']
};

// ═════════════ نقطة الدخول ═════════════
function doPost(e) {
  var t0 = Date.now();
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    // تطبيق منشور بمشروع Firebase خاص بصاحبه: يُعرَّف بمفتاح التطبيق، ولا يصل إلا للبيانات الحية والذكاء الاصطناعي
    // التطبيقات المنشورة لها خادمها الخاص (يولّده بانِي وينشره صاحب التطبيق بمفتاحه)، فلا تمر من هنا
    if (req.appKey) return out({ ok: false, error: { code: 'own_server', message: 'هذه الميزة غير مفعّلة من صاحب التطبيق بعد' } });
    if (req.appKey) {
      var ak = prop('ak:' + String(req.appKey).slice(0, 64)); if (!ak) return out({ ok: false, error: { code: 'auth', message: 'التطبيق غير مسجل في بانِي' } });
      ak = JSON.parse(ak);
      var dev = { uid: 'k_' + hash(String(req.appKey) + '|' + String(req.device || '').slice(0, 80)).slice(0, 20), email: 'app:' + ak.appId };
      if (req.op === 'fetch') return out(netFetch(dev, req));
      if (req.op === 'appAsk') { req.appId = 'key:' + req.appKey; return out(appAsk(dev, req, t0)); }
      return out({ ok: false, error: { code: 'bad_request', message: 'غير مسموح' } });
    }
    var user = verifyUser(req.idToken);
    if (!user) return out({ ok: false, error: { code: 'auth', message: 'سجّل دخولك مرة أخرى' } });
    user.planToken = typeof req.planToken === 'string' ? req.planToken.slice(0, 400) : '';
    user.planClaim = typeof req.planClaim === 'string' ? req.planClaim.slice(0, 40) : '';

    if (req.refresh && user.planToken) CacheService.getScriptCache().remove('plan:' + user.uid + ':' + hash(user.planToken).slice(0, 12)); // بعد شراء أو تجديد
    if (req.op === 'balance') return out({ ok: true, credits: creditsView(user, loadState(user)) });
    if (req.op === 'topup') return out(topup(user, req));
    if (req.op === 'ask') return out(askGemini(user, req, t0));
    if (req.op === 'adReward') return out(adReward(user));
    if (req.op === 'regApp') return out(regApp(user, req));
    if (req.op === 'newApp') return out(newApp(user, req));
    if (req.op === 'deleteAccount') { PropertiesService.getScriptProperties().deleteProperty('u:' + user.uid); logRow(user, 'DELETE_ACCOUNT', '', 0, 0, 0); return out({ ok: true }); }
    if (req.op === 'apkBuild') return out(apkBuild(user, req));
    if (req.op === 'apkStatus') return out(apkStatus(user, req));
    if (req.op === 'apkKeybox') return out(apkKeybox(user, req));
    if (req.op === 'playLink') return out(playLink(user, req));
    if (req.op === 'playStatus') { var pl = prop('play:' + user.uid); return out({ ok: true, email: pl ? JSON.parse(pl).e : '' }); }
    if (req.op === 'playUnlink') { PropertiesService.getScriptProperties().deleteProperty('play:' + user.uid); return out({ ok: true }); }
    if (req.op === 'playPublish') return out(playPublish(user, req));
    if (req.op === 'clientErr') { // أخطاء المستخدمين الفعلية (محدودة لكل مستخدم) لتعرفها قبل أن يشتكي أحد
      if (!hit('err:' + user.uid, 20, 3600)) return out({ ok: true });
      try { sheet('errors').appendRow([new Date(), user.uid, user.email, String(req.where || '').slice(0, 80), String(req.msg || '').slice(0, 500), String(req.stack || '').slice(0, 1500), String(req.ua || '').slice(0, 200)]); } catch (e) {}
      return out({ ok: true });
    }
    if (req.op === 'report') { try { sheet('reports').appendRow([new Date(), user.uid, user.email, String(req.appId || ''), String(req.text || '').slice(0, 1500)]); } catch (e) {} return out({ ok: true }); }
    // ── قدرات التطبيقات المبنية ببانِي (يستدعيها مستخدمو تلك التطبيقات) ──
    if (req.op === 'fetch') return out(netFetch(user, req));
    if (req.op === 'appAsk') return out(appAsk(user, req, t0));
    if (req.op === 'push') return out(pushSend(user, req));
    if (req.op === 'fcmApp') return out(fcmApp(user, req));
    return out({ ok: false, error: { code: 'bad_request', message: 'طلب غير معروف' } });
  } catch (err) {
    console.error(err);
    return out({ ok: false, error: { code: 'server', message: 'خطأ في الخادم، حاول مرة أخرى' } });
  }
}
function doGet() { return out({ ok: true, service: 'banee', time: new Date().toISOString() }); }
function out(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
function prop(k) { return PropertiesService.getScriptProperties().getProperty(k); }

// ═════════════ التحقق من المستخدم (Firebase) ═════════════
function verifyUser(idToken) {
  if (!idToken || idToken.length < 100) return null;
  var cache = CacheService.getScriptCache(), ck = 'tok:' + hash(idToken);
  var hit = cache.get(ck); if (hit) return JSON.parse(hit);
  var r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + CFG.FIREBASE_API_KEY, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: idToken }), muteHttpExceptions: true
  });
  if (r.getResponseCode() !== 200) return null;
  var u = (JSON.parse(r.getContentText()).users || [])[0];
  if (!u || !u.localId) return null;
  var user = { uid: u.localId, email: u.email || '' };
  cache.put(ck, JSON.stringify(user), 600);
  return user;
}

// ═════════════ الخطة: من Google Play مباشرة ═════════════
function userPlan(user, token) {
  var cache = CacheService.getScriptCache(), ck = 'plan:' + user.uid + ':' + (token ? hash(token).slice(0, 12) : '-');
  var hit = cache.get(ck); if (hit) return JSON.parse(hit);
  var plan = { name: 'free', period: 'free', why: token ? 'unchecked' : 'no_token' };
  try {
    // رمز الاشتراك يرسله التطبيق، ونتحقق منه هنا مباشرة مع Google Play: لا يمكن تزويره
    if (token) {
      var owner = prop('tokOwner:' + hash(token));
      if (owner && owner !== user.uid) plan.why = 'token_other_user';
      if (!owner || owner === user.uid) {
        PLAY_LAST = '';
        var sub = playGet('purchases/subscriptionsv2/tokens/' + encodeURIComponent(token));
        plan.why = !sub ? 'play_api:' + (PLAY_LAST || '?') : !/SUBSCRIPTION_STATE_(ACTIVE|IN_GRACE_PERIOD)/.test(sub.subscriptionState || '') ? 'state:' + sub.subscriptionState : 'ok';
        var active = sub && /SUBSCRIPTION_STATE_(ACTIVE|IN_GRACE_PERIOD)/.test(sub.subscriptionState || '');
        var acct = sub && sub.externalAccountIdentifiers && sub.externalAccountIdentifiers.obfuscatedExternalAccountId;
        // مكتبة الشراء تُرسل معرّف الحساب مشفّراً (md5) أو لا ترسله: نقبل الشكلين
        var acctOk = !acct || acct === user.uid || acct === md5hex(user.uid);
        if (active && !acctOk) plan.why = 'account_mismatch';
        if (active && acctOk) {
          var item = (sub.lineItems || [])[0] || {};
          var name = planByProduct(item.productId);
          if (!name) plan.why = 'unknown_product:' + item.productId;
          if (name) {
            plan = { name: name, period: String(item.expiryTime || sub.latestOrderId || ''), why: 'ok' };
            if (!owner) PropertiesService.getScriptProperties().setProperty('tokOwner:' + hash(token), user.uid);
          }
        }
      }
    }
  } catch (err) { console.warn('plan check', err); }
  // الرفض بسبب خطأ اتصال بـ Google لا يُحفظ ٦ ساعات: نعيد المحاولة في الطلب التالي
  // سماح مؤقت: إن تعذّر سؤال Google Play (خلل إعداد عندنا لا عند المشترك) نصدّق شراء الجهاز ٣ أيام لكل رمز
  // حتى لا يُعامَل من دفع كمجاني بسبب مشكلة ليست منه. «حالة غير نشطة» من Google لا تدخل هنا أبداً.
  // الحماية: السماح فقط عند خلل صلاحيات أو عطل عند Google (401/403/5xx)، لا عند رمز غير معروف (400/404/410 = رمز مزوّر أو منتهٍ)،
  // ومرة واحدة لكل حساب لا لكل رمز، فلا يتجدد بإرسال رموز عشوائية
  var pl = Number(String(plan.why).split(':')[1] || 0);
  if (plan.name === 'free' && token && /^play_api/.test(plan.why) && (pl === 401 || pl === 403 || pl >= 500) && planByProduct(user.planClaim)) {
    var gk = 'grace:u:' + user.uid, g = Number(prop(gk) || 0);
    if (!g) { g = Date.now(); PropertiesService.getScriptProperties().setProperty(gk, String(g)); }
    if (Date.now() - g < 3 * 864e5) plan = { name: planByProduct(user.planClaim), period: 'grace', why: 'grace' };
  }
  cache.put(ck, JSON.stringify(plan), /^play_api|unchecked|grace/.test(plan.why) ? 60 : 21600);
  return plan;
}
function planByProduct(id) { for (var k in PLANS) if (PLANS[k].product === id) return k; return null; }
var PLAY_LAST = '';
function md5hex(t) { return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, t).map(function(b){ return ('0' + (b & 255).toString(16)).slice(-2); }).join(''); }
function playGet(path) {
  var r = UrlFetchApp.fetch('https://androidpublisher.googleapis.com/androidpublisher/v3/applications/' + CFG.PACKAGE_NAME + '/' + path, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true
  });
  if (r.getResponseCode() !== 200) { PLAY_LAST = r.getResponseCode(); console.warn('play', r.getResponseCode(), r.getContentText().slice(0, 300)); return null; }
  return JSON.parse(r.getContentText());
}

// ═════════════ الرصيد ═════════════
function loadState(user) {
  var token = user.planToken || '';
  var raw = prop('u:' + user.uid);
  var s = raw ? JSON.parse(raw) : null;
  if (!s) {
    var n = Number(prop('usersCount') || 0) + 1;
    PropertiesService.getScriptProperties().setProperty('usersCount', String(n));
    s = { used: 0, bonus: 0, period: '', total: 0, blocked: false, email: user.email, no: n, founder: n <= CFG.FOUNDERS, joined: new Date().toISOString() };
    PropertiesService.getScriptProperties().setProperty('u:' + user.uid, JSON.stringify(s));
  }
  var plan = userPlan(user, token);
  if (plan.name === 'free' || plan.name === 'key') plan = { name: plan.name, period: freeWindow(), why: plan.why }; // رصيد يتجدد كل ٤ ساعات
  if (s.period !== plan.period) { s.period = plan.period; s.used = 0; } // تجديد شهري = رصيد جديد
  s.plan = plan.name; s.planWhy = plan.why || '';
  return s;
}
// نافذة تجديد نقاط المجاني: كل ٤ ساعات بتوقيت UTC+3 (00، 04، 08، 12، 16، 20 بتوقيت الخليج؛ 23، 03، 07… بتوقيت السودان)
function freeWindow(d) { var x = new Date((d || new Date()).getTime() + 3 * 3600000); return 'h' + Utilities.formatDate(x, 'UTC', 'yyyy-MM-dd') + '-' + Math.floor(x.getUTCHours() / CFG.FREE_REFILL_HOURS); }
function nextRefill() { var x = new Date(Date.now() + 3 * 3600000), h = (Math.floor(x.getUTCHours() / CFG.FREE_REFILL_HOURS) + 1) * CFG.FREE_REFILL_HOURS; x.setUTCHours(h, 0, 0, 0); return x.getTime() - 3 * 3600000; }
function saveState(user, s) { PropertiesService.getScriptProperties().setProperty('u:' + user.uid, JSON.stringify(s)); }
function planPoints(s) { return s.plan === 'free' ? CFG.FREE_DAY_POINTS : s.plan === 'key' ? Math.max(CFG.FREE_DAY_POINTS, PLANS.key.points) : PLANS[s.plan].points; } // مشترك «مفتاحك» بلا مفتاح بعد لا يقل عن المجاني
function creditsView(user, s) {
  var allow = planPoints(s);
  var today = Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd');
  return { planWhy: s.planWhy || '', adsLeft: s.plan === 'free' ? Math.max(0, CFG.AD_PER_DAY - (s.adDay === today ? s.adN || 0 : 0)) : 0, adPoints: CFG.AD_POINTS, plan: s.plan, founder: !!s.founder, no: s.no || 0, allowance: allow, used: Math.round(s.used), bonus: Math.round(s.bonus || 0), remaining: Math.max(0, Math.round(allow - s.used + (s.bonus || 0))), blocked: !!s.blocked, refillAt: s.plan === 'free' ? nextRefill() : 0, at: Date.now() };
}

// ═════════════ الطلب إلى Gemini ═════════════
function askGemini(user, req, t0) {
  // سؤال Google Play عن الاشتراك (اتصال شبكة) يتم قبل القفل العام ويُحفظ في الذاكرة المؤقتة، فلا ينتظره بقية المستخدمين
  try { userPlan(user, user.planToken || ''); } catch (e) {}
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  var s, now = new Date();
  try {
    s = loadState(user);
    if (s.blocked) return { ok: false, error: { code: 'blocked', message: 'أُوقف حسابك لاستخدام غير طبيعي. تواصل مع الدعم.' } };
    var day = Utilities.formatDate(now, 'UTC', 'yyyy-MM-dd');
    var spent = Number(prop('day:' + day) || 0);
    if (spent >= CFG.DAILY_CAP_USD) return { ok: false, error: { code: 'daily_cap', message: 'الخادم المجاني يواجه ضغطاً كبيراً الآن. مشروعك محفوظ، وتستطيع المتابعة من حيث توقفت لاحقاً، أو اشترك بمفتاحك الخاص لتبني الآن بلا انتظار.' } };
    var v = creditsView(user, s);
    if (v.remaining <= 0) return { ok: false, error: { code: 'no_credits', message: 'نفد رصيدك' }, credits: v };
    // المجانيون (الذين لا رصيد إضافي مدفوع لهم) يُصرف عليهم من ميزانيتك المحددة فقط
    if (s.plan === 'free' && !(s.bonus > 0)) {
      if (Number(prop('free:total') || 0) >= CFG.FREE_BUDGET_USD) return { ok: false, error: { code: 'free_ended', message: 'انتهت المقاعد المجانية. اشترك لتكمل البناء من حيث توقف.' }, credits: v };
      if (Number(prop('freeday:' + day) || 0) >= CFG.FREE_DAILY_USD) return { ok: false, error: { code: 'free_day', message: 'الخادم المجاني يواجه ضغطاً كبيراً الآن. مشروعك محفوظ، وتستطيع المتابعة من حيث توقفت لاحقاً، أو اشترك بمفتاحك الخاص لتبني الآن بلا انتظار.' }, credits: v };
    }
    // حدود الغش: لا يصلها استخدام حقيقي
    var mk = Utilities.formatDate(now, 'UTC', 'yyyyMMddHHmm'), hk = mk.slice(0, 10);
    if (s.mk !== mk) { s.mk = mk; s.mc = 0; }
    if (s.hk !== hk) { s.hk = hk; s.hc = 0; }
    s.mc++; s.hc++;
    if (s.mc > CFG.ABUSE.perMinute || s.hc > CFG.ABUSE.perHour || s.used > CFG.ABUSE.monthPoints) {
      s.blocked = true; s.blockedAt = now.toISOString(); s.blockReason = 'min=' + s.mc + ' hour=' + s.hc + ' used=' + Math.round(s.used);
      saveState(user, s); logRow(user, 'BLOCKED', s.blockReason, 0, 0, 0);
      return { ok: false, error: { code: 'blocked', message: 'أُوقف حسابك لاستخدام غير طبيعي. تواصل مع الدعم.' } };
    }
    saveState(user, s);
  } finally { lock.releaseLock(); }

  // Claude لأدوار الكود في الخطط المحددة؛ عند أي فشل أو رفض أو تجاوز السقف نكمل بـ Gemini كالمعتاد
  var cl = useClaude(s, req, user) ? claudeAsk(req) : null;
  if (cl) return chargeAndReturn(user, req, cl.data, CFG.CLAUDE.MODEL, cl.inT, cl.outT, cl.usd, t0, true);
  if (CFG.CLAUDE.ONLY && !(CFG.CLAUDE.FREE_ON_GEMINI && CFG.CLAUDE.PLANS.indexOf(s.plan) < 0)) {
    if (!prop('CLAUDE_KEY')) return { ok: false, error: { code: 'server', message: 'الخادم غير مهيأ: أضف CLAUDE_KEY في خصائص السكربت' } };
    var capped = Number(prop('claudeday:' + Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd')) || 0) >= CFG.CLAUDE.DAILY_USD;
    return { ok: false, error: { code: capped ? 'daily_cap' : 'busy', message: capped ? 'وصل الخادم سقف اليوم. مشروعك محفوظ، أكمل غداً أو بمفتاح Claude الخاص بك.' : 'تعذّر الرد من Claude الآن، اضغط متابعة بعد لحظات' } };
  }
  var alt = !cl && useProvider(CFG.ALT, 'ALT_KEY', 'ALT_TESTERS', 'altday:', s, req, user) ? altAsk(req) : null;
  if (alt) return chargeAndReturn(user, req, alt.data, CFG.ALT.MODEL, alt.inT, alt.outT, alt.usd, t0, true);

  // الموديل: المجانية على موديل اقتصادي، والباقي من القائمة المسموحة فقط
  var model = s.plan === 'free' || s.plan === 'key' ? CFG.FREE_MODEL : (PRICES[req.model] ? req.model : 'gemini-3.7-flash');
  var reqSize = JSON.stringify(req.contents || []).length + JSON.stringify(req.systemInstruction || '').length;
  if (reqSize > CFG.MAX_INPUT_CHARS) return { ok: false, error: { code: 'too_big', message: 'المحادثة طويلة جداً. ابدأ محادثة جديدة أو قلّل حجم الملفات المرسلة.' } };
  var gc = req.generationConfig || {};
  gc.maxOutputTokens = Math.min(Number(gc.maxOutputTokens) || CFG.MAX_OUTPUT_TOKENS, CFG.MAX_OUTPUT_TOKENS);
  var body = { contents: req.contents, generationConfig: gc };
  if (req.systemInstruction) body.systemInstruction = req.systemInstruction;

  // إذا كان الموديل مزدحماً (503/429/500) ننتقل تلقائياً لموديل بديل، فلا يشعر المستخدم بشيء
  // حصة Google المجانية لكل موديل منفصلة: الموديل الذي انتهت حصته اليوم يُتخطى حتى الغد
  var cacheD = CacheService.getScriptCache(), today = Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd');
  var chain = [model].concat((FALLBACK[model] || []).filter(function(m){ return PRICES[m]; })).filter(function(m){ return !cacheD.get('dead:' + today + ':' + m); }), r, code, data;
  if (!chain.length) return { ok: false, error: { code: 'free_day', message: 'الخادم المجاني يواجه ضغطاً كبيراً الآن. مشروعك محفوظ، وتستطيع المتابعة من حيث توقفت لاحقاً، أو اشترك بمفتاحك الخاص لتبني الآن بلا انتظار.' } };
  for (var ci = 0; ci < chain.length; ci++) {
    model = chain[ci];
    try {
      r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
        method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true,
        headers: { 'x-goog-api-key': prop('GEMINI_KEY') }
      });
    } catch (err) {
      if (Date.now() - t0 > 40000 || ci === chain.length - 1) return { ok: false, error: { code: 'timeout', message: 'استغرق الطلب وقتاً طويلاً، سنعيد المحاولة' } };
      continue;
    }
    code = r.getResponseCode();
    try { data = JSON.parse(r.getContentText()); } catch (e2) { data = {}; }
    if (code === 429 && (/PerDay|per ?day/i.test(r.getContentText()) || !/PerMinute|per ?minute|retry in|retryDelay/i.test(r.getContentText()))) cacheD.put('dead:' + today + ':' + model, '1', 21600);
    if (!(code === 503 || code === 429 || code === 500 || code === 404) || Date.now() - t0 > 40000) break;
    console.warn('busy', model, code);
  }
  if (code !== 200) {
    if (code === 429 && chain.every(function(m){ return cacheD.get('dead:' + today + ':' + m); })) return { ok: false, error: { code: 'free_day', message: 'الخادم المجاني يواجه ضغطاً كبيراً الآن. مشروعك محفوظ، وتستطيع المتابعة من حيث توقفت لاحقاً، أو اشترك بمفتاحك الخاص لتبني الآن بلا انتظار.' } };
    var busy = code === 429 || code === 503 || code === 500 || code === 404;
    return { ok: false, error: { code: busy ? 'busy' : 'gemini', status: code, message: (data.error && data.error.message) || 'خطأ من Gemini' }, model: model };
  }

  // الخصم حسب الاستهلاك الفعلي (رموز التفكير تُحسب كمخرجات)
  var u = data.usageMetadata || {}, p = PRICES[model];
  var inT = u.promptTokenCount || 0, outT = (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0);
  return chargeAndReturn(user, req, data, model, inT, outT, (inT * p.in + outT * p.out) / 1e6, t0, false);
}
function chargeAndReturn(user, req, data, model, inT, outT, usd, t0, isClaude) {
  var pts = usd / CFG.POINT_USD, s;
  var lock2 = LockService.getScriptLock(); lock2.waitLock(10000);
  try {
    var s2 = loadState(user);
    var fromPlan = Math.min(pts, Math.max(0, planPoints(s2) - s2.used));
    s2.used += pts; if (pts > fromPlan) { s2.bonus = Math.max(0, (s2.bonus || 0) - (pts - fromPlan)); s2.used -= (pts - fromPlan); }
    s2.total = (s2.total || 0) + 1; s2.email = user.email; s2.last = new Date().toISOString();
    saveState(user, s2);
    var today = Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd'), dk = 'day:' + today;
    PropertiesService.getScriptProperties().setProperty(dk, String(Number(prop(dk) || 0) + usd));
    if (s2.plan === 'free' && fromPlan > 0) {
      var freeUsd = usd * fromPlan / pts;
      PropertiesService.getScriptProperties().setProperty('free:total', String(Number(prop('free:total') || 0) + freeUsd));
      PropertiesService.getScriptProperties().setProperty('freeday:' + today, String(Number(prop('freeday:' + today) || 0) + freeUsd));
    }
    s = s2;
  } finally { lock2.releaseLock(); }
  logRow(user, model, req.role || '', inT, outT, usd);
  try { cleanupProps(); } catch (e) {}
  return { ok: true, data: data, model: model, cost: { points: Math.round(pts), ms: Date.now() - t0 }, credits: creditsView(user, s) };
}

// ═════════════ Claude (Anthropic Messages API عبر HTTP مباشرة، فلا توجد مكتبة رسمية لـ Apps Script) ═════════════
function useClaude(s, req, user) {
  if (!prop('CLAUDE_KEY')) return false;
  var testers = CFG.CLAUDE.TESTERS.concat(String(prop('CLAUDE_TESTERS') || '').split(/[\s,]+/)).map(function(x){ return String(x).trim().toLowerCase(); }).filter(Boolean);
  var tester = user && testers.indexOf(String(user.email || '').toLowerCase()) > -1;
  if (CFG.CLAUDE.ONLY) {
    if (CFG.CLAUDE.FREE_ON_GEMINI && !tester && CFG.CLAUDE.PLANS.indexOf(s.plan) < 0) return false;
    return Number(prop('claudeday:' + Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd')) || 0) < CFG.CLAUDE.DAILY_USD;
  }
  if (CFG.CLAUDE.ROLES.indexOf(req.role) < 0 || (!tester && CFG.CLAUDE.PLANS.indexOf(s.plan) < 0)) return false;
  var day = Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd');
  return Number(prop('claudeday:' + day) || 0) < CFG.CLAUDE.DAILY_USD;
}
function useProvider(C, keyProp, testersProp, dayPrefix, s, req, user) {
  if (!prop(keyProp)) return false;
  var testers = String(prop(testersProp) || '').split(/[\s,]+/).map(function(x){ return x.trim().toLowerCase(); }).filter(Boolean);
  var tester = user && testers.indexOf(String(user.email || '').toLowerCase()) > -1;
  if (C.ROLES.indexOf(req.role) < 0 || (!tester && C.PLANS.indexOf(s.plan) < 0)) return false;
  return Number(prop(dayPrefix + Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd')) || 0) < C.DAILY_USD;
}
// مزوّد متوافق مع OpenAI (chat/completions): نفس التحويل من صيغة Gemini وإليها
function altAsk(req) {
  var C = CFG.ALT, txt = function(c){ return ((c && c.parts) || []).map(function(p){ return p.text || ''; }).join(''); };
  var json = req.generationConfig && req.generationConfig.responseMimeType === 'application/json';
  var messages = [{ role: 'system', content: txt(req.systemInstruction) + (json ? '\n\nأعد JSON صالحاً فقط.' : '') }]
    .concat((req.contents || []).map(function(c){ return { role: c.role === 'model' ? 'assistant' : 'user', content: txt(c) }; }));
  var body = { model: C.MODEL, messages: messages, max_tokens: C.MAX_TOKENS };
  if (json) body.response_format = { type: 'json_object' };
  var r;
  try { r = UrlFetchApp.fetch(C.URL, { method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + prop('ALT_KEY') } }); }
  catch (e) { console.warn('alt fetch', e); return null; }
  var d; try { d = JSON.parse(r.getContentText()); } catch (e) { return null; }
  if (r.getResponseCode() !== 200) { console.warn('alt', r.getResponseCode(), (d.error && d.error.message) || ''); return null; }
  var ch = (d.choices || [])[0] || {}, text = (ch.message && ch.message.content) || '';
  if (!text) return null;
  var u = d.usage || {}, inT = u.prompt_tokens || 0, outT = u.completion_tokens || 0, usd = (inT * C.PRICE.in + outT * C.PRICE.out) / 1e6;
  var ck = 'altday:' + Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd');
  PropertiesService.getScriptProperties().setProperty(ck, String(Number(prop(ck) || 0) + usd));
  return { inT: inT, outT: outT, usd: usd, data: { candidates: [{ content: { role: 'model', parts: [{ text: text }] }, finishReason: ch.finish_reason === 'length' ? 'MAX_TOKENS' : 'STOP' }],
    usageMetadata: { promptTokenCount: inT, candidatesTokenCount: outT } } };
}
// يحوّل طلب بصيغة Gemini (systemInstruction/contents) إلى Claude، ويعيد الرد بصيغة Gemini حتى لا يتغير التطبيق
function claudeAsk(req) {
  var txt = function(c){ return ((c && c.parts) || []).map(function(p){ return p.text || ''; }).join(''); };
  // الصور (لقطات الشاشات للحكم البصري وعين المساعد) تُمرَّر لـ Claude كـ image blocks
  var blocks = function(c){
    var imgs = ((c && c.parts) || []).filter(function(p){ return p.inline_data && p.inline_data.data; })
      .map(function(p){ return { type: 'image', source: { type: 'base64', media_type: p.inline_data.mime_type || 'image/jpeg', data: p.inline_data.data } }; });
    var t = txt(c); return imgs.length ? imgs.concat(t ? [{ type: 'text', text: t }] : []) : t;
  };
  var messages = (req.contents || []).map(function(c){ return { role: c.role === 'model' ? 'assistant' : 'user', content: blocks(c) }; })
    .filter(function(m){ return m.content && m.content.length; });
  if (!messages.length || messages[0].role !== 'user') return null;
  var json = req.generationConfig && req.generationConfig.responseMimeType === 'application/json';
  var system = txt(req.systemInstruction) + (json ? '\n\nأعد JSON صالحاً فقط، بلا أي نص قبله أو بعده وبلا ```.' : '');
  var body = {
    model: CFG.CLAUDE.MODEL, max_tokens: CFG.CLAUDE.MAX_TOKENS,
    system: system, messages: messages,
    cache_control: { type: 'ephemeral' },                       // تعليمات الأدوار الطويلة تتكرر بين الشاشات: تُقرأ من الذاكرة بسعر أقل
    output_config: { effort: CFG.CLAUDE.EFFORT[req.role] || 'medium' },
    fallbacks: 'default'                                        // إن رفض النموذج طلباً لأسباب السلامة يكمله نموذج بديل تلقائياً
  };
  var r;
  try {
    r = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
      method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true,
      headers: { 'x-api-key': prop('CLAUDE_KEY'), 'anthropic-version': '2023-06-01', 'anthropic-beta': 'server-side-fallback-2026-07-01' }
    });
  } catch (e) { console.warn('claude fetch', e); return null; }
  var code = r.getResponseCode(), d;
  try { d = JSON.parse(r.getContentText()); } catch (e) { return null; }
  if (code !== 200) { console.warn('claude', code, (d.error && d.error.message) || ''); return null; }
  if (d.stop_reason === 'refusal') { console.warn('claude refusal', JSON.stringify(d.stop_details || {})); return null; }
  var text = (d.content || []).filter(function(b){ return b.type === 'text'; }).map(function(b){ return b.text; }).join('');
  if (!text) return null;
  var u = d.usage || {}, P = CFG.CLAUDE.PRICE;
  var inT = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0), outT = u.output_tokens || 0;
  var usd = ((u.input_tokens || 0) * P.in + (u.cache_creation_input_tokens || 0) * P.cacheWrite + (u.cache_read_input_tokens || 0) * P.cacheRead + outT * P.out) / 1e6;
  var day = Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd'), ck = 'claudeday:' + day;
  PropertiesService.getScriptProperties().setProperty(ck, String(Number(prop(ck) || 0) + usd));
  return { inT: inT, outT: outT, usd: usd, data: {
    candidates: [{ content: { role: 'model', parts: [{ text: text }] }, finishReason: d.stop_reason === 'max_tokens' ? 'MAX_TOKENS' : 'STOP' }],
    usageMetadata: { promptTokenCount: inT, candidatesTokenCount: outT }
  } };
}

// ═════════════ قدرات التطبيقات المبنية ═════════════
// ═════════════ APK سحابي: GitHub Actions يبني ملف المستخدم وينشره كإصدار ═════════════
// يتطلب Script Property باسم GH_TOKEN: رمز GitHub (fine-grained) لمستودع BUILD_REPO بصلاحية Contents: Read & write
function gh(path, method, body) {
  var r = UrlFetchApp.fetch('https://api.github.com/repos/' + CFG.BUILD_REPO + path, {
    method: method || 'get', contentType: 'application/json', payload: body ? JSON.stringify(body) : undefined, muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + prop('GH_TOKEN'), Accept: 'application/vnd.github+json' }
  });
  return { code: r.getResponseCode(), json: (function(){ try { return JSON.parse(r.getContentText() || 'null'); } catch (e) { return null; } })() };
}
function apkBuild(user, req) {
  var id = String(req.id || '');
  if (!/^[a-zA-Z0-9]{20}$/.test(id)) return { ok: false, error: { code: 'bad_request', message: 'طلب غير صالح' } };
  if (!prop('GH_TOKEN')) return { ok: false, error: { code: 'off', message: 'البناء السحابي غير مفعّل بعد، حمّل المشروع وابنه من GitHub' } };
  var d = fsDoc('apk/' + id); // مستند عام القراءة: نتأكد أن صاحبه هو الطالب
  if (!d || fsVal(d.fields && d.fields.owner) !== user.uid) return { ok: false, error: { code: 'bad_request', message: 'لم نجد ملفات التطبيق، أعد المحاولة' } };
  if (!hit('apk:' + user.uid + ':' + Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd'), CFG.APK_PER_DAY, 86400))
    return { ok: false, error: { code: 'apk_day', message: 'وصلت حد البناء السحابي اليوم (' + CFG.APK_PER_DAY + ')، جرّب غداً' } };
  // store: حزمة Google Play موقّعة (AAB). k مفتاح تشفير لمرة واحدة يحمي ملف التوقيع في الإصدار العام، ولا يُخزَّن هنا
  var mode = req.mode === 'store' ? 'store' : 'apk', k = /^[0-9a-f]{64}$/.test(String(req.k || '')) ? String(req.k) : '';
  if (mode === 'store' && !k) return { ok: false, error: { code: 'bad_request', message: 'طلب غير صالح' } };
  var r = gh('/dispatches', 'post', { event_type: 'apk', client_payload: { id: id, mode: mode, k: k } });
  if (r.code !== 204) { console.warn('dispatch', r.code, JSON.stringify(r.json)); return { ok: false, error: { code: 'server', message: 'تعذّر بدء البناء، حاول بعد قليل' } }; }
  logRow(user, 'APK', id, 0, 0, 0);
  return { ok: true };
}
function apkStatus(user, req) {
  var id = String(req.id || '');
  if (!/^[a-zA-Z0-9]{20}$/.test(id)) return { ok: false, error: { code: 'bad_request', message: 'طلب غير صالح' } };
  var rel = gh('/releases/tags/apk-' + id);
  if (rel.code === 200 && rel.json && rel.json.assets && rel.json.assets.length) {
    var files = {}; rel.json.assets.forEach(function(a){ files[a.name] = a.browser_download_url; });
    return { ok: true, state: 'ready', url: files['app.apk'] || rel.json.assets[0].browser_download_url, files: files };
  }
  var runs = gh('/actions/runs?event=repository_dispatch&per_page=30');
  var run = ((runs.json && runs.json.workflow_runs) || []).filter(function(x){ return x.display_title === 'apk ' + id; })[0];
  if (run && run.status === 'completed' && run.conclusion !== 'success') return { ok: true, state: 'failed' };
  return { ok: true, state: run ? 'building' : 'queued' };
}
// ملف التوقيع المشفّر (صغير): المتصفح لا يستطيع جلبه من GitHub مباشرة (CORS)، فنمرره كما هو. التشفير بمفتاح لا يعرفه الخادم
function apkKeybox(user, req) {
  var id = String(req.id || ''); if (!/^[a-zA-Z0-9]{20}$/.test(id)) return { ok: false, error: { code: 'bad_request', message: 'طلب غير صالح' } };
  var d = fsDoc('apk/' + id); if (!d || fsVal(d.fields && d.fields.owner) !== user.uid) return { ok: false, error: { code: 'bad_request', message: 'غير مسموح' } };
  var rel = gh('/releases/tags/apk-' + id), a = rel.json && (rel.json.assets || []).filter(function(x){ return x.name === 'keybox.enc'; })[0];
  if (!a) return { ok: true, keybox: '' };
  var r = UrlFetchApp.fetch(a.browser_download_url, { muteHttpExceptions: true, followRedirects: true });
  if (r.getResponseCode() !== 200 || r.getBlob().getBytes().length > 20000) return { ok: false, error: { code: 'server', message: 'تعذّر جلب ملف التوقيع' } };
  return { ok: true, keybox: Utilities.base64Encode(r.getBlob().getBytes()) };
}
// ═════════════ النشر على حساب Google Play الخاص بالمستخدم (مفتاح خدمة يملكه هو) ═════════════
// المفتاح يُحفظ في خصائص السكربت باسم المستخدم فقط ولا يُرسل لأي مكان إلا Google، ولا يُستخدم إلا بطلبه ولتطبيقاته
function saToken(sa) {
  var b64 = function(o){ return Utilities.base64EncodeWebSafe(typeof o === 'string' ? o : JSON.stringify(o)).replace(/=+$/, ''); };
  var now = Math.floor(Date.now() / 1000);
  var head = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3500 });
  var sig = Utilities.base64EncodeWebSafe(Utilities.computeRsaSha256Signature(head, sa.private_key)).replace(/=+$/, '');
  var r = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', { method: 'post', muteHttpExceptions: true,
    payload: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: head + '.' + sig } });
  var j = {}; try { j = JSON.parse(r.getContentText()); } catch (e) {}
  return j.access_token || null;
}
function playLink(user, req) {
  var sa; try { sa = JSON.parse(String(req.key || '')); } catch (e) {}
  if (!sa || sa.type !== 'service_account' || !/^[^@\s]+@[^@\s]+\.iam\.gserviceaccount\.com$/.test(sa.client_email || '') || !/BEGIN PRIVATE KEY/.test(sa.private_key || ''))
    return { ok: false, error: { code: 'bad_key', message: 'هذا ليس ملف مفتاح خدمة صالحاً. حمّل ملف JSON من Google Cloud ← حسابات الخدمة ← المفاتيح' } };
  var tok; try { tok = saToken(sa); } catch (e) { tok = null; }
  if (!tok) return { ok: false, error: { code: 'bad_key', message: 'رفضت Google هذا المفتاح. تأكد أنه حديث ولم يُحذف من Google Cloud' } };
  PropertiesService.getScriptProperties().setProperty('play:' + user.uid, JSON.stringify({ e: sa.client_email, k: sa.private_key, p: sa.project_id || '', at: Date.now() }));
  return { ok: true, email: sa.client_email };
}
function playApi(tok, method, path, body, upload) {
  var r = UrlFetchApp.fetch('https://androidpublisher.googleapis.com/' + (upload ? 'upload/' : '') + 'androidpublisher/v3/applications/' + path, {
    method: method, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + tok },
    contentType: upload ? 'application/octet-stream' : 'application/json', payload: upload ? body : (body ? JSON.stringify(body) : null) });
  var j = {}; try { j = JSON.parse(r.getContentText() || '{}'); } catch (e) {}
  return { code: r.getResponseCode(), json: j };
}
function playPublish(user, req) {
  var raw = prop('play:' + user.uid); if (!raw) return { ok: false, error: { code: 'not_linked', message: 'اربط حساب Google Play أولاً' } };
  var id = String(req.id || ''), pkg = String(req.pkg || ''), track = ['internal', 'alpha', 'beta', 'production'].indexOf(req.track) > -1 ? req.track : 'internal';
  if (!/^[a-zA-Z0-9]{20}$/.test(id) || !/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(pkg)) return { ok: false, error: { code: 'bad_request', message: 'طلب غير صالح' } };
  var d = fsDoc('apk/' + id); if (!d || fsVal(d.fields && d.fields.owner) !== user.uid) return { ok: false, error: { code: 'bad_request', message: 'غير مسموح' } };
  var rel = gh('/releases/tags/apk-' + id), asset = rel.json && (rel.json.assets || []).filter(function(x){ return x.name === 'app.aab'; })[0];
  if (!asset) return { ok: false, error: { code: 'no_aab', message: 'لم نجد ملف AAB لهذا البناء، ابنِ حزمة Google Play أولاً' } };
  var sa = JSON.parse(raw), tok = saToken({ client_email: sa.e, private_key: sa.k });
  if (!tok) return { ok: false, error: { code: 'bad_key', message: 'مفتاح الربط لم يعد صالحاً، اربط حسابك من جديد' } };
  var aab = UrlFetchApp.fetch(asset.browser_download_url, { followRedirects: true, muteHttpExceptions: true });
  if (aab.getResponseCode() !== 200) return { ok: false, error: { code: 'server', message: 'تعذّر جلب ملف AAB' } };
  var ed = playApi(tok, 'post', pkg + '/edits', {});
  var why = function(r){ var m = (r.json && r.json.error && r.json.error.message) || ''; 
    if (/version ?code.*(already|used)/i.test(m)) return 'رقم الإصدار هذا مرفوع من قبل. ابنِ حزمة جديدة (يزيد الرقم تلقائياً) ثم ارفعها.';
    if (/not found|No application was found/i.test(m) || r.code === 404) return 'التطبيق ' + pkg + ' غير موجود في حسابك بعد. Google تشترط رفع أول نسخة يدوياً: أنشئ التطبيق في Play Console وارفع ملف AAB مرة واحدة، وبعدها يرفع بانِي كل التحديثات.';
    if (r.code === 401 || r.code === 403) return 'حساب الخدمة ' + sa.e + ' ليس له صلاحية على هذا التطبيق. أضفه في Play Console ← المستخدمون والأذونات بصلاحية «إصدار التطبيقات».';
    return 'رفضت Google الرفع: ' + m.slice(0, 200); };
  if (ed.code !== 200 || !ed.json.id) return { ok: false, error: { code: 'play', message: why(ed) } };
  var up = playApi(tok, 'post', pkg + '/edits/' + ed.json.id + '/bundles?uploadType=media', aab.getBlob().getBytes(), true);
  if (up.code !== 200 || !up.json.versionCode) return { ok: false, error: { code: 'play', message: why(up) } };
  var tr = playApi(tok, 'put', pkg + '/edits/' + ed.json.id + '/tracks/' + track, { track: track, releases: [{ versionCodes: [String(up.json.versionCode)], status: 'completed',
    releaseNotes: [{ language: 'ar', text: String(req.notes || 'تحسينات وإصلاحات').slice(0, 480) }] }] });
  // تطبيق لم يُنشر بعد (مسودة): Google لا تقبل إلا إصداراً بحالة draft، فيكمله المستخدم من Play Console بضغطة
  var draft = false;
  if (tr.code !== 200 && /draft/i.test((tr.json.error && tr.json.error.message) || '')) {
    draft = true;
    tr = playApi(tok, 'put', pkg + '/edits/' + ed.json.id + '/tracks/' + track, { track: track, releases: [{ versionCodes: [String(up.json.versionCode)], status: 'draft' }] });
  }
  if (tr.code !== 200) return { ok: false, error: { code: 'play', message: why(tr) } };
  var cm = playApi(tok, 'post', pkg + '/edits/' + ed.json.id + ':commit', {});
  if (cm.code !== 200) return { ok: false, error: { code: 'play', message: why(cm) } };
  logRow(user, 'PLAY', pkg + ' v' + up.json.versionCode + ' ' + track, 0, 0, 0);
  return { ok: true, versionCode: up.json.versionCode, track: track, draft: draft };
}
// تنظيف يومي للعدّادات القديمة: خصائص السكربت محدودة الحجم (~٥٠٠ك.ب) والعدّادات اليومية كانت تتراكم بلا نهاية
function cleanupProps() {
  var P = PropertiesService.getScriptProperties(), today = Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd');
  if (P.getProperty('cleanDay') === today) return 0;
  P.setProperty('cleanDay', today);
  var cut = Utilities.formatDate(new Date(Date.now() - 14 * 864e5), 'UTC', 'yyyy-MM-dd'), n = 0;
  P.getKeys().forEach(function(k){
    var m = /^(day|claudeday|freeday|altday):(\d{4}-\d{2}-\d{2})$/.exec(k);
    if (m && m[2] < cut) { P.deleteProperty(k); n++; }
  });
  return n;
}
function hit(key, limit, ttl) {
  var c = CacheService.getScriptCache(), n = Number(c.get(key) || 0) + 1;
  c.put(key, String(n), ttl); return n <= limit;
}
function fsDoc(path, idToken) {
  var r = UrlFetchApp.fetch('https://firestore.googleapis.com/v1/projects/' + CFG.PROJECT_ID + '/databases/(default)/documents/' + path + (idToken ? '' : '?key=' + CFG.FIREBASE_API_KEY), {
    headers: idToken ? { Authorization: 'Bearer ' + idToken } : {}, muteHttpExceptions: true
  });
  if (r.getResponseCode() !== 200) return null;
  return JSON.parse(r.getContentText());
}
function fsVal(v) {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue; if ('integerValue' in v) return Number(v.integerValue); if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue; if ('mapValue' in v) { var o = {}, f = v.mapValue.fields || {}; for (var k in f) o[k] = fsVal(f[k]); return o; }
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fsVal); return null;
}
function appMeta(appId) {
  if (!/^[\w-]{3,80}$/.test(appId || '')) return null;
  var c = CacheService.getScriptCache(), k = 'appm:' + appId, hitv = c.get(k);
  if (hitv) return JSON.parse(hitv);
  var d = fsDoc('apps/' + appId); if (!d || !d.fields) return null;
  var m = { owner: fsVal(d.fields.owner), name: fsVal(d.fields.name) };
  c.put(k, JSON.stringify(m), 600); return m;
}

// ١) بيانات حية من الإنترنت عبر الخادم (يتجاوز قيود CORS في الجوال)
// حماية SSRF: https فقط، منفذ قياسي، ومنع العناوين الداخلية والصيغ الرقمية الملتوية (نفس قواعد www/core/research.js)
function safeNetUrl(raw) {
  var m = /^https:\/\/([^\/?#@\s]+)(?::(\d+))?(?:[\/?#][^\s]*)?$/i.exec(String(raw || ''));
  if (!m || /@/.test(String(raw).split(/[\/?#]/)[2] || '')) return null;
  var h = m[1].toLowerCase().replace(/:\d+$/, ''), port = (/:(\d+)$/.exec(m[1]) || [])[1] || m[2];
  if (port && port !== '443' && port !== '8443') return null;
  if (h.indexOf('.') < 0 || /^\[|^\d+$|^0x/i.test(h) || /(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa)$/.test(h) || /metadata/.test(h)) return null;
  var ip = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (ip) { var a = +ip[1], b = +ip[2]; if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) return null; }
  else if (/^[\d.]+$/.test(h)) return null;
  return raw;
}
function netFetch(user, req) {
  var url = safeNetUrl(req.url);
  if (!url) return { ok: false, error: { code: 'bad_url', message: 'رابط غير مسموح: https لعنوان عام فقط' } };
  if (!hit('net:' + user.uid + ':' + Utilities.formatDate(new Date(), 'UTC', 'yyyyMMddHH'), CFG.NET_PER_HOUR, 3700)) return { ok: false, error: { code: 'rate', message: 'طلبات كثيرة، حاول بعد قليل' } };
  var c = CacheService.getScriptCache(), ck = 'net:' + hash(url), cached = c.get(ck);
  if (cached) return JSON.parse(cached);
  if (!hit('netall:' + Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd'), CFG.NET_PER_DAY_ALL, 90000)) return { ok: false, error: { code: 'rate', message: 'الخدمة تواجه ضغطاً الآن، حاول بعد قليل' } };
  // التحويلات تُتبع يدوياً (حتى ٣) ويُفحص كل رابط، حتى لا يقود تحويل إلى عنوان داخلي
  var r, hop = url;
  try {
    for (var n = 0; n < 4; n++) {
      r = UrlFetchApp.fetch(hop, { muteHttpExceptions: true, followRedirects: false, headers: { 'User-Agent': 'Banee/1.0', Accept: 'text/html, application/json, text/plain, */*' } });
      var code = r.getResponseCode(); if (code < 300 || code >= 400) break;
      var hd = r.getHeaders() || {}, loc = hd.Location || hd.location; if (!loc) break;
      if (!/^https?:/i.test(loc)) loc = hop.replace(/^(https:\/\/[^\/]+).*$/, '$1') + (loc.charAt(0) === '/' ? loc : '/' + loc);
      hop = safeNetUrl(loc); if (!hop) return { ok: false, error: { code: 'bad_url', message: 'تحويل إلى رابط غير مسموح' } };
      if (n === 3) return { ok: false, error: { code: 'net', message: 'تحويلات كثيرة' } };
    }
  }
  catch (e) { return { ok: false, error: { code: 'net', message: 'تعذّر الوصول للمصدر' } }; }
  var body = r.getContentText(), type = String((r.getHeaders() || {})['Content-Type'] || (r.getHeaders() || {})['content-type'] || '');
  if (body.length > 300000) body = body.slice(0, 300000);
  var res = { ok: r.getResponseCode() < 400, status: r.getResponseCode(), type: type, body: body };
  var ttl = Math.max(60, Math.min(3600, Number(req.ttl) || 600));
  if (res.ok && body.length < 90000) try { c.put(ck, JSON.stringify(res), ttl); } catch (e) {}
  return res;
}

// ٢) ذكاء اصطناعي داخل التطبيقات المبنية: يُخصم من رصيد صاحب التطبيق
function ownerState(uid) { var raw = prop('u:' + uid); return raw ? JSON.parse(raw) : null; }
function regApp(user, req) {
  var id = String(req.appId || '').replace(/[^\w-]/g, '').slice(0, 40); if (!id) return { ok: false, error: { code: 'bad_request', message: 'تطبيق غير معروف' } };
  var key = hash(user.uid + '|' + id + '|' + (prop('AK_SALT') || 'banee')).slice(0, 24);
  PropertiesService.getScriptProperties().setProperty('ak:' + key, JSON.stringify({ owner: user.uid, appId: id, name: String(req.name || '').slice(0, 60) }));
  return { ok: true, appKey: key };
}
function appAsk(user, req, t0) {
  var akm = /^key:/.test(req.appId || '') ? JSON.parse(prop('ak:' + req.appId.slice(4)) || 'null') : null;
  var m = req.appId === 'preview' ? { owner: user.uid } : akm ? { owner: akm.owner } : appMeta(req.appId);
  if (!m || !m.owner) return { ok: false, error: { code: 'no_app', message: 'التطبيق غير مفعّل على سحابة بانِي' } };
  if (!hit('ai:' + req.appId + ':' + user.uid + ':' + Utilities.formatDate(new Date(), 'UTC', 'yyyyMMddHH'), CFG.APP_AI_PER_HOUR, 3700)) return { ok: false, error: { code: 'rate', message: 'وصلت للحد المسموح من الأسئلة هذه الساعة' } };
  if (!hit('aiapp:' + req.appId + ':' + Utilities.formatDate(new Date(), 'UTC', 'yyyyMMddHH'), CFG.APP_AI_PER_APP_HOUR, 3700)) return { ok: false, error: { code: 'rate', message: 'التطبيق مزدحم، حاول بعد قليل' } };
  var prompt = String(req.prompt || '').slice(0, 6000), system = String(req.system || '').slice(0, 3000);
  if (!prompt) return { ok: false, error: { code: 'bad_request', message: 'السؤال فارغ' } };
  var lock = LockService.getScriptLock(), s; lock.waitLock(10000);
  try {
    s = ownerState(m.owner);
    if (!s) return { ok: false, error: { code: 'owner_credits', message: 'الخدمة غير متاحة حالياً' } };
    if (s.blocked) return { ok: false, error: { code: 'owner_credits', message: 'الخدمة غير متاحة حالياً' } };
    s.plan = s.plan || 'free';
    var remaining = planPoints(s) - (s.used || 0) + (s.bonus || 0);
    if (remaining <= 0) return { ok: false, error: { code: 'owner_credits', message: 'الخدمة غير متاحة حالياً، أبلغ صاحب التطبيق' } };
    var day = Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd');
    if (Number(prop('day:' + day) || 0) >= CFG.DAILY_CAP_USD) return { ok: false, error: { code: 'daily_cap', message: 'الخدمة تواجه ضغطاً الآن، حاول بعد قليل' } };
  } finally { lock.releaseLock(); }
  var body = { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.6, maxOutputTokens: 2000 } };
  if (system) body.systemInstruction = { parts: [{ text: system + '\nأجب بالعربية بوضوح واختصار ما لم يُطلب غير ذلك.' }] };
  if (req.json) body.generationConfig.responseMimeType = 'application/json';
  var r;
  try {
    var aiM = [CFG.APP_AI_MODEL].concat(FALLBACK[CFG.APP_AI_MODEL] || []), am = CFG.APP_AI_MODEL;
    for (var ai = 0; ai < aiM.length; ai++) {
      am = aiM[ai];
      r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + am + ':generateContent', {
        method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true, headers: { 'x-goog-api-key': prop('GEMINI_KEY') }
      });
      if ([429, 500, 503, 404].indexOf(r.getResponseCode()) < 0) break;
    }
  } catch (e) { return { ok: false, error: { code: 'timeout', message: 'استغرق الرد وقتاً طويلاً، حاول مرة أخرى' } }; }
  var data; try { data = JSON.parse(r.getContentText()); } catch (e2) { data = {}; }
  if (r.getResponseCode() !== 200) return { ok: false, error: { code: 'busy', message: 'الخدمة مشغولة، حاول بعد قليل' } };
  var c0 = (data.candidates || [])[0] || {}, text = ((c0.content && c0.content.parts) || []).map(function(p){ return p.thought ? '' : (p.text || ''); }).join('');
  var u = data.usageMetadata || {}, p = PRICES[am] || PRICES[CFG.APP_AI_MODEL];
  var inT = u.promptTokenCount || 0, outT = (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0);
  var usd = (inT * p.in + outT * p.out) / 1e6, pts = usd / CFG.POINT_USD;
  var lock2 = LockService.getScriptLock(); lock2.waitLock(10000);
  try {
    var s2 = ownerState(m.owner) || s; s2.plan = s2.plan || 'free';
    var fromPlan = Math.min(pts, Math.max(0, planPoints(s2) - (s2.used || 0)));
    s2.used = (s2.used || 0) + fromPlan; if (pts > fromPlan) s2.bonus = Math.max(0, (s2.bonus || 0) - (pts - fromPlan));
    s2.appAi = (s2.appAi || 0) + 1;
    PropertiesService.getScriptProperties().setProperty('u:' + m.owner, JSON.stringify(s2));
    var dk = 'day:' + Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd');
    PropertiesService.getScriptProperties().setProperty(dk, String(Number(prop(dk) || 0) + usd));
  } finally { lock2.releaseLock(); }
  logRow({ uid: m.owner, email: 'app:' + req.appId }, am, 'appAsk', inT, outT, usd);
  return { ok: true, text: text, points: Math.round(pts) };
}

// ٣) إشعارات من صاحب التطبيق لكل مستخدميه (Firebase Cloud Messaging)
function fcmToken() { return ScriptApp.getOAuthToken(); }
function pushSend(user, req) {
  var m = appMeta(req.appId);
  if (!m || m.owner !== user.uid) return { ok: false, error: { code: 'not_owner', message: 'الإرسال لصاحب التطبيق فقط' } };
  var title = String(req.title || '').slice(0, 80), body = String(req.body || '').slice(0, 240);
  if (!title) return { ok: false, error: { code: 'bad_request', message: 'اكتب عنوان الإشعار' } };
  if (!hit('push:' + req.appId + ':' + Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd'), CFG.PUSH_PER_DAY, 86400)) return { ok: false, error: { code: 'rate', message: 'وصلت لحد الإشعارات اليومي (' + CFG.PUSH_PER_DAY + ')' } };
  // أجهزة التطبيق: يقرؤها الخادم برمز صاحب التطبيق نفسه، فتطبَّق قواعد الأمان
  var tokens = [], pageToken = '';
  for (var guard = 0; guard < 10; guard++) {
    var d = fsDoc('apps/' + req.appId + '/devices?pageSize=300' + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''), req.idToken);
    if (!d) break;
    (d.documents || []).forEach(function(doc){ var t = fsVal((doc.fields || {}).token); if (t) tokens.push(t); });
    if (!d.nextPageToken) break; pageToken = d.nextPageToken;
  }
  if (!tokens.length) return { ok: true, sent: 0, devices: 0 };
  var url = 'https://fcm.googleapis.com/v1/projects/' + CFG.PROJECT_ID + '/messages:send', auth = 'Bearer ' + fcmToken(), sent = 0, failed = 0;
  for (var i = 0; i < tokens.length; i += 100) {
    var reqs = tokens.slice(i, i + 100).map(function(t){ return { url: url, method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { Authorization: auth },
      payload: JSON.stringify({ message: { token: t, notification: { title: title, body: body }, data: { route: String(req.route || '/'), appId: req.appId }, android: { priority: 'high' } } }) }; });
    UrlFetchApp.fetchAll(reqs).forEach(function(r){ if (r.getResponseCode() === 200) sent++; else { failed++; if (failed === 1) console.warn('fcm', r.getResponseCode(), r.getContentText().slice(0, 300)); } });
  }
  logRow(user, 'PUSH', req.appId, tokens.length, sent, 0);
  return { ok: true, sent: sent, failed: failed, devices: tokens.length };
}

// ٤) تسجيل تطبيق أندرويد في Firebase وإرجاع google-services.json (لازم للإشعارات)
function fcmApp(user, req) {
  var pkg = String(req.packageName || '');
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(pkg)) return { ok: false, error: { code: 'bad_request', message: 'معرّف التطبيق غير صالح' } };
  var m = appMeta(req.appId);
  if (!m || m.owner !== user.uid) return { ok: false, error: { code: 'not_owner', message: 'فعّل قاعدة البيانات أولاً' } };
  var key = 'fcm:' + pkg, saved = prop(key);
  if (saved) { var sv = JSON.parse(saved); if (sv.owner !== user.uid) return { ok: false, error: { code: 'taken', message: 'هذا المعرّف مستخدم لتطبيق آخر' } }; return { ok: true, config: sv.config }; }
  var base = 'https://firebase.googleapis.com/v1beta1/projects/' + CFG.PROJECT_ID, H = { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() };
  var list = UrlFetchApp.fetch(base + '/androidApps?pageSize=100', { headers: H, muteHttpExceptions: true });
  if (list.getResponseCode() !== 200) { console.warn('fb list', list.getResponseCode(), list.getContentText().slice(0, 300)); return { ok: false, error: { code: 'fb_api', message: 'إعداد الإشعارات غير مكتمل في الخادم' } }; }
  var found = (JSON.parse(list.getContentText()).apps || []).filter(function(a){ return a.packageName === pkg; })[0];
  if (!found) {
    var cr = UrlFetchApp.fetch(base + '/androidApps', { method: 'post', contentType: 'application/json', headers: H, muteHttpExceptions: true, payload: JSON.stringify({ packageName: pkg, displayName: String(m.name || pkg).slice(0, 60) }) });
    if (cr.getResponseCode() !== 200) { console.warn('fb create', cr.getResponseCode(), cr.getContentText().slice(0, 300)); return { ok: false, error: { code: 'fb_api', message: 'تعذّر تسجيل التطبيق في Firebase' } }; }
    var op = JSON.parse(cr.getContentText());
    for (var k = 0; k < 10 && !op.done; k++) { Utilities.sleep(1500); op = JSON.parse(UrlFetchApp.fetch('https://firebase.googleapis.com/v1beta1/' + op.name, { headers: H, muteHttpExceptions: true }).getContentText()); }
    if (!op.done || !op.response) return { ok: false, error: { code: 'fb_api', message: 'التسجيل يأخذ وقتاً، حاول بعد دقيقة' } };
    found = op.response;
  }
  var cfg = UrlFetchApp.fetch('https://firebase.googleapis.com/v1beta1/' + found.name + '/config', { headers: H, muteHttpExceptions: true });
  if (cfg.getResponseCode() !== 200) return { ok: false, error: { code: 'fb_api', message: 'تعذّر جلب إعدادات Firebase' } };
  var content = JSON.parse(cfg.getContentText()).configFileContents;
  PropertiesService.getScriptProperties().setProperty(key, JSON.stringify({ owner: user.uid, config: content }));
  return { ok: true, config: content };
}

// ═════════════ حد التطبيقات الجديدة للمجانيين ═════════════
// check: يُستدعى قبل البدء (لا يحسب) · commit: عند بدء التوليد فعلاً (يحسب)
function newApp(user, req) {
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    var s = loadState(user), today = Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd');
    if (s.plan !== 'free' || s.bought) return { ok: true, unlimited: true };
    if (s.appDay !== today) { s.appDay = today; s.appN = 0; }
    if (s.appN >= CFG.FREE_APPS_PER_DAY) return { ok: false, error: { code: 'app_day', message: 'الخطة المجانية تسمح بتطبيق جديد واحد يومياً. عُد غداً، أو اشترك لبناء تطبيقات بلا حد. (تعديل تطبيقاتك الحالية متاح دائماً)' } };
    if (req.commit) { s.appN++; saveState(user, s); }
    return { ok: true, left: CFG.FREE_APPS_PER_DAY - s.appN };
  } finally { lock.releaseLock(); }
}

// ═════════════ مكافأة الإعلان ═════════════
function adReward(user) {
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    var s = loadState(user), now = Date.now(), today = Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd');
    if (s.plan !== 'free') return { ok: false, error: { code: 'subscribed', message: 'المشتركون بلا إعلانات' }, credits: creditsView(user, s) };
    if (s.blocked) return { ok: false, error: { code: 'blocked', message: 'أُوقف حسابك. تواصل مع الدعم.' } };
    if (s.adDay !== today) { s.adDay = today; s.adN = 0; }
    if (s.adN >= CFG.AD_PER_DAY) return { ok: false, error: { code: 'ad_limit', message: 'وصلت لحد الإعلانات اليوم، عُد غداً' }, credits: creditsView(user, s) };
    if (s.adLast && now - s.adLast < CFG.AD_MIN_GAP_MS) return { ok: false, error: { code: 'too_fast', message: 'انتظر قليلاً قبل الإعلان التالي' }, credits: creditsView(user, s) };
    clearDebt(s); s.adN++; s.adLast = now; s.adTotal = (s.adTotal || 0) + 1; s.bonus = (s.bonus || 0) + CFG.AD_POINTS;
    saveState(user, s);
    logRow(user, 'AD', 'reward', 0, CFG.AD_POINTS, 0);
    return { ok: true, added: CFG.AD_POINTS, credits: creditsView(user, s) };
  } finally { lock.releaseLock(); }
}

// تجاوز بسيط للرصيد (آخر طلب كان أكبر من المتبقي) لا يأكل النقاط المشتراة أو المكتسبة
function clearDebt(s) { var cap = planPoints(s) + (s.bonus || 0); if ((s.used || 0) > cap) s.used = cap; }

// ═════════════ شراء رصيد إضافي ═════════════
function topup(user, req) {
  var pts = PACKS[req.productId];
  if (!pts || !req.purchaseToken) return { ok: false, error: { code: 'bad_request', message: 'حزمة غير معروفة' } };
  var key = 'pack:' + hash(req.purchaseToken);
  if (prop(key)) return { ok: true, already: true, credits: creditsView(user, loadState(user)) };
  var p = playGet('purchases/products/' + req.productId + '/tokens/' + encodeURIComponent(req.purchaseToken));
  if (!p || p.purchaseState !== 0) return { ok: false, error: { code: 'not_paid', message: 'لم نتمكن من تأكيد الدفع من Google Play' } };
  if (p.obfuscatedExternalAccountId && p.obfuscatedExternalAccountId !== user.uid) return { ok: false, error: { code: 'not_paid', message: 'هذا الشراء مرتبط بحساب آخر' } };
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    if (prop(key)) return { ok: true, already: true, credits: creditsView(user, loadState(user)) };
    var s = loadState(user); clearDebt(s); s.bonus = (s.bonus || 0) + pts; s.bought = true; saveState(user, s);
    PropertiesService.getScriptProperties().setProperty(key, user.uid);
    logRow(user, 'TOPUP', req.productId, 0, 0, 0);
    return { ok: true, added: pts, credits: creditsView(user, s) };
  } finally { lock.releaseLock(); }
}

// ═════════════ السجل والتقارير (Google Sheets) ═════════════
function sheet(name) {
  var id = prop('SHEET_ID'), ss;
  if (id) ss = SpreadsheetApp.openById(id);
  else { ss = SpreadsheetApp.create('بانِي — الاستهلاك'); PropertiesService.getScriptProperties().setProperty('SHEET_ID', ss.getId()); }
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    if (name === 'log') sh.appendRow(['الوقت', 'uid', 'البريد', 'الموديل/الحدث', 'الدور', 'رموز داخلة', 'رموز خارجة', 'التكلفة $']);
    if (name === 'errors') sh.appendRow(['الوقت', 'uid', 'البريد', 'المكان', 'الخطأ', 'التفاصيل', 'الجهاز']);
    if (name === 'reports') sh.appendRow(['الوقت', 'uid', 'البريد', 'التطبيق', 'الرد المُبلغ عنه']);
  }
  return sh;
}
function logRow(user, model, role, inT, outT, usd) {
  try { sheet('log').appendRow([new Date(), user.uid, user.email, model, role, inT, outT, Math.round(usd * 1e5) / 1e5]); } catch (e) { console.warn('log', e); }
}
// شغّلها يدوياً أو كل ساعة: ملخص المستخدمين والإنفاق
function report() {
  var all = PropertiesService.getScriptProperties().getProperties(), rows = [];
  Object.keys(all).forEach(function(k){
    if (k.indexOf('u:') !== 0) return;
    var s = JSON.parse(all[k]);
    rows.push([k.slice(2), s.email || '', (s.plan || '') + (s.founder ? ' (مؤسس #' + s.no + ')' : ''), Math.round(s.used || 0), Math.round(s.bonus || 0), s.total || 0, s.blocked ? 'موقوف: ' + (s.blockReason || '') : '', s.last || '']);
  });
  var sh = sheet('users'); sh.clear();
  sh.appendRow(['uid', 'البريد', 'الخطة', 'نقاط هذا الشهر', 'رصيد إضافي', 'عدد الطلبات', 'الحالة', 'آخر استخدام']);
  var fr = sheet('free'); fr.clear();
  fr.appendRow(['البند', 'القيمة']);
  fr.appendRow(['عدد الحسابات', Number(all.usersCount || 0)]);
  fr.appendRow(['المؤسسون (الحد ' + CFG.FOUNDERS + ')', Math.min(CFG.FOUNDERS, Number(all.usersCount || 0))]);
  fr.appendRow(['ما صرفته على المجانيين $', Math.round(Number(all['free:total'] || 0) * 100) / 100]);
  fr.appendRow(['الميزانية $', CFG.FREE_BUDGET_USD]);
  fr.appendRow(['المتبقي $', Math.max(0, Math.round((CFG.FREE_BUDGET_USD - Number(all['free:total'] || 0)) * 100) / 100)]);
  if (rows.length) sh.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
  // تنظيف المفاتيح اليومية الأقدم من ٩٠ يوماً (مساحة الخصائص محدودة بـ ٥٠٠ كيلوبايت)
  var cut = Utilities.formatDate(new Date(Date.now() - 90 * 864e5), 'UTC', 'yyyy-MM-dd'), SP = PropertiesService.getScriptProperties();
  Object.keys(all).forEach(function(k){ var m = k.match(/^(free)?day:(\d{4}-\d{2}-\d{2})$/); if (m && m[2] < cut) { SP.deleteProperty(k); delete all[k]; } });
  var bytes = Object.keys(all).reduce(function(n, k){ return n + k.length + String(all[k]).length; }, 0);
  fr.appendRow(['مساحة التخزين المستخدمة', Math.round(bytes / 1024) + ' KB من 500 KB (' + Math.round(bytes / 5120) + '%)']);
  if (bytes > 400 * 1024) console.warn('⚠️ مساحة الخصائص تقترب من الحد: ' + Math.round(bytes / 1024) + 'KB');
  var days = Object.keys(all).filter(function(k){ return k.indexOf('day:') === 0; }).sort().slice(-31);
  var d = sheet('daily'); d.clear(); d.appendRow(['اليوم', 'الإنفاق $']);
  days.forEach(function(k){ d.appendRow([k.slice(4), Math.round(Number(all[k]) * 100) / 100]); });
}

// ═════════════ أدوات الإدارة (شغّلها من المحرر) ═════════════
function setup() {
  sheet('log'); report();
  ScriptApp.getProjectTriggers().forEach(function(t){ if (t.getHandlerFunction() === 'report') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('report').timeBased().everyHours(1).create();
  Logger.log('جاهز. جدول المتابعة: ' + SpreadsheetApp.openById(prop('SHEET_ID')).getUrl());
}
function unblock(uid) {
  var raw = prop('u:' + uid); if (!raw) return Logger.log('غير موجود');
  var s = JSON.parse(raw); s.blocked = false; s.mc = 0; s.hc = 0; delete s.blockReason;
  PropertiesService.getScriptProperties().setProperty('u:' + uid, JSON.stringify(s)); Logger.log('أُلغي الإيقاف');
}
function giveCredits(uid, points) {
  var raw = prop('u:' + uid); var s = raw ? JSON.parse(raw) : { used: 0, bonus: 0, period: '', total: 0 };
  s.bonus = (s.bonus || 0) + points; PropertiesService.getScriptProperties().setProperty('u:' + uid, JSON.stringify(s)); Logger.log('الرصيد الإضافي: ' + s.bonus);
}
function testGemini() {
  ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'].forEach(function(m){
    var r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + m + ':generateContent', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { 'x-goog-api-key': prop('GEMINI_KEY') },
      payload: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'قل مرحبا' }] }] })
    });
    var c = r.getResponseCode();
    Logger.log(m + ': ' + (c === 200 ? '✅ يعمل' : c === 503 || c === 429 ? '⏳ مزدحم مؤقتاً (من Google، سيُستخدم البديل تلقائياً)' : '❌ ' + c + ' ' + r.getContentText().slice(0, 200)));
  });
}

function hash(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s).map(function(b){ return ('0' + (b & 255).toString(16)).slice(-2); }).join('').slice(0, 32);
}

// ── اختبار ربط Google Play: شغّلها مرة من المحرر (تشغيل ▶) واقرأ النتيجة في سجل التنفيذ ──
function testPlay() {
  var r = UrlFetchApp.fetch('https://androidpublisher.googleapis.com/androidpublisher/v3/applications/' + CFG.PACKAGE_NAME + '/subscriptions?pageSize=1', {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true
  });
  var code = r.getResponseCode(), body = r.getContentText().slice(0, 400);
  var hint = code === 200 ? '✅ الربط يعمل: الخادم يستطيع سؤال Google Play عن الاشتراكات'
    : code === 401 ? '❌ 401: أذونات ناقصة. تأكد من androidpublisher في appsscript.json ثم شغّل الدالة ووافق على الأذونات'
    : code === 403 && /has not been used|disabled|SERVICE_DISABLED/i.test(body) ? '❌ 403: واجهة Google Play Android Developer API غير مفعّلة في مشروع Google Cloud المرتبط بالسكربت'
    : code === 403 ? '❌ 403: حساب Google الذي يملك السكربت ليس له صلاحية في Play Console (المستخدمون والأذونات: عرض البيانات المالية + إدارة الطلبات والاشتراكات)'
    : code === 404 ? '❌ 404: اسم الحزمة ' + CFG.PACKAGE_NAME + ' لا يطابق تطبيقك في Play Console'
    : '❌ ' + code;
  console.log(hint + '\n' + body);
  return hint;
}

