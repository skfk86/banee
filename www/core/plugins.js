// نظام الإضافات: ملف تعريف (banee-plugin.json) بإصدار واعتماديات وصلاحيات معلنة، وتحقق من المصدر بالبصمة.
// الإضافة تصريحية فقط: أدوات HTTP إلى مضيفات معلنة، ومهارات، وموصلات MCP — لا كود يُنفَّذ داخل التطبيق.
import { isSafeUrl } from './research.js';
import { RISKS } from './tools.js';

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-[\w.]+)?$/;
export function semverCmp(a, b) { const x = SEMVER.exec(a), y = SEMVER.exec(b); if (!x || !y) return NaN; for (let i = 1; i <= 3; i++) { const d = +x[i] - +y[i]; if (d) return Math.sign(d); } return 0; }
// يدعم: 1.2.3، ^1.2.0، ~1.2.0، >=1.0.0، *
export function satisfies(v, range) {
  range = String(range || '*').trim(); if (range === '*') return SEMVER.test(v);
  const m = /^(\^|~|>=)?(\d+\.\d+\.\d+)$/.exec(range); if (!m || !SEMVER.test(v)) return false;
  const [op, base] = [m[1] || '', m[2]], c = semverCmp(v, base), [M, mi] = base.split('.').map(Number), [vM, vmi] = v.split('.').map(Number);
  if (op === '') return c === 0; if (op === '>=') return c >= 0;
  if (op === '~') return c >= 0 && vM === M && vmi === mi;
  return c >= 0 && (M > 0 ? vM === M : vmi === mi);   // ^
}

export function validateManifest(p) {
  const e = [];
  if (!p || typeof p !== 'object') return ['الملف ليس كائناً'];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.id || '') || p.id.length > 48) e.push('id: حروف إنجليزية صغيرة وأرقام وشرطات');
  if (!SEMVER.test(p.version || '')) e.push('version: صيغة semver مثل 1.0.0');
  if (!p.name || String(p.name).length > 60) e.push('name مطلوب (حتى ٦٠)');
  const perms = p.permissions || {};
  for (const r of perms.risks || []) if (!RISKS.includes(r)) e.push('permissions.risks: مستوى غير معروف ' + r);
  for (const h of perms.hosts || []) if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(h) || !isSafeUrl('https://' + h + '/').ok) e.push('permissions.hosts: مضيف غير صالح ' + h);
  for (const [dep, range] of Object.entries(p.requires || {})) if (!/^[a-z0-9-]+$/.test(dep) || !/^(\*|(\^|~|>=)?\d+\.\d+\.\d+)$/.test(range)) e.push('requires: اعتمادية غير صالحة ' + dep);
  for (const t of (p.provides && p.provides.tools) || []) {
    if (!/^[a-z][a-z0-9_]{1,40}$/.test(t.name || '')) e.push('أداة باسم غير صالح: ' + t.name);
    const risk = t.risk || 'external';
    if (!(perms.risks || []).includes(risk)) e.push('الأداة ' + t.name + ' بخطورة ' + risk + ' غير معلنة في permissions.risks');
    if (!t.http || !/^(GET|POST|PUT|PATCH|DELETE)$/.test(t.http.method || 'GET')) e.push('الأداة ' + t.name + ': http.method غير صالح');
    else { let u; try { u = new URL(String(t.http.url).replace(/\{[\w]+\}/g, 'x')); } catch (x) { e.push('الأداة ' + t.name + ': رابط غير صالح'); continue; }
      if (u.protocol !== 'https:' || !(perms.hosts || []).includes(u.hostname)) e.push('الأداة ' + t.name + ': المضيف ' + u.hostname + ' غير معلن في permissions.hosts');
      if (/\{[\w]+\}/.test(new URL(t.http.url.replace(/\{[\w]+\}/g, 'x')).hostname) || /^https:\/\/\{/.test(t.http.url)) e.push('الأداة ' + t.name + ': لا يُسمح بمتغير في اسم المضيف'); }
    if ((t.http && t.http.method && t.http.method !== 'GET') && risk === 'read') e.push('الأداة ' + t.name + ': طلب يغيّر بيانات لا يكون read');
  }
  for (const s of (p.provides && p.provides.mcp) || []) { const v = isSafeUrl(s.url); if (!v.ok) e.push('موصل مرفوض: ' + v.reason); else if (!(perms.hosts || []).includes(new URL(s.url).hostname)) e.push('موصل على مضيف غير معلن: ' + new URL(s.url).hostname); }
  return e;
}

async function sha256(t) { const d = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join(''); }

