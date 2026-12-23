import test from 'node:test';
import assert from 'node:assert/strict';
import { createToolRegistry, validate } from '../../www/core/tools.js';
import { createPermissions } from '../../www/core/permissions.js';

test('التحقق من المخطط', () => {
  const s = { type: 'object', required: ['q'], additionalProperties: false, properties: { q: { type: 'string', minLength: 2 }, n: { type: 'integer' }, tags: { type: 'array', items: { type: 'string' } }, mode: { enum: ['a', 'b'] } } };
  assert.deepEqual(validate(s, { q: 'سؤال', n: 3, tags: ['x'], mode: 'a' }), []);
  assert.equal(validate(s, {}).length, 1); assert.equal(validate(s, { q: 'x' }).length, 1); assert.equal(validate(s, { q: 'xx', n: 1.5 }).length, 1);
  assert.equal(validate(s, { q: 'xx', tags: [1] }).length, 1); assert.equal(validate(s, { q: 'xx', evil: 1 }).length, 1); assert.equal(validate(s, { q: 'xx', mode: 'z' }).length, 1);
});

test('السجل: أسماء فريدة وصالحة، خطورة معروفة، سجل تنفيذ', async () => {
  const r = createToolRegistry();
  r.register({ name: 'ok_tool', execute: () => 1 });
  assert.throws(() => r.register({ name: 'ok_tool', execute: () => 1 }), /مكررة/);
  assert.throws(() => r.register({ name: 'Bad Name', execute: () => 1 }), /غير صالح/);
  assert.throws(() => r.register({ name: 'x_tool', risk: 'nuclear', execute: () => 1 }), /خطورة/);
  assert.equal((await r.run('missing', {})).ok, false);
  r.register({ name: 'boom', execute: () => { throw new Error('انفجار'); } });
  assert.deepEqual(await r.run('boom', {}), { ok: false, error: 'انفجار' });
  assert.equal(r.history().filter(h => h.ok).length, 0);
});

test('الإلغاء يقطع تنفيذ الأداة', async () => {
  const r = createToolRegistry(); const c = new AbortController();
  r.register({ name: 'wait', execute: () => new Promise(res => setTimeout(res, 500)) });
  setTimeout(() => c.abort(), 20);
  assert.match((await r.run('wait', {}, { signal: c.signal })).error, /أُلغيت/);
});

test('سياسة الصلاحيات: افتراضيات آمنة، منع، واستثناء لكل أداة', async () => {
  const p = createPermissions({ ask: async () => true });
  assert.equal(p.decision({ name: 'r', risk: 'read' }), 'allow');
  for (const risk of ['external', 'destructive', 'financial', 'code']) assert.equal(p.decision({ name: 'x', risk }), 'ask', risk);
  p.setTool('delete_all', 'deny'); assert.equal((await p.check({ name: 'delete_all', risk: 'destructive' }, {})).ok, false);
  assert.equal((await createPermissions().check({ name: 'pay', risk: 'financial' }, {})).ok, false);
});
