import test from 'node:test';
import assert from 'node:assert/strict';
import { createPluginManager, validateManifest, satisfies } from '../../www/core/plugins.js';
import { createToolRegistry } from '../../www/core/tools.js';
import { createSkillsManager } from '../../www/core/skills.js';
import { memoryStore } from '../../www/core/memory.js';

const WEATHER = { id: 'weather', name: 'الطقس', version: '1.0.0', engines: { banee: '^1.0.0' },
  permissions: { hosts: ['api.open-meteo.com'], risks: ['read'] },
  provides: { tools: [{ name: 'forecast', risk: 'read', description: 'توقعات', http: { method: 'GET', url: 'https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}' } }],
    skills: [{ skillMd: '---\nname: weather-report\ndescription: تقرير طقس مختصر\n---\nاستخدم plg_weather_forecast' }] } };

test('semver', () => {
  assert.ok(satisfies('1.4.2', '^1.2.0')); assert.ok(!satisfies('2.0.0', '^1.2.0')); assert.ok(satisfies('0.2.5', '^0.2.0')); assert.ok(!satisfies('0.3.0', '^0.2.0'));
  assert.ok(satisfies('1.2.9', '~1.2.0')); assert.ok(!satisfies('1.3.0', '~1.2.0')); assert.ok(satisfies('3.0.0', '>=1.0.0')); assert.ok(satisfies('1.0.0', '*'));
});

test('أمني: رفض الإضافات التي تتجاوز صلاحياتها المعلنة', () => {
  const bad = (patch) => validateManifest({ ...WEATHER, ...patch });
  assert.deepEqual(validateManifest(WEATHER), []);
  assert.ok(bad({ permissions: { hosts: ['api.open-meteo.com'], risks: [] } }).some(e => /غير معلنة/.test(e)));
  assert.ok(bad({ permissions: { hosts: ['evil.com'], risks: ['read'] } }).some(e => /غير معلن في permissions.hosts/.test(e)));
  assert.ok(bad({ permissions: { hosts: ['192.168.1.1', 'localhost'], risks: ['read'] } }).length >= 2);
  assert.ok(bad({ provides: { tools: [{ name: 'x', risk: 'read', http: { method: 'POST', url: 'https://api.open-meteo.com/a' } }] } }).some(e => /لا يكون read/.test(e)));
  assert.ok(bad({ provides: { tools: [{ name: 'x', risk: 'read', http: { url: 'http://api.open-meteo.com/a' } }] } }).length);
  assert.ok(bad({ provides: { tools: [{ name: 'x', risk: 'read', http: { url: 'https://{host}/a' } }] } }).length);
  assert.ok(bad({ version: 'v1' }).length && bad({ id: 'Bad ID' }).length);
});

test('تثبيت بموافقة، أداة HTTP تعمل وتُرمّز المدخلات، ومهارة مضمّنة، وإلغاء نظيف', async () => {
  const calls = [], store = memoryStore(), registry = createToolRegistry(), skills = createSkillsManager({ store });
  const fetch = async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, text: async () => '{"temp":31}' }; };
  const pm = createPluginManager({ store, registry, skills, fetch });
  const rev = await pm.inspect(WEATHER);
  assert.equal(rev.ok, true); assert.deepEqual(rev.review.hosts, ['api.open-meteo.com']); assert.equal(rev.digest.length, 64);
  await assert.rejects(pm.install(WEATHER), /موافقة/);
  await pm.install(WEATHER, { approved: true });
  assert.ok(registry.has('plg_weather_forecast')); assert.equal(skills.list()[0].name, 'weather-report');
  const r = await registry.run('plg_weather_forecast', { lat: '15.5&x=1', lon: '32.5' });
  assert.equal(r.result, '{"temp":31}');
  assert.equal(calls[0].url, 'https://api.open-meteo.com/v1/forecast?latitude=15.5%26x%3D1&longitude=32.5'); assert.equal(calls[0].init.redirect, 'error');
  await pm.uninstall('weather');
  assert.equal(registry.has('plg_weather_forecast'), false); assert.equal(skills.list().length, 0); assert.equal(pm.list().length, 0);
});

