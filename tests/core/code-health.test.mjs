// صحة الكود في www/index.html: كل سكربت صياغته سليمة، ما في دالة معرّفة مرتين في المستوى الأعلى (خلل stApprove المكرر)،
// وكل زر onclick="اسم(" بينادي دالة موجودة فعلاً
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const H = fs.readFileSync(new URL('../../www/index.html', import.meta.url), 'utf8');
const scripts = [...H.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const code = scripts.join('\n');

test('every inline script parses', () => {
  scripts.forEach((s, i) => { assert.doesNotThrow(() => new Function(s), 'script ' + (i + 1)); });
});

test('no top-level function is defined twice', () => {
  const seen = {}, dup = [];
  for (const m of code.matchAll(/^function\s+([A-Za-z_$][\w$]*)\s*\(/gm)) { if (seen[m[1]]) dup.push(m[1]); seen[m[1]] = 1; }
  assert.deepEqual(dup, [], 'duplicate: ' + dup.join(', '));
});

test('every onclick handler calls a function that exists', () => {
  const defined = new Set();
  for (const m of code.matchAll(/(?:^|[\s;{(])function\s+([A-Za-z_$][\w$]*)\s*\(/gm)) defined.add(m[1]);
  for (const m of code.matchAll(/(?:^|[\s;,])(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:function|\()/gm)) defined.add(m[1]);
  for (const m of code.matchAll(/window\.([A-Za-z_$][\w$]*)\s*=/g)) defined.add(m[1]);
  const BUILTIN = new Set(['if', 'return', 'event', 'this', 'closeModal', 'openModal', 'document', 'window', 'setTimeout', 'alert', 'confirm', 'prompt', 'history', 'location', 'navigator', 'Promise', 'JSON', 'String', 'Number', 'Math', 'Array', 'Object']);
  // الأزرار في HTML ثابت أو داخل نصوص JS (بعلامات \' أو ")
  const calls = new Set();
  for (const m of H.matchAll(/on(?:click|change|input|submit|keydown)=\\?["']([^"'\\]*)/g)) {
    for (const c of m[1].matchAll(/(?:^|[;\s(!&|])([A-Za-z_$][\w$]*)\s*\(/g)) calls.add(c[1]);
  }
  const missing = [...calls].filter(n => !defined.has(n) && !BUILTIN.has(n) && !/^(on|e|el|b|t|x)$/.test(n));
  assert.deepEqual(missing, [], 'missing: ' + missing.join(', '));
});
