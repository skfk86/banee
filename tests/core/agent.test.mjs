import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgent, extractJson } from '../../www/core/agent.js';
import { createToolRegistry } from '../../www/core/tools.js';
import { createPermissions } from '../../www/core/permissions.js';
import { createEmitter } from '../../www/core/events.js';
import { createMemory } from '../../www/core/memory.js';

const noSleep = () => Promise.resolve();
// نموذج مبرمَج: كل استدعاء يعيد الخطوة التالية من السيناريو (أو دالة تحسبها من الطلب)
function scripted(steps, caps = { tools: true }) {
  const calls = [];
  return { capabilities: caps, calls, async complete(req) { calls.push(req); const s = steps.shift(); if (!s) throw Object.assign(new Error('انتهى السيناريو'), { fatal: true }); return typeof s === 'function' ? s(req) : s; } };
}
function setup(extra = {}) {
  const tools = createToolRegistry(), ev = createEmitter(), log = [];
  ev.on('*', e => log.push(e.type + (e.tool ? ':' + e.tool : '')));
  tools.register({ name: 'add', description: 'جمع', input: { type: 'object', required: ['a', 'b'], properties: { a: { type: 'number' }, b: { type: 'number' } } }, execute: ({ a, b }) => a + b });
  tools.register({ name: 'send_email', risk: 'external', description: 'إرسال بريد', input: { type: 'object', properties: { to: { type: 'string' } } }, execute: () => 'sent' });
  tools.register({ name: 'slow', description: 'بطيئة', timeoutMs: 30, execute: () => new Promise(r => setTimeout(r, 200)) });
  return { tools, ev, log, ...extra };
}

test('حلقة أصلية: أداة ثم نتيجة ثم إجابة، مع ربط النتائج', async () => {
  const { tools, ev, log } = setup();
  const model = scripted([
    { text: '', toolCalls: [{ id: 'c1', name: 'add', input: { a: 2, b: 3 } }], usage: { in: 10, out: 5 } },
    (req) => { const last = req.messages[req.messages.length - 1]; assert.equal(last.role, 'tool'); assert.match(last.content, /"result":5/); return { text: '', toolCalls: [{ id: 'c2', name: 'add', input: { a: 5, b: 10 } }] }; },
    { text: 'الناتج 15' }
  ]);
  const r = await createAgent({ model, tools, emitter: ev, sleep: noSleep }).run('اجمع 2 و3 ثم أضف 10');
  assert.equal(r.status, 'done'); assert.equal(r.answer, 'الناتج 15'); assert.equal(r.toolCalls, 2); assert.equal(r.usage.in, 10);
  assert.deepEqual(log.filter(x => /tool_|done|task_start/.test(x)), ['task_start', 'tool_call:add', 'tool_result:add', 'tool_call:add', 'tool_result:add', 'done']);
});

