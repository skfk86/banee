// محمّل المهارات (معيار SKILL.md المفتوح — agentskills.io) والإضافات التصريحية الآمنة (Plugins)
// يدعم التحميل التدريجي (المستوى ١ مضغوط دائماً، المستوى ٢ فقط عند الاستدعاء) والاكتشاف التلقائي من:
//   .banee/skills/*/SKILL.md · .opencode/skills/*/SKILL.md · .claude/skills/*/SKILL.md · .agents/skills/*/SKILL.md · ~/.banee/skills/*/SKILL.md
const fs = require('fs');
const os = require('os');
const path = require('path');

const BUILTIN_PLUGINS = [
  {
    id: 'quality-guard',
    name: 'حارس الجودة والأمان',
    description: 'فحوصات تلقائية بعد كل تعديل لمنع eval/new Function وتنبيه TODO غير المكتمل',
    rules: ['افحص كل ملف HTML/JS بـ check_js بعد تعديله', 'لا تضع أسراراً أو مفاتيح API داخل الكود'],
    checks: [
      { type: 'forbid', pattern: '\\beval\\s*\\(', message: 'ممنوع استخدام eval() لأسباب أمنية' },
      { type: 'forbid', pattern: 'new\\s+Function\\s*\\(', message: 'ممنوع استخدام new Function() لأسباب أمنية' },
      { type: 'warn', pattern: '\\bTODO\\b|\\bFIXME\\b', message: 'يوجد تعليق TODO/FIXME غير مكتمل' },
    ],
    builtin: true,
  },
];

function parseSkillMd(raw, fallbackId, filePath) {
  const txt = String(raw || '').replace(/\r\n/g, '\n').trim();
  const meta = {};
  let body = txt;
  const m = txt.match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/);
  if (m) {
    body = m[2].trim();
    m[1].split('\n').forEach((line) => {
      const kv = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
      if (!kv) return;
      meta[kv[1].toLowerCase()] = kv[2].trim().replace(/^["']|["']$/g, '');
    });
  }
  const name = String(meta.name || fallbackId || 'skill').toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 64);
  const triggers = meta.triggers ? String(meta.triggers).split(/[،,]/).map((x) => x.trim()).filter(Boolean) : [];
  return {
    name,
    title: meta.title || meta.name || fallbackId || name,
    description: String(meta.description || body.split('\n')[0] || 'مهارة مخصصة').slice(0, 220),
    triggers,
    body: body.slice(0, 16000),
    source: filePath || 'inline',
  };
}

function skillDirs(root) {
  return [
    path.join(root, '.banee', 'skills'),
    path.join(root, '.opencode', 'skills'),
    path.join(root, '.claude', 'skills'),
    path.join(root, '.agents', 'skills'),
    path.join(os.homedir(), '.banee', 'skills'),
  ];
}

function discoverSkills(root) {
  const found = new Map();
  for (const base of skillDirs(root)) {
    if (!fs.existsSync(base)) continue;
    let entries = [];
    try { entries = fs.readdirSync(base, { withFileTypes: true }); } catch (e) { continue; }
    for (const d of entries) {
      if (d.isDirectory()) {
        const f = path.join(base, d.name, 'SKILL.md');
        if (fs.existsSync(f)) {
          try {
            const sk = parseSkillMd(fs.readFileSync(f, 'utf8'), d.name, f);
            if (!found.has(sk.name)) found.set(sk.name, sk);
          } catch (e) {}
        }
      } else if (d.isFile() && /\.md$/i.test(d.name)) {
        const f = path.join(base, d.name);
        try {
          const sk = parseSkillMd(fs.readFileSync(f, 'utf8'), d.name.replace(/\.md$/i, ''), f);
          if (!found.has(sk.name)) found.set(sk.name, sk);
        } catch (e) {}
      }
    }
  }
  return [...found.values()];
}

function pluginDirs(root) {
  return [path.join(root, '.banee', 'plugins'), path.join(os.homedir(), '.banee', 'plugins')];
}

function discoverPlugins(root) {
  const out = [...BUILTIN_PLUGINS];
  const seen = new Set(out.map((p) => p.id));
  for (const dir of pluginDirs(root)) {
    if (!fs.existsSync(dir)) continue;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { continue; }
    for (const d of entries) {
      if (!d.isFile() || !/\.json$/i.test(d.name)) continue;
      const f = path.join(dir, d.name);
      try {
        const p = JSON.parse(fs.readFileSync(f, 'utf8'));
        const id = String(p.id || d.name.replace(/\.json$/i, ''));
        if (!p.name || seen.has(id)) continue;
        seen.add(id);
        out.push({
          id,
          name: String(p.name),
          description: String(p.description || ''),
          rules: Array.isArray(p.rules) ? p.rules.map(String) : [],
          checks: Array.isArray(p.checks) ? p.checks.filter((c) => c && c.pattern) : [],
          source: f,
          builtin: false,
        });
      } catch (e) {}
    }
  }
  return out;
}

function checkWithPlugins(code, plugins) {
  const errs = [], warns = [];
  for (const p of plugins || []) {
    for (const ck of p.checks || []) {
      try {
        const re = new RegExp(ck.pattern, ck.flags || 'i');
        if (re.test(String(code || ''))) {
          const msg = `[${p.name}] ${ck.message || ck.pattern}`;
          if (ck.type === 'forbid') errs.push(msg); else warns.push(msg);
        }
      } catch (e) {}
    }
  }
  return { errs, warns };
}

function skillsPromptSection(skills, plugins, loadedNames = []) {
  let t = '';
  if (skills.length) {
    t += '\n\n# المهارات المتاحة (SKILL.md — تحميل تدريجي)\n' +
      'استدعِ أداة `load_skill` بالاسم عند الحاجة فقط لتوفير السياق:\n' +
      skills.map((s) => `- \`${s.name}\`: ${s.description}`).join('\n');
    const active = skills.filter((s) => loadedNames.includes(s.name));
    if (active.length) {
      t += '\n\n# تعليمات المهارات المحمّلة حالياً (تبقى ثابتة حتى بعد ضغط السياق)\n' +
        active.map((s) => `## ${s.name}\n${s.body}`).join('\n\n');
    }
  }
  const rules = [];
  for (const p of plugins || []) for (const r of p.rules || []) if (r) rules.push(r);
  if (rules.length) {
    t += '\n\n# قواعد الإضافات المفعّلة\n' + rules.slice(0, 15).map((r) => `- ${r}`).join('\n');
  }
  return t;
}

module.exports = { parseSkillMd, discoverSkills, discoverPlugins, checkWithPlugins, skillsPromptSection, skillDirs, pluginDirs };
