import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// يستخرج منطق المهارات والإضافات من الواجهة (www/index.html) ويختبره كما هو
const src = fs.readFileSync(new URL('../../www/index.html', import.meta.url), 'utf8');
const seg = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert.ok(i > -1 && j > i, a); return src.slice(i, j); };
const body = seg('var SK_CATS', 'function parseSkillMd') + seg('function parseSkillMd', 'function skCfg(') + seg('function skNorm', '// ════ حارس النماذج');
const api = new Function(`var esc = s => String(s); var CFG = { autoSkills: true };
  function agCfg(){ return CFG; }
  ${body}
  function skActive(){ return BUILTIN_SKILLS; }
  function plActive(){ return BUILTIN_PLUGINS.filter(p => p.on); }
  return { BUILTIN_SKILLS, BUILTIN_PLUGINS, SK_CATS, skNorm, skMatch, skAutoMatch, skBuildCtx, skillsCtx, plCheckCode, parseSkillMd, skDeriveTriggers, skForced, CFG };`)();

test('المهارات المدمجة: كاملة ومتسقة', () => {
  const ids = new Set();
  for (const s of api.BUILTIN_SKILLS) {
    assert.ok(!ids.has(s.id), 'مكرر ' + s.id); ids.add(s.id);
    assert.match(s.id, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.equal(s.id, s.name);
    assert.ok(api.SK_CATS[s.cat], 'تصنيف ' + s.id);
    assert.ok(s.body.length > 300 && s.brief && s.brief.length <= 650, 'محتوى ' + s.id);
    assert.ok(s.triggers.length >= 5, 'كلمات ' + s.id);
  }
  assert.ok(api.BUILTIN_SKILLS.length >= 12);
  for (const p of api.BUILTIN_PLUGINS) for (const id of p.skills || []) assert.ok(ids.has(id), p.id + ' → ' + id);
});

test('المطابقة: عربية مطبّعة، كلمات قصيرة ككلمة كاملة، ترتيب بالدرجة', () => {
  assert.equal(api.skNorm('إحصائيـات المَبيعات'), api.skNorm('احصائيات المبيعات')); assert.equal(api.skNorm('مدرسة'), 'مدرسه');
  assert.deepEqual(api.skMatch('ابغى متجر فيه سلة ومنتجات وطلبات', 1), ['shop-cart-orders']);
  assert.ok(api.skMatch('اعمل لي لوحة احصائيات للمبيعات').includes('charts-dashboard'));
  assert.ok(api.skMatch('تطبيق مواقيت الصلاة والقرآن الكريم').includes('free-live-data'));
  assert.ok(api.skMatch('حجز موعد في العيادة').includes('booking-atomic'));
  // «خط» لا تُلتقط من «خطة» أو «خطوات»
  assert.ok(!api.skMatch('خطة دراسية بخطوات').includes('arabic-rtl-design'));
  assert.ok(api.skMatch('غيّر الخط').includes('arabic-rtl-design'));
  assert.deepEqual(api.skMatch('مرحبا كيف حالك'), []);
  assert.ok(api.skMatch('أي شيء', 3).length <= 3);
  api.CFG.autoSkills = false; assert.deepEqual(api.skAutoMatch('متجر وسلة'), []); api.CFG.autoSkills = true;
});

test('البناء الأول يستعمل خلاصات المهارات المطابقة والمفروضة من الإضافات، بحد آمن للطول', () => {
  const ctx = api.skBuildCtx({ desc: 'متجر ملابس بسلة ودفع بنكك' }, { title: 'السلة', purpose: 'تعرض المنتجات في السلة مع الكمية والإجمالي' });
  assert.match(ctx, /تصميم عالمي احترافي/);     // تفرضها «المصمّم الاحترافي»
  assert.match(ctx, /المتجر والسلة والطلبات/);
  assert.ok(ctx.length <= 2700);
  assert.deepEqual(api.skForced(), ['world-class-ui']);
  const chat = api.skillsCtx([]);
  assert.match(chat, /مهارات تفرضها الإضافات/);
  assert.match(api.skillsCtx(['shop-cart-orders']), /### SKILL: shop-cart-orders/);
});

test('فحوصات الإضافات: تمنع الأسرار والكود الخطِر وتنبّه على مخالفات العقد', () => {
  const k = 'AIza' + 'Sy' + 'A'.repeat(33);
  assert.ok(api.plCheckCode(`const key = "${k}";`).errs.some(e => /مفتاح سري/.test(e)));
  assert.ok(api.plCheckCode('eval("x")').errs.length);
  assert.equal(api.plCheckCode('const aiza = 1; UI.toast("ok"); await UI.confirm("x")').errs.length, 0);
  assert.equal(api.plCheckCode('await UI.confirm("x")').warns.filter(w => /alert/.test(w)).length, 0);
  assert.ok(api.plCheckCode('alert("x")').warns.some(w => /alert/.test(w)));
  assert.ok(api.plCheckCode("css: `.a{color:#ff0000}`").warns.some(w => /hex/.test(w)));
  assert.ok(api.plCheckCode("Store.set('favorites', [])").warns.some(w => /DB/.test(w)));
  assert.ok(api.plCheckCode('<img src="a.png">').warns.some(w => /alt/.test(w)));
  assert.equal(api.plCheckCode('<img src="a.png" alt="صورة">').warns.filter(w => /alt/.test(w)).length, 0);
  assert.ok(api.plCheckCode('return `<b>🔥</b>`').warns.some(w => /إيموجي/.test(w)));
});

test('مهارة من GitHub بلا triggers تُستخرج كلماتها من الوصف فتُفعَّل تلقائياً', () => {
  const s = api.parseSkillMd('---\nname: pdf-reports\ndescription: Generate professional PDF reports and invoices from app data\n---\n# Steps\n...');
  assert.equal(s.id, 'pdf-reports');
  assert.ok(s.triggers.includes('invoices') && s.triggers.includes('reports'), s.triggers.join(','));
  assert.ok(!s.triggers.includes('from'));
  const c = api.parseSkillMd('---\nname: x-y\ncategory: money\nbrief: قصير\ntriggers: أ, ب ب\n---\nbody text here long enough');
  assert.equal(c.cat, 'money'); assert.equal(c.brief, 'قصير'); assert.deepEqual(c.triggers, ['أ', 'ب ب']);
});