test('بروتوكول JSON للنماذج بلا Tool Calling، ونص محيط بالـ JSON', async () => {
  const { tools } = setup();
  const model = scripted([{ text: 'حسناً:\n```json\n{"think":"أجمع","calls":[{"tool":"add","input":{"a":1,"b":1}}]}\n```' }, (req) => { assert.match(req.messages.at(-1).content, /<tool_result name="add" untrusted="true">/); return { text: '{"done":true,"answer":"2"}' }; }], { tools: false });
  const r = await createAgent({ model, tools, sleep: noSleep }).run('1+1');
  assert.equal(r.status, 'done'); assert.equal(r.answer, '2');
  assert.match(model.calls[0].system, /## الأدوات/); assert.equal(model.calls[0].tools, undefined);
});

test('رد غير صالح يُصحَّح ويكمل', async () => {
  const { tools } = setup();
  const r = await createAgent({ model: scripted([{ text: 'لا أعرف' }, { text: '{"done":true,"answer":"تم"}' }], { tools: false }), tools, sleep: noSleep }).run('x');
  assert.equal(r.status, 'done'); assert.equal(r.steps, 2);
});

test('إعادة المحاولة عند فشل مؤقت للنموذج، والتوقف عند خطأ قاتل', async () => {
  const { tools } = setup();
  let n = 0;
  const flaky = { capabilities: { tools: true }, async complete() { if (n++ < 2) throw new Error('503 overloaded'); return { text: 'نجح' }; } };
  assert.equal((await createAgent({ model: flaky, tools, sleep: noSleep }).run('x')).answer, 'نجح');
  let m = 0;
  const dead = { capabilities: { tools: true }, async complete() { m++; throw Object.assign(new Error('مفتاح غير صحيح'), { fatal: true }); } };
  const r = await createAgent({ model: dead, tools, sleep: noSleep }).run('x');
  assert.equal(r.status, 'failed'); assert.equal(m, 1); assert.match(r.error, /مفتاح/);
});

test('حدود الخطوات واستدعاءات الأدوات', async () => {
  const { tools } = setup();
  const loop = { capabilities: { tools: true }, k: 0, async complete() { return { text: '', toolCalls: [{ id: 'x' + this.k, name: 'add', input: { a: this.k++, b: 1 } }] }; } };
  const r = await createAgent({ model: loop, tools, sleep: noSleep, limits: { maxSteps: 4 } }).run('x');
  assert.equal(r.status, 'failed'); assert.match(r.error, /حد الخطوات/);
});

test('كشف التكرار بلا تقدم', async () => {
  const { tools } = setup();
  const same = { capabilities: { tools: true }, async complete() { return { text: '', toolCalls: [{ id: 'z', name: 'add', input: { a: 1, b: 1 } }] }; } };
  const r = await createAgent({ model: same, tools, sleep: noSleep, limits: { maxSteps: 20 } }).run('x');
  assert.equal(r.status, 'failed'); assert.match(r.error, /كرر نفس الاستدعاء/);
});

test('الإلغاء أثناء التنفيذ', async () => {
  const { tools, log, ev } = setup();
  const ctrl = new AbortController();
  const model = { capabilities: { tools: true }, async complete() { ctrl.abort(); return { text: '', toolCalls: [{ id: 'a', name: 'add', input: { a: 1, b: 2 } }] }; } };
  const r = await createAgent({ model, tools, emitter: ev, sleep: noSleep }).run('x', { signal: ctrl.signal });
  assert.equal(r.status, 'cancelled'); assert.ok(log.includes('cancelled'));
});

test('الموافقة: رفض المستخدم يمنع الإرسال ويصل للنموذج سبب الرفض', async () => {
  const { tools } = setup();
  const asked = [];
  const permissions = createPermissions({ ask: async (q) => { asked.push(q.tool); return false; } });
  let executed = false; tools.get('send_email').execute = () => { executed = true; };
  const model = scripted([{ text: '', toolCalls: [{ id: 'e', name: 'send_email', input: { to: 'a@b.c' } }] }, (req) => { assert.match(req.messages.at(-1).content, /رفض المستخدم/); return { text: 'لم أرسل' }; }]);
  const r = await createAgent({ model, tools, permissions, sleep: noSleep }).run('أرسل');
  assert.deepEqual(asked, ['send_email']); assert.equal(executed, false); assert.equal(r.answer, 'لم أرسل');
});

test('الموافقة الدائمة لا تسأل مرة ثانية، والقراءة لا تسأل أبداً', async () => {
  const { tools } = setup();
  let n = 0; const permissions = createPermissions({ ask: async () => { n++; return 'always'; } });
  const model = scripted([{ text: '', toolCalls: [{ id: '1', name: 'send_email', input: { to: 'x' } }, { id: '2', name: 'send_email', input: { to: 'y' } }, { id: '3', name: 'add', input: { a: 1, b: 1 } }] }, { text: 'تم' }]);
  await createAgent({ model, tools, permissions, sleep: noSleep }).run('x');
  assert.equal(n, 1);
});

test('مهلة الأداة ومدخلات غير صالحة تُعاد للنموذج دون إيقاف المهمة', async () => {
  const { tools } = setup();
  const model = scripted([{ text: '', toolCalls: [{ id: '1', name: 'slow', input: {} }, { id: '2', name: 'add', input: { a: 'x' } }] }, (req) => {
    const res = req.messages.filter(m => m.role === 'tool').map(m => m.content).join('\n');
    assert.match(res, /انتهت مهلة الأداة/); assert.match(res, /مدخلات غير صالحة/); return { text: 'عالجت الأخطاء' }; }]);
  assert.equal((await createAgent({ model, tools, sleep: noSleep }).run('x')).status, 'done');
});

test('قائمة المهام تُبث كحدث plan', async () => {
  const { tools, ev } = setup(); const plans = [];
  ev.on('plan', e => plans.push(e.todos.map(t => t.status).join(',')));
  const model = scripted([{ text: '', toolCalls: [{ id: 't', name: 'todo', input: { todos: [{ content: 'أ', status: 'in_progress' }, { content: 'ب', status: 'pending' }] } }] }, { text: '', toolCalls: [{ id: 't2', name: 'todo', input: { todos: [{ content: 'أ', status: 'completed' }, { content: 'ب', status: 'cancelled' }] } }] }, { text: 'تم' }]);
  const r = await createAgent({ model, tools, emitter: ev, sleep: noSleep }).run('x');
  assert.deepEqual(plans, ['in_progress,pending', 'completed,cancelled']); assert.equal(r.todos[0].status, 'completed');
});

test('وكيل فرعي بأدوات مقيّدة وسياق نظيف', async () => {
  const { tools } = setup(); const seen = [];
  const model = { capabilities: { tools: true }, async complete(req) {
    const isChild = req.messages[0].content === 'افحص';
    if (isChild) { seen.push(req.tools.map(t => t.name).sort().join(',')); return req.messages.length > 1 ? { text: 'الفحص: سليم' } : { text: '', toolCalls: [{ id: 'k', name: 'send_email', input: {} }] }; }
    return req.messages.some(m => m.role === 'tool' && /الفحص: سليم/.test(m.content)) ? { text: 'انتهى' } : { text: '', toolCalls: [{ id: 's', name: 'subagent', input: { agent: 'reviewer', task: 'افحص' } }] };
  } };
  const r = await createAgent({ model, tools, sleep: noSleep, subagents: { reviewer: { description: 'مراجع', tools: ['add'] } } }).run('ابدأ');
  assert.equal(r.answer, 'انتهى'); assert.equal(seen[0], 'add,todo');
});

test('استئناف مهمة من حالة محفوظة', async () => {
  const { tools } = setup(); let saved;
  const m1 = scripted([{ text: '', toolCalls: [{ id: '1', name: 'add', input: { a: 1, b: 2 } }] }, (req) => { throw Object.assign(new Error('انقطاع'), { fatal: true }); }]);
  const r1 = await createAgent({ model: m1, tools, sleep: noSleep }).run('x'); saved = r1.state;
  assert.equal(r1.status, 'failed'); assert.equal(saved.toolCalls, 1);
  const m2 = scripted([(req) => { assert.ok(req.messages.some(m => m.role === 'tool' && /"result":3/.test(m.content))); return { text: 'أكملت' }; }]);
  const r2 = await createAgent({ model: m2, tools, sleep: noSleep }).run('x', { state: saved });
  assert.equal(r2.answer, 'أكملت'); assert.equal(r2.toolCalls, 1);
});

test('نزول تلقائي من Tool Calling إلى JSON عند رفض المزوّد', async () => {
  const { tools } = setup(); let n = 0;
  const model = { capabilities: { tools: true }, async complete(req) { n++; if (req.tools) throw Object.assign(new Error('tools not supported'), { downgrade: 'tools', fatal: true }); return { text: '{"done":true,"answer":"بالـ JSON"}' }; } };
  const r = await createAgent({ model, tools, sleep: noSleep }).run('x');
  assert.equal(r.answer, 'بالـ JSON'); assert.equal(n, 2);
});

test('الذاكرة: تُضاف للتعليمات ويُسجل السجل', async () => {
  const { tools } = setup(); const memory = createMemory({ userId: 'u1' });
  memory.remember('المستخدم يفضّل الأسعار بالجنيه السوداني');
  const model = scripted([(req) => { assert.match(req.system, /بالجنيه السوداني/); return { text: '', toolCalls: [{ id: '1', name: 'add', input: { a: 1, b: 1 } }] }; }, { text: 'تم' }]);
  await createAgent({ model, tools, memory, sleep: noSleep }).run('اعرض الأسعار في المتجر');
  assert.equal(memory.toolHistory().length, 1); assert.equal(memory.export().tasks.length, 1);
});

test('extractJson يتعامل مع الأقواس داخل النصوص', () => {
  assert.deepEqual(extractJson('قبل {"a":"x}y","b":{"c":1}} بعد'), { a: 'x}y', b: { c: 1 } });
  assert.equal(extractJson('لا شيء'), null);
});
