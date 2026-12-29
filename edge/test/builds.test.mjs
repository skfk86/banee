// ملفات البناء في R2 الخاص بروابط موقّعة
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { r2On, r2Files, r2Bytes, serveDownload, signedUrl, r2Status } from '../src/builds.js';

const ID = 'aaaaaaaaaaaaaaaaaaaa';
function bucket(files) {
  return {
    head: async k => (files[k] ? { size: files[k].length } : null),
    get: async k => (files[k] ? { body: files[k], arrayBuffer: async () => new TextEncoder().encode(files[k]).buffer } : null)
  };
}
const env = { BUILDS: bucket({ ['apk-' + ID + '/app.apk']: 'APK', ['apk-' + ID + '/keybox.enc']: 'KB' }), DL_SIGN_KEY: 'k1', SELF_URL: 'https://e.dev/' };

test('off without the bucket or the signing secret (falls back to GitHub releases)', async () => {
  assert.equal(r2On({}), false); assert.equal(r2On({ BUILDS: env.BUILDS }), false);
  assert.equal(await r2Files({}, ID), null);
});
test('lists only files that exist, with signed links', async () => {
  const f = await r2Files(env, ID);
  assert.deepEqual(Object.keys(f).sort(), ['app.apk', 'keybox.enc']);
  assert.match(f['app.apk'], /^https:\/\/e\.dev\/dl\/apk-a{20}\/app\.apk\?e=\d+&s=[\w-]+$/);
  assert.equal(new TextDecoder().decode(await r2Bytes(env, ID, 'keybox.enc')), 'KB');
  assert.equal(await r2Files(env, 'bbbbbbbbbbbbbbbbbbbb'), null);
});
test('download: valid link works, tampered or expired link is refused', async () => {
  const u = new URL(await signedUrl(env, ID, 'app.apk'));
  const ok = await serveDownload(env, u);
  assert.equal(ok.status, 200); assert.match(ok.headers.get('content-disposition'), /app\.apk/);
  const bad = new URL(u); bad.searchParams.set('s', 'x' + u.searchParams.get('s').slice(1));
  assert.equal((await serveDownload(env, bad)).status, 403);
  const other = new URL(u.href.replace('/app.apk', '/keybox.enc'));
  assert.equal((await serveDownload(env, other)).status, 403, 'a link for one file does not open another');
  const old = new URL(await signedUrl(env, ID, 'app.apk', -10));
  assert.equal((await serveDownload(env, old)).status, 410);
  assert.equal((await serveDownload(env, new URL('https://e.dev/dl/../secret'))).status, 404);
});

test('the build status file tells failed builds apart from ones still running', async () => {
  const b = { head: async () => null, get: async k => (k === 'apk-' + ID + '/status.json' ? { text: async () => '{"state":"failed","why":"build","warn":[]}' } : k === 'apk-bbbbbbbbbbbbbbbbbbbb/status.json' ? { text: async () => 'not json' } : null) };
  const e = { BUILDS: b, DL_SIGN_KEY: 'k1' };
  assert.deepEqual(await r2Status(e, ID), { state: 'failed', why: 'build', warn: [] });
  assert.equal(await r2Status(e, 'bbbbbbbbbbbbbbbbbbbb'), null, 'a broken file is ignored');
  assert.equal(await r2Status(e, 'cccccccccccccccccccc'), null, 'no file yet: still running');
  assert.equal(await r2Status({}, ID), null);
});