// يبني أداة سجل من تعريف HTTP تصريحي: {placeholders} في الرابط تُملأ بقيم مُرمّزة، والجسم من مدخلات المخطط فقط
function httpTool(plugin, t, fetchFn, secretFor) {
  const vars = [...new Set((t.http.url.match(/\{(\w+)\}/g) || []).map(x => x.slice(1, -1)))];
  return {
    name: ('plg_' + plugin.id.replace(/-/g, '_') + '_' + t.name).slice(0, 64), source: 'plugin:' + plugin.id, risk: t.risk || 'external',
    description: '[' + plugin.name + '] ' + String(t.description || t.name).slice(0, 400), timeoutMs: 20000,
    input: t.input && t.input.type === 'object' ? t.input : { type: 'object', properties: Object.fromEntries(vars.map(v => [v, { type: 'string' }])), required: vars },
    async execute(input) {
      let url = t.http.url;
      for (const v of vars) { if (input[v] == null) throw new Error('مطلوب: ' + v); url = url.split('{' + v + '}').join(encodeURIComponent(String(input[v]))); }
      const u = new URL(url); if (!(plugin.permissions.hosts || []).includes(u.hostname)) throw new Error('مضيف غير معلن');
      const method = t.http.method || 'GET', headers = { Accept: 'application/json', ...(t.http.headers || {}) };
      const sec = secretFor(plugin.id); if (t.http.auth && sec) headers[t.http.auth.header || 'Authorization'] = (t.http.auth.prefix ? t.http.auth.prefix + ' ' : '') + sec;
      let body; if (method !== 'GET') { const b = {}; for (const k of Object.keys(input)) if (!vars.includes(k)) b[k] = input[k]; body = JSON.stringify(b); headers['content-type'] = 'application/json'; }
      const r = await fetchFn(u.href, { method, headers, body, redirect: 'error' });
      const text = (await r.text()).slice(0, 20000);
      if (!r.ok) throw new Error('HTTP ' + r.status + ': ' + text.slice(0, 200));
      return text;
    }
  };
}

export function createPluginManager({ store, userId = 'local', registry, skills, mcp, fetch: f = globalThis.fetch, appVersion = '1.0.0', trusted = [] } = {}) {
  if (!store) throw new Error('store مطلوب');
  const K = 'plugins:' + userId + ':', active = new Map();
  const all = () => store.get(K + 'list') || [];
  const save = (l) => store.set(K + 'list', l);
  const secretFor = (id) => store.get(K + 'secret:' + id) || '';
  // يتحقق قبل التثبيت ويعيد ما يجب أن يوافق عليه المستخدم (المضيفات، مستويات الخطورة، المصدر، البصمة)
  async function inspect(raw, source = { type: 'text' }) {
    const text = typeof raw === 'string' ? raw : JSON.stringify(raw);
    let p; try { p = JSON.parse(text); } catch (e) { throw new Error('ملف الإضافة ليس JSON صالحاً'); }
    const errors = validateManifest(p);
    if (p.engines && p.engines.banee && !satisfies(appVersion, p.engines.banee)) errors.push('تحتاج إصدار بانِي ' + p.engines.banee + ' (الحالي ' + appVersion + ')');
    const installed = Object.fromEntries(all().map(x => [x.id, x.version]));
    const missing = Object.entries(p.requires || {}).filter(([d, r]) => !installed[d] || !satisfies(installed[d], r)).map(([d, r]) => d + '@' + r);
    if (missing.length) errors.push('اعتماديات ناقصة: ' + missing.join('، '));
    const digest = await sha256(text);
    if (source.digest && source.digest !== digest) errors.push('البصمة لا تطابق المصدر: قد يكون الملف معدّلاً');
    return { ok: !errors.length, errors, manifest: p, digest, trusted: trusted.includes(digest) || trusted.includes(p.id), review: { hosts: (p.permissions || {}).hosts || [], risks: (p.permissions || {}).risks || [], tools: ((p.provides || {}).tools || []).map(t => t.name + ' [' + (t.risk || 'external') + ']'), skills: ((p.provides || {}).skills || []).length, mcp: ((p.provides || {}).mcp || []).map(s => s.url) } };
  }
  // التثبيت لا يتم إلا بموافقة صريحة (approved) بعد عرض inspect().review على المستخدم
  async function install(raw, { source = { type: 'text' }, approved = false, secret } = {}) {
    const r = await inspect(raw, source);
    if (!r.ok) throw new Error('إضافة غير صالحة: ' + r.errors.join('؛ '));
    if (!approved) throw new Error('التثبيت يحتاج موافقة المستخدم بعد مراجعة الصلاحيات');
    const p = r.manifest, prev = all().find(x => x.id === p.id);
    if (prev && semverCmp(p.version, prev.version) < 0) throw new Error('الإصدار ' + p.version + ' أقدم من المثبّت ' + prev.version);
    if (prev) await deactivate(p.id);
    save(all().filter(x => x.id !== p.id).concat([{ ...p, digest: r.digest, source, enabled: true, installed: Date.now() }]));
    if (secret) store.set(K + 'secret:' + p.id, secret);
    await activate(p.id);
    return { id: p.id, version: p.version, digest: r.digest, upgradedFrom: prev ? prev.version : null };
  }
  async function activate(id) {
    const p = all().find(x => x.id === id); if (!p || !p.enabled || active.has(id)) return;
    const undo = [];
    if (registry) for (const t of (p.provides && p.provides.tools) || []) undo.push(registry.register(httpTool(p, t, f, secretFor)));
    if (skills) for (const s of (p.provides && p.provides.skills) || []) { const r = await skills.install({ skillMd: s.skillMd, files: s.files || {}, source: { type: 'plugin', plugin: id, version: p.version } }); undo.push(() => skills.remove(r.name)); }
    if (mcp) for (const s of (p.provides && p.provides.mcp) || []) { const sid = mcp.add({ name: p.id + '-' + (s.name || 'mcp'), url: s.url, policy: 'ask' }); undo.push(() => mcp.remove(sid)); }
    active.set(id, undo);
  }
  async function deactivate(id) { for (const u of (active.get(id) || []).reverse()) { try { await u(); } catch (e) {} } active.delete(id); }
  async function uninstall(id) {
    const dependents = all().filter(x => x.id !== id && (x.requires || {})[id]).map(x => x.id);
    if (dependents.length) throw new Error('إضافات تعتمد عليها: ' + dependents.join('، '));
    await deactivate(id); save(all().filter(x => x.id !== id)); store.del(K + 'secret:' + id);
  }
  async function setEnabled(id, on) { const l = all(), p = l.find(x => x.id === id); if (!p) throw new Error('إضافة غير موجودة'); p.enabled = !!on; save(l); if (on) await activate(id); else await deactivate(id); }
  return { inspect, install, uninstall, setEnabled, activateAll: async () => { for (const p of all()) await activate(p.id); }, list: () => all().map(p => ({ id: p.id, name: p.name, version: p.version, enabled: p.enabled, digest: p.digest, source: p.source, active: active.has(p.id), hasSecret: !!secretFor(p.id) })) };
}

