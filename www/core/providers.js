// طبقة النماذج: محوّلات رقيقة لثلاث عائلات واجهات (OpenAI-compatible، Anthropic، Gemini) بواجهة واحدة:
//   model.complete({ system, messages, tools?, json?, signal }) → { text, toolCalls?, usage? }
// كل نموذج يعلن قدراته (tools, json, vision) ولا تُستخدم ميزة إلا إن أُعلنت، مع نزول تلقائي إن رفضها المزوّد.
const fatal = (msg) => Object.assign(new Error(msg), { fatal: true });

async function http(fetchFn, url, init, signal, label) {
  let r;
  try { r = await fetchFn(url, { ...init, signal }); }
  catch (e) { if (signal && signal.aborted) throw Object.assign(new Error('أُلغيت المهمة'), { cancelled: true }); throw new Error(label + ': تعذّر الاتصال (' + ((e && e.message) || 'network') + ')'); }
  const d = await r.json().catch(() => ({}));
  if (r.ok) return d;
  const msg = String((d.error && (d.error.message || d.error)) || d.message || ('HTTP ' + r.status));
  const err = (r.status === 401 || r.status === 403 || r.status === 402) ? fatal(label + ': ' + msg) : new Error(label + ': ' + msg);
  err.status = r.status; err.body = msg;
  throw err;
}

function oaiMessages(system, messages) {
  const out = [{ role: 'system', content: system }];
  for (const m of messages) {
    if (m.role === 'tool') out.push({ role: 'tool', tool_call_id: m.toolCallId, content: m.content });
    else if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length) out.push({ role: 'assistant', content: m.content || null, tool_calls: m.toolCalls.map(c => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input || {}) } })) });
    else out.push({ role: m.role, content: m.content });
  }
  return out;
}

export function openaiModel({ base, key, model, caps = {}, fetch: f = globalThis.fetch, headers = {}, label = 'OpenAI' }) {
  const capabilities = { tools: caps.tools !== false, json: caps.json !== false, vision: !!caps.vision };
  return {
    id: label + ':' + model, capabilities,
    async complete({ system, messages, tools, json, signal }) {
      const body = { model, messages: oaiMessages(system, messages) };
      if (tools && capabilities.tools) body.tools = tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input } }));
      if (json && capabilities.json) body.response_format = { type: 'json_object' };
      try {
        const d = await http(f, base.replace(/\/+$/, '') + '/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + key, ...headers }, body: JSON.stringify(body) }, signal, label);
        const msg = ((d.choices || [])[0] || {}).message || {};
        const text = typeof msg.content === 'string' ? msg.content : (msg.content || []).map(x => x.text || '').join('');
        const toolCalls = (msg.tool_calls || []).map(c => { let input = {}; try { input = JSON.parse(c.function.arguments || '{}'); } catch (e) {} return { id: c.id, name: c.function.name, input }; });
        return { text, toolCalls, usage: d.usage ? { in: d.usage.prompt_tokens || 0, out: d.usage.completion_tokens || 0 } : null };
      } catch (e) {
        // نزول تلقائي: المزوّد رفض Tool Calling أو JSON ← نعلن القدرة غير متاحة ونعيد المحاولة مرة
        if (e.status === 400 && body.tools && /tool|function/i.test(e.body || '')) { capabilities.tools = false; e.downgrade = 'tools'; throw e; }
        if (e.status === 400 && body.response_format && /response_format|json/i.test(e.body || '')) { capabilities.json = false; return this.complete({ system, messages, tools, json, signal }); }
        throw e;
      }
    }
  };
}

export function anthropicModel({ key, model, caps = {}, fetch: f = globalThis.fetch, base = 'https://api.anthropic.com/v1' }) {
  const capabilities = { tools: caps.tools !== false, json: false, vision: true };
  return {
    id: 'anthropic:' + model, capabilities,
    async complete({ system, messages, tools, signal }) {
      const msgs = [];
      for (const m of messages) {
        if (m.role === 'tool') { const block = { type: 'tool_result', tool_use_id: m.toolCallId, content: m.content }; const last = msgs[msgs.length - 1]; if (last && last.role === 'user' && Array.isArray(last.content) && last.content[0].type === 'tool_result') last.content.push(block); else msgs.push({ role: 'user', content: [block] }); }
        else if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length) msgs.push({ role: 'assistant', content: (m.content ? [{ type: 'text', text: m.content }] : []).concat(m.toolCalls.map(c => ({ type: 'tool_use', id: c.id, name: c.name, input: c.input || {} }))) });
        else msgs.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content || ' ' });
      }
      const body = { model, max_tokens: 16000, system, messages: msgs };
      if (tools && capabilities.tools) body.tools = tools.map(t => ({ name: t.name, description: t.description, input_schema: t.input }));
      const d = await http(f, base + '/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, body: JSON.stringify(body) }, signal, 'Claude');
      if (d.stop_reason === 'refusal') throw fatal('اعتذر Claude عن هذا الطلب');
      const blocks = d.content || [];
      return { text: blocks.filter(b => b.type === 'text').map(b => b.text).join(''), toolCalls: blocks.filter(b => b.type === 'tool_use').map(b => ({ id: b.id, name: b.name, input: b.input || {} })), usage: d.usage ? { in: d.usage.input_tokens || 0, out: d.usage.output_tokens || 0 } : null };
    }
  };
}

