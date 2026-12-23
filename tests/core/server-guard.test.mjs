import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// يستخرج safeNetUrl من server/Code.gs ويختبرها بنفس حالات حماية النواة
const src = fs.readFileSync(new URL('../../server/Code.gs', import.meta.url), 'utf8');
const body = src.slice(src.indexOf('function safeNetUrl'), src.indexOf('function netFetch'));
const safeNetUrl = new Function(body + '; return safeNetUrl;')();

test('خادم بانِي: وسيط الجلب يرفض العناوين الداخلية', () => {
  const bad = ['http://example.com', 'https://localhost/x', 'https://127.0.0.1', 'https://10.1.2.3/', 'https://192.168.1.1', 'https://172.20.0.1', 'https://169.254.169.254/latest', 'https://metadata.google.internal/', 'https://[::1]/', 'https://2130706433/', 'https://0x7f000001/', 'https://user:pass@example.com', 'https://printer.local', 'https://example.com:22/', 'file:///etc/passwd', 'https://100.64.0.1', 'https://0.0.0.0', 'https://017700000001/', 'https://intranet'];
  for (const u of bad) assert.equal(safeNetUrl(u), null, u);
  for (const u of ['https://example.com/a?b=1', 'https://ar.wikipedia.org/wiki/x', 'https://html.duckduckgo.com/html/?q=a', 'https://8.8.8.8/', 'https://api.x.com:443/v1']) assert.equal(safeNetUrl(u), u, u);
});