// كتالوج إضافات الأدوات بضغطة: مصادر بيانات عامة مجانية بلا مفتاح، كلها قراءة فقط (GET)، يراجع المستخدم مضيفاتها قبل التثبيت.
// تفيد المساعد وهو يبني: يجلب أسماء سور حقيقية، مواقيت صلاة، أسعار صرف، بيانات دول... ويتأكد من شكل الرد قبل أن يكتب Net.get في الشاشة.
const T = (name, description, url, input) => ({ name, risk: 'read', description, http: { method: 'GET', url }, ...(input ? { input } : {}) });
const S = (props, req) => ({ type: 'object', required: req || Object.keys(props), properties: props });
export const PLUGIN_CATALOG = [
  { id: 'weather', name: 'الطقس المباشر', version: '1.1.0', ui: { ini: 'طق', c: '#0EA5E9', kind: 'طقس', d: 'حالة الطقس وتوقعات ٧ أيام لأي مدينة (Open-Meteo)' },
    permissions: { hosts: ['api.open-meteo.com', 'geocoding-api.open-meteo.com'], risks: ['read'] },
    provides: { tools: [
      T('geocode', 'ابحث عن مدينة بالاسم وأرجع إحداثياتها (lat/lon)', 'https://geocoding-api.open-meteo.com/v1/search?name={name}&count=3&language=ar', S({ name: { type: 'string' } })),
      T('forecast', 'الطقس الحالي وتوقعات ٧ أيام لإحداثيات (درجة الحرارة، المطر، الرياح)', 'https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}&current=temperature_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto', S({ lat: { type: 'number' }, lon: { type: 'number' } }))
    ] } },
  { id: 'prayer-times', name: 'مواقيت الصلاة', version: '1.1.0', ui: { ini: 'صل', c: '#0D9488', kind: 'إسلامي', d: 'مواقيت الصلاة اليومية لأي مدينة والتاريخ الهجري (Aladhan)' },
    permissions: { hosts: ['api.aladhan.com'], risks: ['read'] },
    provides: { tools: [
      T('by_city', 'مواقيت صلاة اليوم لمدينة ودولة (بالإنجليزية مثل Khartoum, Sudan) مع التاريخ الهجري', 'https://api.aladhan.com/v1/timingsByCity?city={city}&country={country}&method=5', S({ city: { type: 'string' }, country: { type: 'string' } }))
    ] } },
  { id: 'quran', name: 'القرآن الكريم', version: '1.1.0', ui: { ini: 'قر', c: '#15803D', kind: 'إسلامي', d: 'نص السور بالرسم العثماني، وقائمة السور، والبحث في الآيات (AlQuran Cloud)' },
    permissions: { hosts: ['api.alquran.cloud'], risks: ['read'] },
    provides: { tools: [
      T('surah_list', 'قائمة السور ١١٤ بأسمائها وعدد آياتها ومكان نزولها', 'https://api.alquran.cloud/v1/surah', S({}, [])),
      T('surah', 'نص سورة كاملة برقمها (١ إلى ١١٤) بالرسم العثماني', 'https://api.alquran.cloud/v1/surah/{number}/quran-uthmani', S({ number: { type: 'number' } })),
      T('search', 'ابحث عن كلمة في آيات القرآن', 'https://api.alquran.cloud/v1/search/{word}/all/ar', S({ word: { type: 'string' } }))
    ] } },
  { id: 'wikipedia', name: 'ويكيبيديا', version: '1.1.0', ui: { ini: 'W', c: '#475569', kind: 'معرفة', d: 'ملخص موثوق لأي موضوع بالعربي، وبحث في المقالات' },
    permissions: { hosts: ['ar.wikipedia.org'], risks: ['read'] },
    provides: { tools: [
      T('summary', 'ملخص مقالة ويكيبيديا العربية بعنوانها', 'https://ar.wikipedia.org/api/rest_v1/page/summary/{title}', S({ title: { type: 'string' } })),
      T('search', 'ابحث عن عناوين مقالات ويكيبيديا العربية', 'https://ar.wikipedia.org/w/api.php?action=opensearch&search={q}&limit=6&format=json', S({ q: { type: 'string' } }))
    ] } },
  { id: 'currency', name: 'أسعار الصرف', version: '1.1.0', ui: { ini: '$', c: '#CA8A04', fg: '#2A1D00', kind: 'مال', d: 'أسعار صرف العملات الرسمية اليومية مقابل أي عملة' },
    permissions: { hosts: ['open.er-api.com'], risks: ['read'] },
    provides: { tools: [
      T('latest', 'أسعار الصرف الرسمية اليوم مقابل عملة أساس (USD أو SDG أو SAR...)', 'https://open.er-api.com/v6/latest/{base}', S({ base: { type: 'string' } }))
    ] } },
  { id: 'countries', name: 'الدول والعملات', version: '1.1.0', ui: { ini: 'دو', c: '#7C3AED', kind: 'معرفة', d: 'عاصمة كل دولة وعملتها ولغاتها وسكانها وعلمها' },
    permissions: { hosts: ['restcountries.com'], risks: ['read'] },
    provides: { tools: [
      T('by_name', 'بيانات دولة بالاسم الإنجليزي (العاصمة، العملة، اللغات، السكان، العلم، الاسم العربي)', 'https://restcountries.com/v3.1/name/{name}?fields=name,capital,currencies,languages,population,flags,translations,region', S({ name: { type: 'string' } }))
    ] } },
  { id: 'holidays', name: 'العطلات الرسمية', version: '1.1.0', ui: { ini: 'عط', c: '#E11D48', kind: 'تقويم', d: 'العطلات الرسمية لأي دولة وسنة (Nager.Date)' },
    permissions: { hosts: ['date.nager.at'], risks: ['read'] },
    provides: { tools: [
      T('public', 'العطلات الرسمية لسنة ودولة برمزها من حرفين (مثل EG أو SA)', 'https://date.nager.at/api/v3/PublicHolidays/{year}/{country}', S({ year: { type: 'number' }, country: { type: 'string' } }))
    ] } },
  { id: 'dictionary', name: 'القاموس الإنجليزي', version: '1.1.0', ui: { ini: 'Aa', c: '#2563EB', kind: 'تعليم', d: 'معنى الكلمة الإنجليزية ونطقها وأمثلة، لتطبيقات تعليم اللغة' },
    permissions: { hosts: ['api.dictionaryapi.dev'], risks: ['read'] },
    provides: { tools: [
      T('define', 'معاني كلمة إنجليزية ونطقها الصوتي وأمثلة استخدامها', 'https://api.dictionaryapi.dev/api/v2/entries/en/{word}', S({ word: { type: 'string' } }))
    ] } }
];
// الملف الذي يُثبَّت فعلاً (بلا حقل ui الخاص بالعرض)
export function catalogManifest(id) { const p = PLUGIN_CATALOG.find(x => x.id === id); if (!p) return null; const { ui, ...m } = p; return { ...m, engines: { banee: '>=1.0.0' } }; }
