// طبقة الواجهة (API Layer): نقطة الدخول الوحيدة التي تستخدمها واجهة التطبيق. الواجهة لا تعرف تفاصيل الوحدات الداخلية.
// const rt = createAgentRuntime({ model, userId, onApproval, research: { providers, fetchText } });
// const job = rt.start('مهمة'); job.on('tool_call', e => …); const result = await job.done; job.cancel();
import { createEmitter, EVENTS } from './events.js';
import { createToolRegistry } from './tools.js';
import { createPermissions } from './permissions.js';
import { createAgent } from './agent.js';
import { createMemory, localStore, memoryStore } from './memory.js';
import { createResearch } from './research.js';
import { createMcpManager } from './mcp.js';
import { createSkillsManager } from './skills.js';
import { createPluginManager } from './plugins.js';
export { EVENTS };
export * from './providers.js';
export { searchProviders, isSafeUrl } from './research.js';
export { parseSkillMd } from './skills.js';
export { validateManifest } from './plugins.js';

export function createAgentRuntime(cfg) {
  const { model, userId = 'local', system = '', limits, subagents, policy, onApproval, research, tools: extraTools = [] } = cfg;
  const store = cfg.store || (globalThis.localStorage ? localStore() : memoryStore());
  const tools = createToolRegistry();
  const memory = createMemory({ store, userId });
  const permissions = createPermissions({ policy, ask: onApproval });
  if (research && research.providers && research.providers.length) createResearch(research).registerTools(tools);
  tools.register({ name: 'remember', risk: 'write', description: 'احفظ تفضيلاً أو حقيقة ثابتة قالها المستخدم صراحة (لا أسرار ولا تخمين)', input: { type: 'object', required: ['text'], properties: { text: { type: 'string', maxLength: 400 } } }, execute: (i) => { const r = memory.remember(i.text); if (!r.ok) throw new Error(r.reason); return 'حُفظ'; } });
  for (const t of extraTools) tools.register(t);
  // الموصلات والمهارات والإضافات: كلها تسجّل أدواتها في نفس السجل وتمر بنفس الصلاحيات
  const mcp = createMcpManager({ store, userId, registry: tools, ...(cfg.loadMcpSdk ? { loadSdk: cfg.loadMcpSdk } : {}) });
  mcp.registerCoreTools();
  const skills = createSkillsManager({ store, userId });
  skills.registerTools(tools);
  const plugins = createPluginManager({ store, userId, registry: tools, skills, mcp, appVersion: cfg.appVersion || '1.0.0' });
  const saved = new Map();
  function start(task, opts = {}) {
    const emitter = createEmitter(), ctrl = new AbortController();
    const agent = createAgent({ model, tools, permissions, emitter, memory, system: system + skills.catalog(), limits, subagents });
    // تبدأ المهمة في الدورة التالية حتى تشترك الواجهة في الأحداث أولاً (فلا يفوتها task_start)
    const done = Promise.resolve().then(() => agent.run(task, { signal: ctrl.signal, state: opts.resume ? saved.get(opts.resume) : undefined, allowedTools: opts.allowedTools })).then((r) => { saved.set(r.taskId, r.state); if (saved.size > 20) saved.delete(saved.keys().next().value); return r; });
    return { on: emitter.on, done, cancel: () => ctrl.abort(), history: emitter.history };
  }
  return { start, tools, memory, permissions, mcp, skills, plugins, resumable: () => [...saved.keys()] };
}
