// سجل الأدوات المركزي: اسم فريد، وصف، مخطط إدخال (JSON Schema مبسّط)، مستوى خطورة، مهلة، تنفيذ بنتيجة منظمة، وسجل تنفيذ
export const RISKS = ['read', 'write', 'external', 'destructive', 'financial', 'code'];

export function validate(schema, value, path = 'input') {
  const errs = [];
  if (!schema) return errs;
  const t = schema.type;
  const typeOf = v => Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v;
  if (t) {
    const ok = t === 'integer' ? Number.isInteger(value) : t === 'number' ? typeof value === 'number' && isFinite(value) : typeOf(value) === t;
    if (!ok) { errs.push(path + ': يجب أن يكون ' + t); return errs; }
  }
  if (schema.enum && !schema.enum.includes(value)) errs.push(path + ': قيمة غير مسموحة');
  if (t === 'string') {
    if (schema.minLength != null && value.length < schema.minLength) errs.push(path + ': أقصر من المسموح');
    if (schema.maxLength != null && value.length > schema.maxLength) errs.push(path + ': أطول من المسموح');
  }
  if (t === 'object') {
    for (const k of schema.required || []) if (value[k] === undefined) errs.push(path + '.' + k + ': مطلوب');
    for (const [k, sub] of Object.entries(schema.properties || {})) if (value[k] !== undefined) errs.push(...validate(sub, value[k], path + '.' + k));
    if (schema.additionalProperties === false) for (const k of Object.keys(value)) if (!(schema.properties || {})[k]) errs.push(path + '.' + k + ': حقل غير معروف');
  }
  if (t === 'array') {
    if (schema.maxItems != null && value.length > schema.maxItems) errs.push(path + ': عناصر أكثر من المسموح');
    if (schema.items) value.forEach((v, i) => errs.push(...validate(schema.items, v, path + '[' + i + ']')));
  }
  return errs;
}

export function createToolRegistry({ now = () => Date.now() } = {}) {
  const tools = new Map(), runs = [];
  function register(def) {
    if (!def || !/^[a-z][a-z0-9_.-]{1,63}$/.test(def.name || '')) throw new Error('اسم أداة غير صالح: ' + (def && def.name));
    if (tools.has(def.name)) throw new Error('أداة مكررة: ' + def.name);
    if (typeof def.execute !== 'function') throw new Error('الأداة بلا تنفيذ: ' + def.name);
    const risk = def.risk || 'read';
    if (!RISKS.includes(risk)) throw new Error('مستوى خطورة غير معروف: ' + risk);
    tools.set(def.name, { description: '', input: { type: 'object', properties: {} }, timeoutMs: 30000, source: 'core', ...def, risk });
    return () => tools.delete(def.name);
  }
  async function run(name, input, ctx = {}) {
    const t = tools.get(name), started = now();
    const rec = { name, input, started, ok: false };
    runs.push(rec); if (runs.length > 300) runs.shift();
    if (!t) { rec.error = 'أداة غير معروفة'; return { ok: false, error: 'أداة غير معروفة: ' + name + '. الأدوات المتاحة: ' + [...tools.keys()].join(', ') }; }
    const errs = validate(t.input, input == null ? {} : input);
    if (errs.length) { rec.error = errs.join('; '); return { ok: false, error: 'مدخلات غير صالحة: ' + errs.slice(0, 5).join('؛ ') }; }
    let timer;
    try {
      const timeout = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('انتهت مهلة الأداة (' + Math.round(t.timeoutMs / 1000) + ' ث)')), t.timeoutMs); });
      const aborted = ctx.signal ? new Promise((_, rej) => { if (ctx.signal.aborted) rej(new Error('أُلغيت المهمة')); ctx.signal.addEventListener('abort', () => rej(new Error('أُلغيت المهمة')), { once: true }); }) : null;
      const out = await Promise.race([Promise.resolve().then(() => t.execute(input || {}, ctx)), timeout].concat(aborted ? [aborted] : []));
      rec.ok = true; rec.ms = now() - started;
      return { ok: true, result: out };
    } catch (e) {
      rec.error = String((e && e.message) || e); rec.ms = now() - started;
      return { ok: false, error: rec.error };
    } finally { clearTimeout(timer); }
  }
  return {
    register, run,
    get: n => tools.get(n),
    has: n => tools.has(n),
    list: (filter) => [...tools.values()].filter(t => !filter || filter(t)),
    // وصف مختصر للنموذج (أو بصيغة Tool Calling الأصلية)
    describe: (names) => [...tools.values()].filter(t => !names || names.includes(t.name)).map(t => ({ name: t.name, description: t.description, input: t.input, risk: t.risk })),
    history: () => runs.slice()
  };
}
