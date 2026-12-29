// يستخرج «محرك البناء» من www/index.html إلى edge/src/core/engine.gen.js
// index.html يفضل هو المصدر الوحيد للكود؛ الخادم ياخد نفس الدوال حرفياً، والواجهة تُستبدل بدوال من المضيف (host).
// المنطق نفسه في engine-builder.mjs (تستعمله اختبارات الوحدات كمان)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { buildEngine } from './engine-builder.mjs';
export { HOST, ENTRY } from './engine-builder.mjs';

const SRC = new URL('../../www/index.html', import.meta.url);
const OUT = new URL('../src/core/engine.gen.js', import.meta.url);
const { out, need, hostList, lines } = buildEngine(readFileSync(SRC, 'utf8'));
mkdirSync(new URL('../src/core/', import.meta.url), { recursive: true });
writeFileSync(OUT, out);
console.log(`engine.gen.js: ${need.length} تعريف، ${lines} سطر؛ من المضيف: ${hostList.length}`);
console.log(hostList.join(' '));
