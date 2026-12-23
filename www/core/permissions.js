// مدير الصلاحيات: سياسة لكل مستوى خطورة، واستثناءات لكل أداة، وموافقة المستخدم عبر حدث approval_request
const DEFAULT = { read: 'allow', write: 'allow', external: 'ask', destructive: 'ask', financial: 'ask', code: 'ask' };

export function createPermissions({ policy = {}, perTool = {}, ask } = {}) {
  const pol = { ...DEFAULT, ...policy }, tools = { ...perTool }, remembered = new Map();
  function decision(tool) {
    if (tools[tool.name]) return tools[tool.name];
    return pol[tool.risk] || 'ask';
  }
  async function check(tool, input, ctx = {}) {
    const d = decision(tool);
    if (d === 'allow') return { ok: true };
    if (d === 'deny') return { ok: false, reason: 'هذه الأداة ممنوعة بسياسة الصلاحيات' };
    const key = tool.name + ':' + JSON.stringify(input || {});
    if (remembered.get(tool.name) === 'always') return { ok: true };
    if (!ask) return { ok: false, reason: 'تحتاج موافقة المستخدم ولا توجد واجهة موافقة' };
    const ans = await ask({ tool: tool.name, risk: tool.risk, description: tool.description, input, key, task: ctx.taskId });
    if (ans === 'always') { remembered.set(tool.name, 'always'); return { ok: true }; }
    return ans === true || ans === 'yes' ? { ok: true } : { ok: false, reason: 'رفض المستخدم تنفيذ هذا الإجراء' };
  }
  return { check, decision, setTool: (n, d) => { tools[n] = d; }, setPolicy: (r, d) => { pol[r] = d; }, policy: () => ({ ...pol }) };
}
