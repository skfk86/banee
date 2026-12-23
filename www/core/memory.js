// الذاكرة متعددة المستويات: تفضيلات، حقائق طويلة المدى باسترجاع، سجل مهام، سجل أدوات، وملخص محادثة.
// معزولة لكل مستخدم (مساحة اسم)، ترفض حفظ الأسرار، ولا تُرسل كلها للنموذج: فقط ما يتصل بالمهمة الحالية.
const SECRET = new RegExp([
  'sk-[A-Za-z0-9_-]{16,}', 'AIza[0-9A-Za-z_-]{20,}', 'gh[pousr]_[A-Za-z0-9]{20,}', 'github_pat_[A-Za-z0-9_]{20,}', 'xox[abprs]-[A-Za-z0-9-]{10,}', 'gsk_[A-Za-z0-9]{20,}', 'xai-[A-Za-z0-9]{20,}',
  '-----BEGIN [A-Z ]*PRIVATE KEY',
  // كلمات دالة على سر متبوعة بقيمة (حدود الكلمة بـ \p{L} لأن \b لا يعمل مع العربية)
  '(?<![\\p{L}\\p{N}])(password|passwd|pwd|api[_ -]?key|secret|token|كلمة\\s*(ال)?مرور|كلمة\\s*السر|الرقم\\s*السري|رمز\\s*(الدخول|التحقق))(?![\\p{L}\\p{N}])\\s*[:=：]\\s*\\S+',
  '(?<![\\p{N}])\\d{13,19}(?![\\p{N}])'
].join('|'), 'iu');
export const isSecret = (t) => SECRET.test(String(t || ''));

export function memoryStore() { const m = new Map(); return { get: k => m.has(k) ? JSON.parse(m.get(k)) : null, set: (k, v) => m.set(k, JSON.stringify(v)), del: k => m.delete(k), keys: () => [...m.keys()] }; }
export function localStore(ls = globalThis.localStorage) {
  return { get: k => { try { return JSON.parse(ls.getItem(k) || 'null'); } catch (e) { return null; } }, set: (k, v) => { try { ls.setItem(k, JSON.stringify(v)); } catch (e) {} }, del: k => { try { ls.removeItem(k); } catch (e) {} }, keys: () => { const o = []; for (let i = 0; i < ls.length; i++) o.push(ls.key(i)); return o; } };
}

// تطبيع عربي بسيط للبحث: حذف التشكيل والتطويل، توحيد الألف والياء والتاء المربوطة، وحذف «ال» و«و»
function norm(t) {
  return String(t || '').toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .split(/[^\p{L}\p{N}]+/u).map(w => w.replace(/^(وال|بال|كال|فال|لل|ال)(?=\p{L}{3,})/u, '').replace(/^[ولبف](?=\p{L}{4,})/u, '')).filter(w => w.length > 1);
}

export function createMemory({ store = memoryStore(), userId = 'local', limits = {} } = {}) {
  if (!/^[\w.@-]{1,128}$/.test(userId)) throw new Error('معرّف مستخدم غير صالح');
  const L = { facts: 200, tasks: 30, tools: 60, ctxChars: 1800, ...limits }, ns = 'mem:' + userId + ':';
  const get = (k, d) => store.get(ns + k) || d, set = (k, v) => store.set(ns + k, v);
  function remember(text, tags = []) {
    text = String(text || '').trim().slice(0, 400);
    if (!text) return { ok: false, reason: 'فارغ' };
    if (isSecret(text)) return { ok: false, reason: 'لا تُحفظ الأسرار أو كلمات المرور أو المفاتيح في الذاكرة' };
    const facts = get('facts', []).filter(f => f.text !== text);
    facts.push({ text, tags, at: Date.now() }); set('facts', facts.slice(-L.facts));
    return { ok: true };
  }
  function recall(query, k = 5) {
    const q = new Set(norm(query)); if (!q.size) return [];
    const qs = [...q], near = (x) => qs.some(y => x === y || (Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x))));
    return get('facts', []).map(f => { const w = norm(f.text + ' ' + (f.tags || []).join(' ')); const hit = w.filter(near).length; return { f, score: hit ? hit / Math.sqrt(w.length) + f.at / 1e15 : 0 }; })
      .filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, k).map(x => x.f);
  }
  return {
    userId, remember, recall,
    setPref(key, value) { if (isSecret(value)) return { ok: false, reason: 'لا تُحفظ الأسرار في التفضيلات' }; const p = get('prefs', {}); p[String(key).slice(0, 60)] = String(value).slice(0, 200); set('prefs', p); return { ok: true }; },
    prefs: () => get('prefs', {}),
    recordTask(task, answer) { const t = get('tasks', []); t.push({ task: String(task).slice(0, 300), answer: isSecret(answer) ? '[حُذف لاحتوائه بيانات حساسة]' : String(answer || '').slice(0, 300), at: Date.now() }); set('tasks', t.slice(-L.tasks)); },
    recordTool(name, input, ok) { const t = get('tools', []); t.push({ name, ok, at: Date.now(), input: isSecret(JSON.stringify(input || {})) ? '[مخفي]' : JSON.stringify(input || {}).slice(0, 160) }); set('tools', t.slice(-L.tools)); },
    toolHistory: () => get('tools', []),
    setSummary(s) { set('summary', isSecret(s) ? '' : String(s || '').slice(0, 2000)); },
    // ما يُضاف لتعليمات النموذج: التفضيلات + الحقائق ذات الصلة + مهام سابقة مشابهة، بحد أقصى للحجم
    contextFor(task) {
      const p = get('prefs', {}), facts = recall(task, 6), tasks = get('tasks', []).filter(t => norm(t.task).some(w => norm(task).includes(w))).slice(-3), sum = get('summary', '');
      let out = '';
      if (Object.keys(p).length) out += '\n\n## تفضيلات المستخدم\n' + Object.entries(p).map(([k, v]) => '- ' + k + ': ' + v).join('\n');
      if (facts.length) out += '\n\n## من ذاكرة المستخدم (ذات صلة بالطلب)\n' + facts.map(f => '- ' + f.text).join('\n');
      if (tasks.length) out += '\n\n## مهام سابقة مشابهة\n' + tasks.map(t => '- ' + t.task + ' ← ' + t.answer).join('\n');
      if (sum) out += '\n\n## ملخص ما سبق في المحادثة\n' + sum;
      return out.slice(0, L.ctxChars);
    },
    forgetAll() { for (const k of store.keys()) if (k.indexOf(ns) === 0) store.del(k); },
    export: () => ({ prefs: get('prefs', {}), facts: get('facts', []), tasks: get('tasks', []), tools: get('tools', []), summary: get('summary', '') })
  };
}
