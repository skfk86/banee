import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSkillMd, createSkillsManager } from '../../www/core/skills.js';
import { createToolRegistry } from '../../www/core/tools.js';
import { memoryStore } from '../../www/core/memory.js';

const MD = `---
name: arabic-invoice
description: >
  ينشئ فواتير عربية منسقة.
  استخدمها عند طلب فاتورة.
license: MIT
metadata:
  author: banee
  version: "1.2"
allowed-tools: read write
---
# الفاتورة
اتبع القالب في references/template.md`;

test('تحليل SKILL.md وفق المعيار', () => {
  const p = parseSkillMd(MD, 'arabic-invoice');
  assert.equal(p.ok, true, p.errors.join());
  assert.equal(p.skill.description, 'ينشئ فواتير عربية منسقة. استخدمها عند طلب فاتورة.');
  assert.deepEqual(p.skill.metadata, { author: 'banee', version: '1.2' });
  assert.deepEqual(p.skill.allowedTools, ['read', 'write']);
  assert.match(p.skill.body, /^# الفاتورة/);
  assert.equal(parseSkillMd(MD, 'other').ok, false);
  assert.equal(parseSkillMd('---\nname: Bad_Name\ndescription: x\n---\n').ok, false);
  assert.equal(parseSkillMd('بلا ترويسة').ok, false);
});

test('تثبيت، كتالوج مختصر، تحميل تدريجي، وقراءة ملف', async () => {
  const used = [], m = createSkillsManager({ store: memoryStore(), onUse: (n, w) => used.push(w) }), reg = createToolRegistry();
  const r = await m.install({ skillMd: MD, files: { 'references/template.md': 'قالب', 'scripts/gen.py': 'print(1)' } });
  assert.equal(r.digest.length, 64); assert.deepEqual(r.scripts, ['scripts/gen.py']);
  const cat = m.catalog(); assert.match(cat, /arabic-invoice/); assert.doesNotMatch(cat, /اتبع القالب/);
  m.registerTools(reg);
  const l = (await reg.run('skill_load', { name: 'arabic-invoice' })).result;
  assert.match(l.instructions, /القالب/); assert.match(l.note, /لا تُنفَّذ/);
  assert.equal((await reg.run('skill_read_file', { name: 'arabic-invoice', path: 'references/template.md' })).result, 'قالب');
  assert.equal((await reg.run('skill_read_file', { name: 'arabic-invoice', path: 'references/x.md' })).ok, false);
  assert.deepEqual(used, ['load', 'read:references/template.md']);
  m.setEnabled('arabic-invoice', false); assert.equal(m.catalog(), ''); assert.equal((await reg.run('skill_load', { name: 'arabic-invoice' })).ok, false);
  m.remove('arabic-invoice'); assert.equal(m.list().length, 0);
});

test('أمني: مسارات خبيثة وأحجام كبيرة مرفوضة', async () => {
  const m = createSkillsManager({ store: memoryStore(), limits: { fileBytes: 10 } });
  await assert.rejects(m.install({ skillMd: MD, files: { '../etc/passwd': 'x' } }), /غير مسموح/);
  await assert.rejects(m.install({ skillMd: MD, files: { 'references/../../x': 'x' } }), /غير مسموح/);
  await assert.rejects(m.install({ skillMd: MD, files: { 'references/a.md': 'طويل جداً جداً' } }), /كبير/);
});

test('استيراد من GitHub مع تسجيل الـ commit', async () => {
  const f = async (u) => {
    const j = (b) => ({ ok: true, json: async () => b, text: async () => b });
    if (u.includes('/commits/')) return j({ sha: 'abc123' });
    if (u.endsWith('/contents/skills/arabic-invoice?ref=main')) return j([{ name: 'SKILL.md', type: 'file', download_url: 'https://raw/x/SKILL.md' }, { name: 'references', type: 'dir' }]);
    if (u.includes('/contents/skills/arabic-invoice/references')) return j([{ name: 'template.md', type: 'file', size: 5, download_url: 'https://raw/x/t.md' }]);
    if (u === 'https://raw/x/SKILL.md') return j(MD);
    if (u === 'https://raw/x/t.md') return j('قالب');
    return { ok: false, status: 404 };
  };
  const m = createSkillsManager({ store: memoryStore(), fetch: f });
  await m.importGitHub('https://github.com/acme/skills/tree/main/skills/arabic-invoice');
  const s = m.list()[0];
  assert.deepEqual(s.source, { type: 'github', repo: 'acme/skills', path: 'skills/arabic-invoice', ref: 'main', commit: 'abc123' });
  assert.deepEqual(s.files, ['references/template.md']);
});