test('الاعتماديات والإصدارات والبصمة', async () => {
  const store = memoryStore(), pm = createPluginManager({ store, registry: createToolRegistry(), appVersion: '1.0.0' });
  const child = { id: 'weather-pro', name: 'برو', version: '1.0.0', requires: { weather: '^1.0.0' }, permissions: {} };
  assert.match((await pm.inspect(child)).errors.join(), /اعتماديات ناقصة: weather@\^1.0.0/);
  await pm.install(WEATHER, { approved: true }); await pm.install(child, { approved: true });
  await assert.rejects(pm.uninstall('weather'), /تعتمد عليها: weather-pro/);
  await assert.rejects(pm.install({ ...WEATHER, version: '0.9.0' }, { approved: true }), /أقدم/);
  assert.equal((await pm.install({ ...WEATHER, version: '1.1.0' }, { approved: true })).upgradedFrom, '1.0.0');
  assert.match((await pm.inspect(WEATHER, { digest: 'deadbeef' })).errors.join(), /البصمة لا تطابق/);
  assert.match((await pm.inspect({ ...WEATHER, engines: { banee: '^2.0.0' } })).errors.join(), /تحتاج إصدار بانِي/);
});

test('المفتاح السري يُرسل في الرأس المعلن ولا يظهر في القائمة', async () => {
  const store = memoryStore(), registry = createToolRegistry(); let hdr;
  const p = { id: 'crm', name: 'CRM', version: '1.0.0', permissions: { hosts: ['api.crm.example.com'], risks: ['external'] }, provides: { tools: [{ name: 'add_lead', risk: 'external', http: { method: 'POST', url: 'https://api.crm.example.com/leads', auth: { header: 'Authorization', prefix: 'Bearer' } }, input: { type: 'object', properties: { name: { type: 'string' } } } }] } };
  const pm = createPluginManager({ store, registry, fetch: async (u, i) => { hdr = i.headers; return { ok: true, status: 201, text: async () => i.body }; } });
  await pm.install(p, { approved: true, secret: 'tok_123' });
  assert.equal(registry.get('plg_crm_add_lead').risk, 'external');
  assert.equal((await registry.run('plg_crm_add_lead', { name: 'علي' })).result, '{"name":"علي"}');
  assert.equal(hdr.Authorization, 'Bearer tok_123'); assert.doesNotMatch(JSON.stringify(pm.list()), /tok_123/);
});

test('كتالوج الإضافات بضغطة: كل إضافة صالحة، قراءة فقط، بمضيفات معلنة، وتُثبَّت بموافقة فقط', async () => {
  const { PLUGIN_CATALOG, catalogManifest } = await import('../../www/core/plugins.js');
  assert.ok(PLUGIN_CATALOG.length >= 6);
  const ids = new Set();
  for (const p of PLUGIN_CATALOG) {
    assert.ok(!ids.has(p.id), 'معرّف مكرر ' + p.id); ids.add(p.id);
    const m = catalogManifest(p.id);
    assert.equal(m.ui, undefined);
    assert.deepEqual(validateManifest(m), [], p.id);
    assert.deepEqual(m.permissions.risks, ['read'], p.id);
    for (const t of m.provides.tools) { assert.equal(t.http.method, 'GET'); assert.equal(t.risk, 'read'); assert.ok(t.description.length > 8); }
    assert.ok(p.ui && p.ui.d && p.ui.c && p.ui.ini, p.id);
  }
  assert.equal(catalogManifest('nope'), null);
  const store = memoryStore(), registry = createToolRegistry(), calls = [];
  const fetch = async (url) => { calls.push(url); return { ok: true, status: 200, text: async () => '{"ok":1}' }; };
  const pm = createPluginManager({ store, registry, fetch });
  await assert.rejects(pm.install(JSON.stringify(catalogManifest('quran'))), /موافقة/);
  await pm.install(JSON.stringify(catalogManifest('quran')), { approved: true, source: { type: 'catalog', id: 'quran' } });
  const r = await registry.run('plg_quran_surah', { number: 36 });
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(calls[0], 'https://api.alquran.cloud/v1/surah/36/quran-uthmani');
  const r2 = await registry.run('plg_quran_search', { word: 'نور/../x' });
  assert.ok(r2.ok); assert.ok(calls[1].startsWith('https://api.alquran.cloud/v1/search/'), calls[1]); assert.ok(!calls[1].includes('/../'));
});
