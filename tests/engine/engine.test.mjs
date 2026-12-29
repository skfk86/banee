// اختبارات وحدات لدوال محرك البناء في www/index.html، بلا متصفح (الخطة الهندسية، المرحلة ١: اختبارات قبل تقسيم الملف)
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadEngine } from './load.mjs';

const E = await loadEngine(['jsonRepair', 'normToolCall', 'vagueMsg', 'computeVerdict', 'checkScreen', 'thinkCfg']);

test('jsonRepair: strips Markdown fences and text around the JSON', () => {
  assert.deepEqual(JSON.parse(E.jsonRepair('هذه الخطة:\n```json\n{"a":1,"b":[1,2]}\n```\nانتهى')), { a: 1, b: [1, 2] });
  assert.deepEqual(JSON.parse(E.jsonRepair('سأقوم بذلك {"tool":"read","screen":"home"}')), { tool: 'read', screen: 'home' });
});
test('jsonRepair: smart quotes and a cut-off object become valid JSON', () => {
  assert.deepEqual(JSON.parse(E.jsonRepair('{\u201Ctool\u201D: \u201Cdone\u201D}')), { tool: 'done' });
  const cut = JSON.parse(E.jsonRepair('{"screens":[{"id":"a","title":"أ"},{"id":"b"'));
  assert.equal(cut.screens[0].id, 'a');
});
test('normToolCall: aliases and common parameter names', () => {
  const a = E.normToolCall({ tool: 'edit_file', path: 'screens/home.js', old_text: 'x', new_text: 'y' });
  assert.equal(a.tool, 'edit'); assert.equal(a.screen, 'home'); assert.equal(a.find, 'x'); assert.equal(a.replace, 'y');
  assert.equal(E.normToolCall({ action: 'grep', pattern: 'زر' }).text, 'زر');
  assert.equal(E.normToolCall({ reply: 'تم' }).tool, 'done');
});
test('normToolCall: arrays and OpenAI tool-call shapes are not lost', () => {
  assert.equal(E.normToolCall([{ tool: 'run' }, { tool: 'done' }]).tool, 'run');
  const o = E.normToolCall({ tool_calls: [{ function: { name: 'read', arguments: '{"screen":"cart"}' } }] });
  assert.equal(o.tool, 'read'); assert.equal(o.screen, 'cart');
  assert.equal(E.normToolCall({ name: 'write_file', arguments: '{bad json' }).tool, 'write');
  assert.deepEqual(E.normToolCall(null), {});
});
test('vagueMsg: complaints are vague, clear feature requests are not', () => {
  for (const m of ['الزر ما شغال', 'الشاشة فيها مشكلة', 'حسّنه', 'التصميم مزدحم']) assert.equal(!!E.vagueMsg(m), true, m);
  for (const m of ['أضف شاشة لتسجيل الأخطاء', 'اعرض معدل الأمطار', 'غيّر لون الزر للأحمر']) assert.equal(!!E.vagueMsg(m), false, m);
  assert.equal(!!E.vagueMsg('الزر ما شغال', [{ screen: 'home' }]), false, 'a picked element makes it specific');
});
test('computeVerdict: only a run on the edited code counts as verified', () => {
  assert.equal(E.computeVerdict({ edited: false }).code, 'none');
  assert.equal(E.computeVerdict({ edited: true, testedAfterEdit: true, issues: 0 }).code, 'verified');
  assert.equal(E.computeVerdict({ edited: true, testedAfterEdit: true, issues: 2 }).code, 'partly');
  assert.equal(E.computeVerdict({ edited: true, staticOk: true }).code, 'partly');
  assert.equal(E.computeVerdict({ edited: true }).code, 'unverified');
});
test('checkScreen: catches syntax errors, wrong route, forbidden patterns', () => {
  const plan = { screens: [{ id: 'home', route: '/' }, { id: 'cart', route: '/cart' }] }, s = plan.screens[0];
  const good = "App.screen({ id: 'home', route: '/', render() { return '<div></div>'; } });";
  assert.deepEqual(E.checkScreen(good, s, plan), []);
  assert.match(E.checkScreen("App.screen({ id: 'home', route: '/', render() { return '<div>' } ", s, plan).join(), /صياغة/);
  assert.match(E.checkScreen(good.replace("route: '/'", "route: '/x'"), s, plan).join(), /المسار/);
  assert.match(E.checkScreen(good.replace('<div></div>', '<div onclick=\\"x()\\"></div>'), s, plan).join(), /onclick/);
  assert.match(E.checkScreen(good + "\nwindow.foo = 1;", s, plan).join(), /window/);
});
test('thinkCfg: per-role thinking only for Gemini 3 models', () => {
  assert.equal(E.thinkCfg('agent', 'gemini-3-flash', {}).thinkingConfig.thinkingLevel, 'medium');
  assert.equal(E.thinkCfg('tester', 'gemini-3-flash', {}).thinkingConfig.thinkingLevel, 'low');
  assert.equal(E.thinkCfg('agent', 'gemini-2.5-flash', {}).thinkingConfig, undefined);
  assert.equal(E.thinkCfg('agent', 'gemini-3-flash', {}, 'high').thinkingConfig.thinkingLevel, 'high');
});
