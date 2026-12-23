// مدير المهارات وفق معيار Agent Skills المفتوح (agentskills.io): SKILL.md بترويسة YAML + تعليمات + ملفات تابعة.
// إفصاح تدريجي: ① الاسم والوصف فقط في سياق النموذج ② التعليمات عند الحاجة (skill_load) ③ الملفات التابعة عند طلبها (skill_read_file).
// السكربتات لا تُنفَّذ داخل التطبيق (لا بيئة معزولة آمنة في WebView)؛ تُعرض للمستخدم فقط.
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// محلل YAML مصغّر لما يحتاجه المعيار: مفاتيح بسيطة، نصوص بين علامات تنصيص، ونص متعدد الأسطر (| أو >)، وخريطة metadata بمستوى واحد
function parseYaml(src) {
  const out = {}, lines = src.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(lines[i]); if (!m) continue;
    let [, k, v] = m;
    if (v === '|' || v === '>' || v === '|-' || v === '>-') { const buf = []; while (i + 1 < lines.length && /^\s+/.test(lines[i + 1])) buf.push(lines[++i].trim()); v = buf.join(v[0] === '|' ? '\n' : ' '); }
    else if (v === '') { const map = {}; while (i + 1 < lines.length && /^\s+[\w-]+:/.test(lines[i + 1])) { const mm = /^\s+([\w-]+):\s*(.*)$/.exec(lines[++i]); map[mm[1]] = mm[2].replace(/^["']|["']$/g, ''); } v = map; }
    else v = v.replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
    out[k] = v;
  }
  return out;
}

export function parseSkillMd(raw, dirName) {
  const src = String(raw || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'), errors = [];
  const fm = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(src);
  if (!fm) return { ok: false, errors: ['لا توجد ترويسة YAML بين ---'] };
  const y = parseYaml(fm[1]);
  const name = String(y.name || ''), description = String(y.description || '');
  if (!NAME.test(name) || name.length > 64) errors.push('name: حروف إنجليزية صغيرة وأرقام وشرطات فقط (حتى ٦٤)');
  if (dirName && name && name !== dirName) errors.push('name يجب أن يطابق اسم المجلد (' + dirName + ')');
  if (!description || description.length > 1024) errors.push('description مطلوب (حتى ١٠٢٤ حرفاً)');
  if (y.compatibility && String(y.compatibility).length > 500) errors.push('compatibility أطول من ٥٠٠');
  return { ok: !errors.length, errors, skill: { name, description, license: y.license || '', compatibility: y.compatibility || '', metadata: typeof y.metadata === 'object' ? y.metadata : {}, allowedTools: String(y['allowed-tools'] || '').split(/\s+/).filter(Boolean), body: fm[2].trim() } };
}

async function sha256(text) {
  const d = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export function createSkillsManager({ store, userId = 'local', fetch: f = globalThis.fetch, onUse, limits = {} } = {}) {
  if (!store) throw new Error('store مطلوب');
  const L = { files: 30, fileBytes: 200000, totalBytes: 1500000, ...limits }, K = 'skills:' + userId + ':';
  const all = () => store.get(K + 'list') || [];
  const save = (l) => store.set(K + 'list', l);
  async function install({ skillMd, files = {}, source = { type: 'text' }, dirName }) {
    const p = parseSkillMd(skillMd, dirName); if (!p.ok) throw new Error('مهارة غير صالحة: ' + p.errors.join('؛ '));
    const paths = Object.keys(files);
    if (paths.length > L.files) throw new Error('ملفات أكثر من المسموح (' + L.files + ')');
    let total = skillMd.length;
    for (const path of paths) {
      if (!/^(scripts|references|assets)\/[\w.\/-]+$/.test(path) || path.includes('..')) throw new Error('مسار ملف غير مسموح: ' + path);
      if (typeof files[path] !== 'string' || files[path].length > L.fileBytes) throw new Error('ملف كبير أو غير نصي: ' + path);
      total += files[path].length;
    }
    if (total > L.totalBytes) throw new Error('حجم المهارة أكبر من المسموح');
    const digest = await sha256(skillMd + '\n' + paths.sort().map(x => x + '\n' + files[x]).join('\n'));
    const l = all().filter(s => s.name !== p.skill.name);
    l.push({ ...p.skill, files: paths, enabled: true, source, digest, installed: Date.now() });
    save(l); store.set(K + 'files:' + p.skill.name, files);
    return { name: p.skill.name, digest, scripts: paths.filter(x => x.startsWith('scripts/')) };
  }
  // استيراد من مستودع GitHub عام: owner/repo[/path] و ref اختياري، مع تسجيل الـ commit للتحقق من المصدر
  async function importGitHub(spec, ref = '') {
    const m = /^(?:https:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+)(?:\/(?:tree\/([\w.\/-]+?)\/)?(.*))?$/.exec(String(spec).trim().replace(/\/+$/, ''));
    if (!m) throw new Error('صيغة المستودع: owner/repo/path');
    const [, owner, repo, treeRef, path = ''] = m, r0 = ref || treeRef || '';
    const api = (p) => f('https://api.github.com/repos/' + owner + '/' + repo + p, { headers: { Accept: 'application/vnd.github+json' } }).then(async x => { if (!x.ok) throw new Error('GitHub ' + x.status); return x.json(); });
    const q = r0 ? '?ref=' + encodeURIComponent(r0) : '';
    const commit = await api('/commits/' + encodeURIComponent(r0 || 'HEAD'));
    const ls = await api('/contents/' + path + q);
    const md = (Array.isArray(ls) ? ls : []).find(x => x.name === 'SKILL.md'); if (!md) throw new Error('لا يوجد SKILL.md في ' + (path || 'جذر المستودع'));
    const text = async (u) => { const x = await f(u); if (!x.ok) throw new Error('تعذّر تحميل ' + u); return x.text(); };
    const files = {};
    for (const dir of ['references', 'assets', 'scripts']) {
      const d = (Array.isArray(ls) ? ls : []).find(x => x.name === dir && x.type === 'dir'); if (!d) continue;
      const items = await api('/contents/' + (path ? path + '/' : '') + dir + q);
      for (const it of items.filter(x => x.type === 'file' && x.size <= L.fileBytes && /\.(md|txt|json|ya?ml|csv|py|sh|js|ts|html|css)$/i.test(x.name)).slice(0, L.files)) files[dir + '/' + it.name] = await text(it.download_url);
    }
    return install({ skillMd: await text(md.download_url), files, dirName: path ? path.split('/').pop() : undefined, source: { type: 'github', repo: owner + '/' + repo, path, ref: r0 || 'HEAD', commit: commit.sha } });
  }
  function get(name) { return all().find(s => s.name === name); }
  function load(name) { const s = get(name); if (!s || !s.enabled) throw new Error('مهارة غير متاحة: ' + name); if (onUse) onUse(name, 'load'); return { name, instructions: s.body, files: s.files, note: s.files.some(x => x.startsWith('scripts/')) ? 'السكربتات لا تُنفَّذ داخل بانِي؛ اتبع التعليمات أو اقرأ الملفات المرجعية بدلها' : undefined }; }
  function readFile(name, path) {
    const s = get(name); if (!s || !s.enabled) throw new Error('مهارة غير متاحة: ' + name);
    if (!s.files.includes(path)) throw new Error('ملف غير موجود في المهارة: ' + path + '. المتاح: ' + s.files.join(', '));
    if (onUse) onUse(name, 'read:' + path);
    return (store.get(K + 'files:' + name) || {})[path] || '';
  }
  return {
    install, importGitHub, load, readFile, get,
    list: () => all().map(({ body, ...s }) => s),
    remove(name) { save(all().filter(s => s.name !== name)); store.del(K + 'files:' + name); },
    setEnabled(name, on) { const l = all(), s = l.find(x => x.name === name); if (!s) throw new Error('مهارة غير موجودة'); s.enabled = !!on; save(l); },
    // ① المستوى الأول: كتالوج مختصر للسياق (الاسم والوصف فقط)
    catalog() { const l = all().filter(s => s.enabled); return l.length ? '\n\n## المهارات المتاحة (حمّل التعليمات بـ skill_load عند الحاجة فقط)\n' + l.map(s => '- ' + s.name + ': ' + s.description.slice(0, 300)).join('\n') : ''; },
    registerTools(reg) {
      reg.register({ name: 'skill_load', risk: 'read', description: 'حمّل التعليمات الكاملة لمهارة من القائمة قبل استخدامها', input: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } }, execute: (i) => load(i.name) });
      reg.register({ name: 'skill_read_file', risk: 'read', description: 'اقرأ ملفاً مرجعياً تابعاً لمهارة (references/… أو assets/…)', input: { type: 'object', required: ['name', 'path'], properties: { name: { type: 'string' }, path: { type: 'string' } } }, execute: (i) => readFile(i.name, i.path) });
    }
  };
}