export function geminiModel({ key, model, caps = {}, fetch: f = globalThis.fetch, base = 'https://generativelanguage.googleapis.com/v1beta' }) {
  const capabilities = { tools: caps.tools !== false, json: true, vision: true };
  return {
    id: 'gemini:' + model, capabilities,
    async complete({ system, messages, tools, json, signal }) {
      const contents = [];
      for (const m of messages) {
        if (m.role === 'tool') contents.push({ role: 'user', parts: [{ functionResponse: { name: m.name, response: { content: m.content } } }] });
        else if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length) contents.push({ role: 'model', parts: (m.content ? [{ text: m.content }] : []).concat(m.toolCalls.map(c => ({ functionCall: { name: c.name, args: c.input || {} } }))) });
        else contents.push({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content || ' ' }] });
      }
      const body = { systemInstruction: { parts: [{ text: system }] }, contents, generationConfig: json && !tools ? { responseMimeType: 'application/json' } : {} };
      if (tools && capabilities.tools) body.tools = [{ functionDeclarations: tools.map(t => ({ name: t.name, description: t.description, parameters: t.input })) }];
      const d = await http(f, base + '/models/' + model + ':generateContent', { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) }, signal, 'Gemini');
      const parts = (((d.candidates || [])[0] || {}).content || {}).parts || [];
      return { text: parts.filter(p => p.text).map(p => p.text).join(''), toolCalls: parts.filter(p => p.functionCall).map((p, i) => ({ id: 'g' + Date.now() + i, name: p.functionCall.name, input: p.functionCall.args || {} })), usage: d.usageMetadata ? { in: d.usageMetadata.promptTokenCount || 0, out: d.usageMetadata.candidatesTokenCount || 0 } : null };
    }
  };
}

// محوّل لدالة قديمة (ask في الواجهة: نص ← نص) لاستخدامها في النواة بوضع JSON
export function legacyModel(askFn, id = 'legacy') {
  return {
    id, capabilities: { tools: false, json: true, vision: false },
    async complete({ system, messages }) {
      const text = messages.map(m => (m.role === 'assistant' ? 'أنت: ' : '') + m.content).join('\n\n');
      return { text: await askFn(system, text) };
    }
  };
}

// سلسلة احتياط: يجرّب النماذج بالترتيب؛ القدرات المعلنة = ما يدعمه الجميع حتى لا يتغير وضع الأدوات في منتصف المهمة
export function modelChain(models, { onFallback } = {}) {
  const capabilities = { tools: models.every(m => m.capabilities.tools), json: models.every(m => m.capabilities.json), vision: models.every(m => m.capabilities.vision) };
  return {
    id: models.map(m => m.id).join(' → '), capabilities,
    async complete(req) {
      let last;
      for (let i = 0; i < models.length; i++) {
        try { return await models[i].complete({ ...req, tools: capabilities.tools ? req.tools : undefined }); }
        catch (e) { last = e; if (e.cancelled) throw e; if (i < models.length - 1 && onFallback) onFallback(models[i].id, models[i + 1].id, e); }
      }
      throw last;
    }
  };
}

// سجل مزوّدين: إضافة مزوّد جديد = تسجيل مصنع، بلا تعديل النواة
export function createProviderRegistry() {
  const factories = { openai: openaiModel, anthropic: anthropicModel, gemini: geminiModel };
  return {
    register(kind, factory) { factories[kind] = factory; },
    create(cfg) { const f = factories[cfg.kind]; if (!f) throw new Error('نوع مزوّد غير معروف: ' + cfg.kind); return f(cfg); },
    chain(cfgs, opts) { return modelChain(cfgs.map(c => this.create(c)), opts); },
    kinds: () => Object.keys(factories)
  };
}
