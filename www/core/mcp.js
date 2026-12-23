// مدير الموصلات (MCP) فوق SDK الرسمي: إضافة/إزالة خوادم، اتصال (Streamable HTTP ثم SSE احتياطاً)، اكتشاف الأدوات والموارد والموجهات،
// تسجيل الأدوات في سجل النواة بمستوى خطورة من وصف الأداة نفسها، حالة اتصال وأخطاء، إعادة اتصال وإغلاق آمن.
// بيانات الاعتماد (رؤوس التفويض) تُحفظ منفصلة لكل مستخدم وموصل، ولا تدخل قائمة الخوادم ولا السياق.
import { isSafeUrl } from './research.js';

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20) || 'srv';

export function formatResult(r) {
  if (!r) return '';
  const parts = (r.content || []).map(c => c.type === 'text' ? c.text : c.type === 'resource' ? (c.resource && (c.resource.text || '[مورد: ' + c.resource.uri + ']')) : c.type === 'image' ? '[صورة ' + (c.mimeType || '') + ']' : c.type === 'resource_link' ? '[رابط مورد: ' + c.uri + ']' : '');
  let out = parts.filter(Boolean).join('\n');
  if (r.structuredContent && !out) out = JSON.stringify(r.structuredContent);
  return out.slice(0, 20000);
}

export function riskOf(tool, policy) {
  if (policy === 'allow') return 'read';            // صاحب الحساب وثق بكل أدوات هذا الموصل
  const a = tool.annotations || {};
  if (a.readOnlyHint === true) return 'read';
  if (a.destructiveHint === true) return 'destructive';
  return 'external';                                // الأصل: إجراء خارجي يطلب الموافقة
}

