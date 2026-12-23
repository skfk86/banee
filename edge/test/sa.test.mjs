// مع حساب الخدمة: رصيد المستخدم القديم ما زال يُنقل من Apps Script أول مرة، والخطة من Google Play مباشرة
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, openSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPairSync } from 'node:crypto';
import { startMock } from './mock-google.mjs';

const MOCK = 18811, PORT = 18812, BASE = 'http://127.0.0.1:' + PORT;
const persist = mkdtempSync(join(tmpdir(), 'banee-edge-sa-'));
const tok = uid => 'tok-' + uid + '-' + 'x'.repeat(120);
let mock, wr;
const ENV = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' };
const post = async body => (await fetch(BASE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();

before(async () => {
  try { await fetch(BASE + '/health'); throw new Error('port ' + PORT + ' already in use'); } catch (e) { if (/already in use/.test(e.message)) throw e; }
  mock = await startMock(MOCK);
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const sa = JSON.stringify({ client_email: 'test@sa.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
  writeFileSync('.dev.vars', "GEMINI_KEY=test-key\nGOOGLE_SA_JSON='" + sa + "'\n");
  execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'banee-edge', '--local', '--persist-to', persist], { stdio: 'ignore', env: ENV });
  const m = 'http://127.0.0.1:' + MOCK;
  wr = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', persist,
    '--var', 'IDT_BASE:' + m, '--var', 'GEMINI_BASE:' + m, '--var', 'PLAY_BASE:' + m, '--var', 'LEGACY_URL:' + m + '/legacy', '--var', 'FS_BASE:' + m,
    '--var', 'OAUTH_TOKEN_URL:' + m + '/token', '--var', 'GH_API:' + m, '--var', 'GH_TOKEN:test-gh'],
    { stdio: ['ignore', openSync(join(persist, 'wrangler.log'), 'w'), openSync(join(persist, 'wrangler.log'), 'a')], env: ENV, detached: true });
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(BASE + '/health')).ok) return; } catch (e) {}
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('wrangler dev did not start, log: ' + join(persist, 'wrangler.log'));
});
after(() => { try { process.kill(-wr.pid, 'SIGTERM'); } catch (e) {} mock && mock.close(); });

test('sa: health shows the service account is set', async () => {
  const r = await (await fetch(BASE + '/health')).json();
  assert.equal(r.sa, 'set'); assert.equal(r.gh, 'set');
});

test('sa: existing user still keeps used, bonus and number from Apps Script on first visit', async () => {
  const r = await post({ op: 'balance', idToken: tok('oldfree') });
  assert.equal(r.ok, true);
  assert.equal(r.credits.no, 7); assert.equal(r.credits.used, 100); assert.equal(r.credits.bonus, 50);
  const n = mock.state.legacy.length;
  const again = await post({ op: 'balance', idToken: tok('oldfree') });
  assert.equal(again.credits.used, 100, 'not seeded twice');
  assert.equal(mock.state.legacy.length, n, 'no Apps Script call after the first visit');
});

test('sa: plan is not taken from Apps Script', async () => {
  const r = await post({ op: 'balance', idToken: tok('oldpro') });
  assert.equal(r.credits.plan, 'free', 'without a Play purchase token the plan is free, not the Apps Script answer');
});
