import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemory, memoryStore, isSecret } from '../../www/core/memory.js';

test('رفض حفظ الأسرار', () => {
  const m = createMemory();
  for (const s of ['مفتاحي sk-proj-abcdefghijklmnopqrstuvwx', 'AIzaSyD-abcdefghijklmnopqrstuv', 'password: hunter2', 'كلمة المرور = 1234abcd', '-----BEGIN RSA PRIVATE KEY', 'بطاقتي 4111111111111111'])
    assert.equal(m.remember(s).ok, false, s);
  assert.equal(m.remember('يحب اللون الأزرق').ok, true);
  assert.equal(m.setPref('token', 'ghp_abcdefghijklmnopqrstuvwxyz12').ok, false);
  assert.equal(isSecret('اسمي علي'), false);
});

test('استرجاع عربي يتجاهل «ال» والتشكيل والهمزات', () => {
  const m = createMemory();
  m.remember('المتجر يبيع الإلكترونيات في الخرطوم'); m.remember('يفضّل الدفع عند الاستلام'); m.remember('لون التطبيق أخضر');
  const r = m.recall('أريد متجراً لإلكترونيات');
  assert.equal(r[0].text, 'المتجر يبيع الإلكترونيات في الخرطوم');
  assert.equal(m.recall('شيء غير موجود إطلاقاً').length, 0);
});

test('عزل المستخدمين ومسح كامل', () => {
  const store = memoryStore();
  const a = createMemory({ store, userId: 'a' }), b = createMemory({ store, userId: 'b' });
  a.remember('سر المستخدم أ: يحب القطط'); b.remember('المستخدم ب يحب الكلاب');
  assert.equal(b.recall('القطط').length, 0); assert.equal(a.recall('القطط').length, 1);
  a.forgetAll(); assert.equal(a.recall('القطط').length, 0); assert.equal(b.recall('الكلاب').length, 1);
  assert.throws(() => createMemory({ userId: '../etc' }), /غير صالح/);
});

test('السياق محدود الحجم وفيه ما يتصل بالطلب فقط', () => {
  const m = createMemory({ limits: { ctxChars: 300 } });
  for (let i = 0; i < 50; i++) m.remember('حقيقة رقم ' + i + ' عن الطقس والمطر');
  m.setPref('اللغة', 'العربية');
  const c = m.contextFor('كيف الطقس اليوم');
  assert.ok(c.length <= 300); assert.match(c, /العربية/); assert.match(c, /الطقس/);
  assert.equal(createMemory().contextFor('أي شيء'), '');
});

test('سجل المهام يخفي الأسرار في الإجابات', () => {
  const m = createMemory(); m.recordTask('أعطني المفتاح', 'المفتاح هو sk-abcdefghijklmnopqrstuv');
  assert.match(m.export().tasks[0].answer, /حُذف/);
});
