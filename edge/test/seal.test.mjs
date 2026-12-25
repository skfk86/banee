// تشفير مفاتيح Play المحفوظة في D1
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sealSecret, openSecret, isSealed } from '../src/util.js';

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i * 7 + 1)));
const sa = JSON.stringify({ client_email: 'p@x.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n' });

test('with PLAY_ENC_KEY the key is stored encrypted and reads back the same', async () => {
  const env = { PLAY_ENC_KEY: KEY };
  const s = await sealSecret(env, sa);
  assert.ok(isSealed(s)); assert.ok(!s.includes('PRIVATE KEY'));
  assert.notEqual(await sealSecret(env, sa), s, 'new random IV each time');
  assert.equal(await openSecret(env, s), sa);
});
test('old plaintext rows still read, and without the secret nothing breaks', async () => {
  assert.equal(await openSecret({ PLAY_ENC_KEY: KEY }, sa), sa);
  assert.equal(await sealSecret({}, sa), sa);
  await assert.rejects(openSecret({}, await sealSecret({ PLAY_ENC_KEY: KEY }, sa)));
});
test('a wrong key cannot open it', async () => {
  const s = await sealSecret({ PLAY_ENC_KEY: KEY }, sa);
  const other = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)));
  await assert.rejects(openSecret({ PLAY_ENC_KEY: other }, s));
});
