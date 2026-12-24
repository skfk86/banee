// يستخرج «محرك البناء» من www/index.html إلى edge/src/core/engine.gen.js
// index.html يفضل هو المصدر الوحيد للكود؛ الخادم ياخد نفس الدوال حرفياً، والواجهة تُستبدل بدوال من المضيف (host).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';

const SRC = new URL('../../www/index.html', import.meta.url);
const OUT = new URL('../src/core/engine.gen.js', import.meta.url);
const html = readFileSync(SRC, 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const js = scripts.reduce((a, b) => (b.length > a.length ? b : a));
const ast = acorn.parse(js, { ecmaVersion: 'latest', sourceType: 'script' });

// الدوال اللي بتلمس الشاشة أو الجهاز: المضيف بيوفّر بديلها (في التلفون: الأصلية، في الخادم: نسخة بلا واجهة)
export const HOST = [
  'toast', 'renderJob', 'refreshJob', 'renderApps', 'openJobView', 'openStudio', 'saveApps', 'flushSave',
  'updatePlan', 'showOwnRules', 'runtimeTest', 'specMode', 'getKey', 'setCredits', 'updateBuildBadge',
  'isNative', 'netReq', 'reportErr', 'liveState', 'liveWait', 'openLive', 'firstWinOffer', 'askReview',
  'designAudit', 'shootScreens', 'runFlows', 'agentFix', 'freeEngine', 'engChip', 'engLoad', 'keyMode',
  'localKey', 'provCfg', 'nextModel', 'cloudSync', 'saveProfile', 'agCfg', 'skCfg', 'mcpList', 'dataModule',
  'collectSetup', 'webCfgUi', 'adminEntryBox', 'ask',
  'Ads', 'Billing', 'bgKeepSync', 'bgPlugin', 'renderPlans', 'needKeyMsg', 'keyItemSync', 'openKeyModal', 'renderEngine',
  'pvRender', 'openModal', 'closeModal', 'curPlan'
];
const ENTRY = ['runBuild', 'newSteps', 'findApp', 'ROLES', 'MODELS', 'thinkCfg', 'partsOf', 'checkScreen', 'crossCheck'];

// كل تعريف على المستوى الأعلى: الاسم ← العقدة
const decl = new Map();
for (const n of ast.body) {
  if (n.type === 'FunctionDeclaration') decl.set(n.id.name, n);
  else if (n.type === 'VariableDeclaration') for (const d of n.declarations) if (d.id.type === 'Identifier') decl.set(d.id.name, n);
}
function refs(node) {
  const out = new Set();
  walk.full(node, x => { if (x.type === 'Identifier') out.add(x.name); });
  return out;
}
// تعديلات على المستوى الأعلى لمتغيّر مضمّن: ROLES.designer = ... أو Object.assign(KITS, ...)
function rootOf(x) { while (x && (x.type === 'MemberExpression')) x = x.object; return x && x.type === 'Identifier' ? x.name : null; }
const mutations = ast.body.filter(n => n.type === 'ExpressionStatement').map(n => {
  const e = n.expression; let target = null;
  if (e.type === 'AssignmentExpression' && e.left.type === 'MemberExpression') target = rootOf(e.left);
  else if (e.type === 'CallExpression' && e.callee.type === 'MemberExpression' && e.callee.object.type === 'Identifier' && e.callee.object.name === 'Object' && e.arguments[0]) target = rootOf(e.arguments[0]);
  return target ? { n, target } : null;
}).filter(Boolean);
const need = new Set(), hostUsed = new Set(), stack = [...ENTRY], extra = new Set();
function grow() {
  while (stack.length) {
    const name = stack.pop();
    if (need.has(name)) continue;
    if (HOST.includes(name)) { hostUsed.add(name); continue; }
    const n = decl.get(name); if (!n) continue;
    need.add(name);
    for (const r of refs(n)) if (decl.has(r) && !need.has(r)) stack.push(r);
  }
}
for (let changed = true; changed;) {
  grow(); changed = false;
  for (const m of mutations) if (!extra.has(m.n) && need.has(m.target)) {
    extra.add(m.n); changed = true;
    for (const r of refs(m.n)) if (decl.has(r) && !need.has(r)) stack.push(r);
  }
}
// اكتب العقد بترتيبها الأصلي (التعريفات المتغيرة بتعتمد على الترتيب)
const nodes = [...new Set([...need].map(k => decl.get(k)).concat([...extra]))].sort((a, b) => a.start - b.start);
// Workers ما بيسمح بـ new Function: فحص الصياغة بيمر بالمضيف (التلفون: Function الأصلية، الخادم: acorn)
const body = nodes.map(n => js.slice(n.start, n.end)).join('\n').replace(/\bnew Function\(/g, '__newFunction(');
const hostList = [...hostUsed].sort();
const out = `// ملف مولَّد تلقائياً من www/index.html بواسطة tools/extract-core.mjs — لا تعدّله يدوياً
// ${need.size} تعريف من كود التطبيق نفسه، والواجهة من المضيف: ${hostList.join(', ')}
/* eslint-disable */
export function createEngine(host) {
  var window = host.window || {}, document = host.document || null, localStorage = host.localStorage, navigator = host.navigator || {};
  var __newFunction = host.newFunction || function(){ return Function.apply(null, arguments); };
  var ${hostList.map(h => `${h} = host.${h}`).join(',\n    ')};
${body}
  return { ${ENTRY.join(", ")}, S: typeof S !== 'undefined' ? S : null, _names: ${JSON.stringify([...need])} };
}
`;
mkdirSync(new URL('../src/core/', import.meta.url), { recursive: true });
writeFileSync(OUT, out);
console.log(`engine.gen.js: ${need.size} تعريف، ${body.split('\n').length} سطر؛ من المضيف: ${hostList.length}`);
console.log(hostList.join(' '));
