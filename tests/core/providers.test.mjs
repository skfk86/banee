import test from 'node:test';
import assert from 'node:assert/strict';
import { openaiModel, anthropicModel, geminiModel, modelChain, createProviderRegistry } from '../../www/core/providers.js';

const res = (status, body) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
const TOOLS = [{ name: 'add', description: 'جمع', input: { type: 'object', properties: { a: { type: 'number' } } } }];

test('OpenAI-compatible: أدوات أصلية وتحويل الرسائل والاستهلاك', async () => {
  let sent;
  const f = (url, init) => { sent = { url, body: JSON.parse(init.body), auth: init.headers.Authorization }; return res(200, { choices: [{ message: { content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'add', arguments: '{"a":2}' } }] } }], usage: { prompt_tokens: 7, completion_tokens: 3 } }); };
  const m = openaiModel({ base: 'https://api.groq.com/openai/v1/', key: 'gsk_x', model: 'm1', fetch: f, label: 'Groq' });
  const r = await m.complete({ system: 'S', messages: [{ role: 'user', content: 'u' }, { role: 'assistant', content: '', toolCalls: [{ id: 'p', name: 'add', input: { a: 1 } }] }, { role: 'tool', toolCallId: 'p', name: 'add', content: '1' }], tools: TOOLS });
  assert.equal(sent.url, 'https://api.groq.com/openai/v1/chat/completions'); assert.equal(sent.auth, 'Bearer gsk_x');
  assert.equal(sent.body.messages[0].role, 'system'); assert.equal(sent.body.messages[2].tool_calls[0].function.arguments, '{"a":1}'); assert.equal(sent.body.messages[3].tool_call_id, 'p');
  assert.equal(sent.body.tools[0].function.name, 'add');
  assert.deepEqual(r.toolCalls, [{ id: 'c1', name: 'add', input: { a: 2 } }]); assert.deepEqual(r.usage, { in: 7, out: 3 });
});

test('OpenAI-compatible: رفض response_format يُعاد بلا JSON تلقائياً، ورفض الأدوات يعلن النزول', async () => {
  let n = 0;
  const f = (u, init) => { const b = JSON.parse(init.body); n++; if (b.response_format) return res(400, { error: { message: 'response_format not supported' } }); return res(200, { choices: [{ message: { content: '{"ok":1}' } }] }); };
  const m = openaiModel({ base: 'https://x.ai/v1', key: 'k', model: 'm', fetch: f });
  assert.equal((await m.complete({ system: '', messages: [{ role: 'user', content: 'x' }], json: true })).text, '{"ok":1}');
  assert.equal(m.capabilities.json, false); assert.equal(n, 2);
  const f2 = () => res(400, { error: { message: 'tools are not supported for this model' } });
  const m2 = openaiModel({ base: 'https://x/v1', key: 'k', model: 'm', fetch: f2 });
  await assert.rejects(m2.complete({ system: '', messages: [], tools: TOOLS }), e => e.downgrade === 'tools');
  assert.equal(m2.capabilities.tools, false);
});

test('مفتاح خاطئ أو رصيد ناقص = خطأ قاتل لا يُعاد', async () => {
  const m = openaiModel({ base: 'https://x/v1', key: 'k', model: 'm', fetch: () => res(401, { error: { message: 'bad key' } }) });
  await assert.rejects(m.complete({ system: '', messages: [] }), e => e.fatal === true);
});

test('Anthropic: tool_use وtool_result مجمّعة', async () => {
  let body;
  const f = (u, init) => { body = JSON.parse(init.body); return res(200, { content: [{ type: 'text', text: 'سأجمع' }, { type: 'tool_use', id: 't1', name: 'add', input: { a: 1 } }], usage: { input_tokens: 4, output_tokens: 2 } }); };
  const m = anthropicModel({ key: 'sk-ant-x', model: 'claude-x', fetch: f });
  const r = await m.complete({ system: 'S', messages: [{ role: 'user', content: 'u' }, { role: 'assistant', content: '', toolCalls: [{ id: 'a', name: 'add', input: {} }, { id: 'b', name: 'add', input: {} }] }, { role: 'tool', toolCallId: 'a', content: '1' }, { role: 'tool', toolCallId: 'b', content: '2' }], tools: TOOLS });
  assert.equal(body.messages[2].content.length, 2); assert.equal(body.tools[0].input_schema.type, 'object');
  assert.equal(r.text, 'سأجمع'); assert.equal(r.toolCalls[0].id, 't1');
});

test('Gemini: functionDeclarations وfunctionCall', async () => {
  let body, url;
  const f = (u, init) => { url = u; body = JSON.parse(init.body); return res(200, { candidates: [{ content: { parts: [{ functionCall: { name: 'add', args: { a: 3 } } }] } }] }); };
  const r = await geminiModel({ key: 'AIza', model: 'gemini-x', fetch: f }).complete({ system: 'S', messages: [{ role: 'user', content: 'u' }], tools: TOOLS });
  assert.match(url, /models\/gemini-x:generateContent$/); assert.equal(body.tools[0].functionDeclarations[0].name, 'add');
  assert.equal(r.toolCalls[0].name, 'add'); assert.deepEqual(r.toolCalls[0].input, { a: 3 });
});

test('سلسلة الاحتياط تنتقل للنموذج التالي، والقدرات = المشترك بينها', async () => {
  const bad = { id: 'a', capabilities: { tools: true, json: true, vision: false }, complete: async () => { throw new Error('down'); } };
  const good = { id: 'b', capabilities: { tools: false, json: true, vision: false }, complete: async (req) => ({ text: req.tools ? 'خطأ' : 'من الاحتياطي' }) };
  const switched = [];
  const c = modelChain([bad, good], { onFallback: (x, y) => switched.push(x + '>' + y) });
  assert.equal(c.capabilities.tools, false);
  assert.equal((await c.complete({ messages: [], tools: TOOLS })).text, 'من الاحتياطي'); assert.deepEqual(switched, ['a>b']);
});

test('سجل المزوّدين: إضافة نوع جديد بلا تعديل النواة', async () => {
  const reg = createProviderRegistry();
  reg.register('echo', (cfg) => ({ id: 'echo', capabilities: { tools: false, json: true, vision: false }, complete: async ({ messages }) => ({ text: cfg.prefix + messages[0].content }) }));
  assert.equal((await reg.create({ kind: 'echo', prefix: '>' }).complete({ messages: [{ content: 'hi' }] })).text, '>hi');
  assert.throws(() => reg.create({ kind: 'nope' }), /غير معروف/);
});
