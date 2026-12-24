// البناء في السحابة: جولات المحرك بلا شاشة بردود ذكاء تجريبية (بلا Workers ولا شبكة)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runRound } from '../src/core-runner.js';

const plan = {
  name: 'حلويات التجربة', screens: [
    { id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true, purpose: 'عرض المنتجات' },
    { id: 'cart', route: '/cart', title: 'السلة', icon: 'shopping-cart', nav: true, purpose: 'السلة والطلب' },
    { id: 'orders', route: '/orders', title: 'طلباتي', icon: 'package', nav: true, purpose: 'متابعة الطلبات' }
  ],
  collections: [{ name: 'orders', fields: ['status', 'total'] }], roles: [], flows: []
};
const screenCode = s => '```javascript\nApp.screen({\n  id: \'' + s.id + '\', route: \'' + s.route + '\', title: \'' + s.title + '\', icon: \'' + s.icon + '\', nav: true,\n  render() { return `<div class="hero"><h1>' + s.title + '</h1></div><div id="list"></div>`; },\n  async mount(el) { const items = await DB.list(\'orders\'); el.querySelector(\'#list\').innerHTML = items.length ? items.map(o => `<div class="card">${UI.esc(o.status)}</div>`).join(\'\') : UI.empty(\'package\', \'لا طلبات\'); }\n});\n```';
function fakeAsk(calls) {
  return async (role, req) => {
    calls.push(role);
    const txt = req.contents[0].parts[0].text || '';
    if (role === 'designer') return JSON.stringify({ primary: '#C2185B', name: 'وردي', mood: 'دافئ' });
    if (role === 'stylist') return JSON.stringify({ css: '.x-hero{padding:24px;border-radius:20px;background:var(--primary-soft)}'.repeat(5), components: [] });
    if (role === 'planner') return JSON.stringify(plan);
    if (role === 'content') return JSON.stringify({ items: [] });
    if (role === 'screen' || role === 'fixer') { const s = plan.screens.find(x => txt.includes("'" + x.route + "'") || txt.includes('"' + x.route + '"') || txt.includes(x.title)) || plan.screens[0]; return screenCode(s); }
    return JSON.stringify({});
  };
}
const newApp = () => ({ id: 'a1', name: 'تطبيق جديد', desc: 'متجر حلويات صغير مع سلة وطلبات', brief: '', code: '', screens: [], date: new Date().toISOString(), status: 'building', progress: 0, color: 'auto', auth: 'no', kit: null, steps: [], ck: null });

test('cloud rounds: plan pauses for review, then rounds build every screen and stop at the live run', async () => {
  const calls = [];
  let app = newApp();
  // الجولة الأولى: التخطيط والهوية ثم انتظار الموافقة
  let r = await runRound({}, {}, { uid: 'u' }, app, { ask: fakeAsk(calls), maxAsks: 6 });
  if (r.state === 'yield') r = await runRound({}, {}, { uid: 'u' }, JSON.parse(JSON.stringify(r.app)), { ask: fakeAsk(calls), maxAsks: 6 });
  assert.equal(r.state, 'review', JSON.stringify({ s: r.state, e: r.app.error }));
  assert.equal(r.app.ck.plan.screens.length, 3);
  app = JSON.parse(JSON.stringify(r.app)); app.ck.plan.approved = true;
  // جولات بحد طلبين: كل جولة تتحفظ (JSON) وتكمّل من نقطة الحفظ
  const states = [];
  for (let i = 0; i < 20; i++) {
    r = await runRound({}, {}, { uid: 'u' }, app, { ask: fakeAsk(calls), maxAsks: 2 });
    states.push(r.state);
    app = JSON.parse(JSON.stringify(r.app));
    if (r.state !== 'yield') break;
  }
  assert.equal(r.state, 'runtime', states.join(',') + ' ' + (r.app.error || ''));
  assert.ok(states.length > 1, 'needed more than one round');
  for (const s of plan.screens) assert.match(app.ck.screens[s.id] || '', /App\.screen\(/, s.id);
  assert.equal(app.ck.cloudStage, 'runtime');
  assert.equal(app.status, 'building');
  // ما في شاشة اتكتبت مرتين بسبب الإيقاف
  assert.equal(calls.filter(c => c === 'screen').length, 3, calls.join(','));
});

test('cloud rounds: a failing AI call marks the build failed with the reason', async () => {
  const app = newApp();
  const r = await runRound({}, {}, { uid: 'u' }, app, { ask: async () => { throw new Error('رصيدك انتهى'); }, maxAsks: 6 });
  assert.equal(r.state, 'failed');
  assert.match(r.app.error, /رصيد|المخطِّط|خطة/);
});
