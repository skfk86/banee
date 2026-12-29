// يحمّل دوال من www/index.html في Node بلا متصفح: نفس الباني اللي بيطلّع نسخة الخادم (edge/tools/engine-builder.mjs).
// الدوال اللي بتلمس الشاشة أو الجهاز (HOST) بتجي من المضيف؛ ما مرّرتها هنا تبقى دالة فاضية.
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildEngine, HOST } from '../../edge/tools/engine-builder.mjs';

const HTML = readFileSync(new URL('../../www/index.html', import.meta.url), 'utf8');
let n = 0;
export function memStorage() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), clear: () => m.clear(), key: i => [...m.keys()][i] || null, get length() { return m.size; } };
}
export async function loadEngine(names, host = {}) {
  const { out } = buildEngine(HTML, { entry: names, host: HOST });
  const file = join(tmpdir(), `banee-engine-${process.pid}-${++n}.mjs`);
  writeFileSync(file, out);
  const mod = await import(pathToFileURL(file).href);
  const base = { window: {}, localStorage: memStorage(), navigator: { onLine: true } };
  for (const h of HOST) base[h] = () => undefined;
  return mod.createEngine(Object.assign(base, host));
}