export function createMcpManager({ loadSdk = () => import('../vendor/mcp-sdk.js'), store, userId = 'local', registry, validateUrl = (u) => isSafeUrl(u), clientInfo = { name: 'banee', version: '1.0.0' }, timeoutMs = 20000 } = {}) {
  if (!store) throw new Error('store مطلوب');
  const K = 'mcp:' + userId + ':', live = new Map();   // id → { client, transport, status, unregister[] }
  const servers = () => store.get(K + 'servers') || [];
  const save = (l) => store.set(K + 'servers', l);
  const secret = (id) => store.get(K + 'secret:' + id) || {};
  const statusOf = (id) => (live.get(id) || {}).status || { state: 'disconnected' };

  function add({ name, url, headers, policy = 'ask', transport = 'auto' }) {
    const v = validateUrl(url); if (!v.ok) throw new Error('عنوان الموصل مرفوض: ' + v.reason);
    if (!['ask', 'allow'].includes(policy)) throw new Error('سياسة غير معروفة');
    const l = servers(); let id = slug(name || new URL(v.url).hostname), n = 1;
    while (l.some(s => s.id === id)) id = slug(name) + '_' + (++n);
    l.push({ id, name: String(name || id).slice(0, 60), url: v.url, policy, transport, enabled: true, added: Date.now() }); save(l);
    if (headers && Object.keys(headers).length) store.set(K + 'secret:' + id, headers);
    return id;
  }
  async function remove(id) { await disconnect(id); save(servers().filter(s => s.id !== id)); store.del(K + 'secret:' + id); }
  function update(id, patch) { const l = servers(), s = l.find(x => x.id === id); if (!s) throw new Error('موصل غير موجود'); if (patch.policy) { if (!['ask', 'allow'].includes(patch.policy)) throw new Error('سياسة غير معروفة'); s.policy = patch.policy; } if (typeof patch.enabled === 'boolean') s.enabled = patch.enabled; save(l); if (patch.headers) store.set(K + 'secret:' + id, patch.headers); }

  async function connect(id) {
    const s = servers().find(x => x.id === id); if (!s) throw new Error('موصل غير موجود');
    await disconnect(id);
    const v = validateUrl(s.url); if (!v.ok) throw new Error('عنوان الموصل مرفوض: ' + v.reason);
    const sdk = await loadSdk(), entry = { status: { state: 'connecting' }, unregister: [] }; live.set(id, entry);
    const opts = { requestInit: { headers: secret(id) } };
    const withTimeout = (p, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('انتهت مهلة ' + what)), timeoutMs))]);
    let client, transport, lastErr;
    for (const kind of s.transport === 'sse' ? ['sse'] : s.transport === 'http' ? ['http'] : ['http', 'sse']) {
      client = new sdk.Client(clientInfo, { capabilities: {} });
      transport = kind === 'http' ? new sdk.StreamableHTTPClientTransport(new URL(s.url), opts) : new sdk.SSEClientTransport(new URL(s.url), opts);
      try { await withTimeout(client.connect(transport), 'الاتصال'); lastErr = null; entry.kind = kind; break; }
      catch (e) { lastErr = e; try { await client.close(); } catch (x) {} if (/401|unauthori[sz]ed/i.test(String(e && (e.message || e.code)))) break; }
    }
    if (lastErr) {
      const auth = /401|unauthori[sz]ed/i.test(String(lastErr.message || lastErr.code));
      entry.status = { state: 'error', error: auth ? 'الموصل يحتاج تفويضاً: أضف مفتاح الوصول (Authorization) في إعداداته' : 'تعذّر الاتصال: ' + String(lastErr.message || lastErr).slice(0, 200), needsAuth: auth };
      return entry.status;
    }
    entry.client = client; entry.transport = transport;
    const caps = client.getServerCapabilities() || {};
    const all = async (fn, key) => { const out = []; let cursor; do { const r = await withTimeout(fn(cursor ? { cursor } : {}), 'الاكتشاف'); out.push(...(r[key] || [])); cursor = r.nextCursor; } while (cursor && out.length < 500); return out; };
    try {
      const tools = caps.tools ? await all(p => client.listTools(p), 'tools') : [];
      const resources = caps.resources ? await all(p => client.listResources(p), 'resources').catch(() => []) : [];
      const prompts = caps.prompts ? await all(p => client.listPrompts(p), 'prompts').catch(() => []) : [];
      entry.status = { state: 'connected', transport: entry.kind, server: client.getServerVersion(), tools: tools.map(t => ({ name: t.name, description: t.description || '', risk: riskOf(t, s.policy) })), resources: resources.map(r => ({ uri: r.uri, name: r.name, mimeType: r.mimeType })), prompts: prompts.map(p => ({ name: p.name, description: p.description, arguments: p.arguments || [] })) };
      if (registry) for (const t of tools) {
        const name = ('mcp_' + id + '_' + slug(t.name)).slice(0, 64);
        if (registry.has(name)) continue;
        entry.unregister.push(registry.register({
          name, source: 'mcp:' + id, risk: riskOf(t, s.policy), timeoutMs: timeoutMs * 3,
          description: '[' + s.name + '] ' + String(t.description || t.name).slice(0, 400),
          input: t.inputSchema && t.inputSchema.type === 'object' ? t.inputSchema : { type: 'object', properties: {} },
          execute: async (args) => { const r = await client.callTool({ name: t.name, arguments: args }); if (r.isError) throw new Error(formatResult(r) || 'فشلت أداة الموصل'); return formatResult(r); }
        }));
      }
      return entry.status;
    } catch (e) { entry.status = { state: 'error', error: 'فشل الاكتشاف: ' + String(e.message || e).slice(0, 200) }; return entry.status; }
  }
  async function disconnect(id) {
    const e = live.get(id); if (!e) return;
    for (const u of e.unregister || []) { try { u(); } catch (x) {} }
    if (e.client) { try { await e.client.close(); } catch (x) {} }
    live.delete(id);
  }
  async function readResource(id, uri) { const e = live.get(id); if (!e || !e.client) throw new Error('الموصل غير متصل'); const r = await e.client.readResource({ uri }); return (r.contents || []).map(c => c.text || '[ملف ' + (c.mimeType || '') + ']').join('\n').slice(0, 20000); }
  async function getPrompt(id, name, args = {}) { const e = live.get(id); if (!e || !e.client) throw new Error('الموصل غير متصل'); const r = await e.client.getPrompt({ name, arguments: args }); return (r.messages || []).map(m => m.role + ': ' + (m.content && (m.content.text || ''))).join('\n'); }
  // أدوات عامة للوكيل لقراءة موارد الموصلات وموجهاتها
  function registerCoreTools(reg = registry) {
    reg.register({ name: 'mcp_read_resource', risk: 'read', description: 'اقرأ مورداً (ملف/بيانات) من موصل MCP متصل بمعرّفه uri', input: { type: 'object', required: ['server', 'uri'], properties: { server: { type: 'string' }, uri: { type: 'string' } } }, execute: (i) => readResource(i.server, i.uri) });
    reg.register({ name: 'mcp_get_prompt', risk: 'read', description: 'اجلب موجهاً جاهزاً من موصل MCP متصل', input: { type: 'object', required: ['server', 'name'], properties: { server: { type: 'string' }, name: { type: 'string' }, args: { type: 'object' } } }, execute: (i) => getPrompt(i.server, i.name, i.args || {}) });
  }
  async function connectAll() { const out = {}; for (const s of servers().filter(x => x.enabled)) out[s.id] = await connect(s.id).catch(e => ({ state: 'error', error: e.message })); return out; }
  async function closeAll() { for (const id of [...live.keys()]) await disconnect(id); }
  return { add, remove, update, connect, disconnect, reconnect: connect, connectAll, closeAll, list: () => servers().map(s => ({ ...s, status: statusOf(s.id), hasSecret: !!Object.keys(secret(s.id)).length })), status: statusOf, readResource, getPrompt, registerCoreTools };
}
