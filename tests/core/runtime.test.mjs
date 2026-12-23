import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgentRuntime } from '../../www/core/index.js';
import { memoryStore } from '../../www/core/memory.js';

test('الواجهة: مهمة كاملة مع أحداث وبحث وموافقة واستئناف', async () => {
  const providers = [{ id: 'fake', search: async () => [{ title: 'مصدر', url: 'https://s.com', snippet: 'جواب' }] }];
  let approvals = 0;
  const rt = createAgentRuntime({
    store: memoryStore(), userId: 'u1', onApproval: async () => { approvals++; return true; },
    research: { providers, fetchText: async () => ({ ok: true, type: 'text/html', body: '<p>' + 'نص المصدر '.repeat(40) + '</p>' }) },
    tools: [{ name: 'publish', risk: 'external', description: 'نشر', execute: () => 'نُشر' }],
    model: { capabilities: { tools: true }, async complete(req) {
      const n = req.messages.filter(m => m.role === 'tool').length;
      if (n === 0) return { text: '', toolCalls: [{ id: 'r', name: 'research', input: { question: 'ما الجواب؟' } }] };
      if (n === 1) { assert.match(req.messages.at(-1).content, /"id":1/); return { text: '', toolCalls: [{ id: 'p', name: 'publish', input: {} }, { id: 'm', name: 'remember', input: { text: 'يفضّل الإجابات المختصرة' } }] }; }
      return { text: 'الجواب حسب المصدر [1]' };
    } }
  });
  const job = rt.start('ابحث ثم انشر'); const types = [];
  job.on('*', e => types.push(e.type));
  const r = await job.done;
  assert.equal(r.status, 'done'); assert.equal(approvals, 1); assert.match(r.answer, /\[1\]/);
  assert.equal(types[0], 'task_start'); assert.ok(types.includes('tool_call') && types.includes('approval_result') && types.includes('done'));
  assert.equal(rt.memory.recall('الإجابات المختصرة').length, 1);
  assert.deepEqual(rt.resumable(), [r.taskId]);
});

test('الواجهة: الإلغاء من الخارج', async () => {
  let job;
  const rt = createAgentRuntime({ store: memoryStore(), model: { capabilities: { tools: true }, complete: () => new Promise(res => { job.cancel(); res({ text: '', toolCalls: [{ id: 'x', name: 'remember', input: { text: 'أ' } }] }); }) } });
  job = rt.start('x');
  assert.equal((await job.done).status, 'cancelled');
});
