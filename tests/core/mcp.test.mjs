import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createMcpManager, riskOf } from '../../www/core/mcp.js';
import { createToolRegistry } from '../../www/core/tools.js';
import { memoryStore } from '../../www/core/memory.js';

let sdkServer;
try { sdkServer = { ...(await import('@modelcontextprotocol/sdk/server/mcp.js')), ...(await import('@modelcontextprotocol/sdk/server/streamableHttp.js')), z: (await import('zod')).z }; } catch (e) { sdkServer = null; }
const loadSdk = async () => ({ ...(await import('@modelcontextprotocol/sdk/client/index.js')), ...(await import('@modelcontextprotocol/sdk/client/streamableHttp.js')), ...(await import('@modelcontextprotocol/sdk/client/sse.js')) });
const allowLocal = (u) => /^http:\/\/127\.0\.0\.1:\d+\//.test(u) ? { ok: true, url: u } : { ok: false, reason: 'test' };

// خادم MCP حقيقي بالـ SDK الرسمي: أدوات بتوصيفات خطورة، مورد، موجه، وتفويض اختياري
async function startServer({ token } = {}) {
  const { McpServer, StreamableHTTPServerTransport, z } = sdkServer;
  const notes = { 1: 'ملاحظة أولى' };
  const srv = http.createServer(async (req, res) => {
    if (token && req.headers.authorization !== 'Bearer ' + token) { res.writeHead(401).end('unauthorized'); return; }
    const mcp = new McpServer({ name: 'test-srv', version: '9.9.9' });
    mcp.registerTool('echo', { description: 'يعيد النص', inputSchema: { text: z.string() }, annotations: { readOnlyHint: true } }, async ({ text }) => ({ content: [{ type: 'text', text: 'صدى: ' + text }] }));
    mcp.registerTool('delete_note', { description: 'يحذف ملاحظة', inputSchema: { id: z.string() }, annotations: { destructiveHint: true } }, async ({ id }) => { delete notes[id]; return { content: [{ type: 'text', text: 'حُذفت ' + id }] }; });
    mcp.registerTool('fail', { description: 'تفشل دائماً', inputSchema: {} }, async () => ({ isError: true, content: [{ type: 'text', text: 'خطأ متعمد' }] }));
    mcp.registerResource('note', 'note://1', { mimeType: 'text/plain' }, async (uri) => ({ contents: [{ uri: uri.href, text: notes[1] || 'محذوفة' }] }));
    mcp.registerPrompt('greet', { description: 'تحية', argsSchema: { name: z.string() } }, ({ name }) => ({ messages: [{ role: 'user', content: { type: 'text', text: 'سلّم على ' + name } }] }));
    const tr = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { tr.close(); mcp.close(); });
    await mcp.connect(tr);
    let body = ''; req.on('data', c => body += c); req.on('end', () => tr.handleRequest(req, res, body ? JSON.parse(body) : undefined));
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  return { url: 'http://127.0.0.1:' + srv.address().port + '/mcp', close: () => new Promise(r => srv.close(r)), notes };
}

test('تقدير الخطورة من توصيف الأداة', () => {
  assert.equal(riskOf({ annotations: { readOnlyHint: true } }, 'ask'), 'read');
  assert.equal(riskOf({ annotations: { destructiveHint: true } }, 'ask'), 'destructive');
  assert.equal(riskOf({}, 'ask'), 'external');
  assert.equal(riskOf({ annotations: { destructiveHint: true } }, 'allow'), 'read');
});

test('أمني: رفض عناوين الموصلات الداخلية وغير المشفرة', () => {
  const m = createMcpManager({ store: memoryStore() });
  for (const u of ['http://example.com/mcp', 'https://127.0.0.1/mcp', 'https://192.168.1.5/mcp', 'https://localhost:3000/mcp']) assert.throws(() => m.add({ name: 'x', url: u }), /مرفوض/, u);
  assert.equal(typeof m.add({ name: 'GitHub', url: 'https://api.githubcopilot.com/mcp/' }), 'string');
});

test('اتصال حقيقي، اكتشاف الأدوات والموارد والموجهات، تنفيذ، وإغلاق', { skip: !sdkServer && 'SDK غير مثبت' }, async () => {
  const s = await startServer(), reg = createToolRegistry(), store = memoryStore();
  const m = createMcpManager({ store, registry: reg, loadSdk, validateUrl: allowLocal });
  const id = m.add({ name: 'Notes', url: s.url });
  const st = await m.connect(id);
  assert.equal(st.state, 'connected', st.error); assert.equal(st.server.name, 'test-srv'); assert.equal(st.transport, 'http');
  assert.deepEqual(st.tools.map(t => t.name + ':' + t.risk).sort(), ['delete_note:destructive', 'echo:read', 'fail:external']);
  assert.equal(st.resources[0].uri, 'note://1'); assert.equal(st.prompts[0].name, 'greet');
  assert.ok(reg.has('mcp_notes_echo')); assert.equal(reg.get('mcp_notes_delete_note').risk, 'destructive');
  assert.deepEqual(await reg.run('mcp_notes_echo', { text: 'مرحبا' }), { ok: true, result: 'صدى: مرحبا' });
  assert.equal((await reg.run('mcp_notes_echo', {})).ok, false);           // التحقق بمخطط الأداة نفسها
  assert.match((await reg.run('mcp_notes_fail', {})).error, /خطأ متعمد/);
  m.registerCoreTools(reg);
  assert.equal((await reg.run('mcp_read_resource', { server: id, uri: 'note://1' })).result, 'ملاحظة أولى');
  assert.match((await reg.run('mcp_get_prompt', { server: id, name: 'greet', args: { name: 'علي' } })).result, /سلّم على علي/);
  await m.disconnect(id);
  assert.equal(reg.has('mcp_notes_echo'), false); assert.equal(m.status(id).state, 'disconnected');
  await s.close();
});

test('التفويض: بلا مفتاح ← حالة «يحتاج تفويضاً»، ومع المفتاح يتصل، والمفتاح لا يظهر في القائمة', { skip: !sdkServer && 'SDK غير مثبت' }, async () => {
  const s = await startServer({ token: 'secret123' }), store = memoryStore();
  const m = createMcpManager({ store, loadSdk, validateUrl: allowLocal, userId: 'u1' });
  const id = m.add({ name: 'Private', url: s.url });
  const st = await m.connect(id);
  assert.equal(st.state, 'error'); assert.equal(st.needsAuth, true);
  m.update(id, { headers: { Authorization: 'Bearer secret123' } });
  assert.equal((await m.connect(id)).state, 'connected');
  const listed = JSON.stringify(m.list()); assert.doesNotMatch(listed, /secret123/); assert.match(listed, /"hasSecret":true/);
  // عزل: مستخدم آخر لا يرى الموصل ولا مفتاحه
  assert.equal(createMcpManager({ store, loadSdk, validateUrl: allowLocal, userId: 'u2' }).list().length, 0);
  await m.remove(id); assert.equal(store.get('mcp:u1:secret:' + id), null);
  await s.close();
});

test('خادم متوقف: خطأ واضح دون انهيار', { skip: !sdkServer && 'SDK غير مثبت' }, async () => {
  const m = createMcpManager({ store: memoryStore(), loadSdk, validateUrl: allowLocal, timeoutMs: 3000 });
  const id = m.add({ name: 'Dead', url: 'http://127.0.0.1:1/mcp' });
  const st = await m.connect(id);
  assert.equal(st.state, 'error'); assert.match(st.error, /تعذّر الاتصال/);
});
