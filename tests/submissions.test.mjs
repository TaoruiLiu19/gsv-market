import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../worker/submissions.mjs';
import { encodeWav, sha256Hex } from '../assets/pack.mjs';
import { readZip } from '../scripts/zip.mjs';
import { memoryBucket } from './memory-bucket.mjs';

const origin = 'http://127.0.0.1:8787';
const token = 'local-test-token-only-12345678901';
const audio = encodeWav(Float32Array.from({ length: 24000 }, (_, i) => Math.sin(i / 12) * 0.1), 24000);
const auth = { Authorization: 'Bearer ' + token };

function fixture(overrides = {}) {
  const bucket = memoryBucket();
  const env = { SUBMISSIONS: bucket, REVIEW_TOKEN: token, LOCAL_TEST: '1', SITE_ORIGIN: origin, ...overrides };
  const request = (path = '', options = {}) => worker.fetch(new Request(origin + '/api/submissions' + path,
    { ...options, headers: { Origin: env.SITE_ORIGIN, ...options.headers } }), env);
  const review = (id, action, voiceId, reason) => request('/' + id + '/status', {
    method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ action, voiceId, reason }),
  });
  return { request, review, data: bucket.data };
}

function form(id = crypto.randomUUID(), overrides = {}) {
  const fields = new FormData();
  fields.set('id', id);
  fields.set('audio', new File([audio], 'sample.wav', { type: 'audio/wav' }));
  fields.set('promptText', '第一句。\n第二句。');
  fields.set('consent', 'yes');
  for (const [key, value] of Object.entries(overrides)) fields.set(key, value);
  return fields;
}

test('one multipart upload persists a private ZIP and exposes a status-only receipt', async () => {
  const { request, data } = fixture();
  const id = crypto.randomUUID();
  const response = await request('', { method: 'POST', body: form(id) });
  assert.equal(response.status, 201);
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  assert.deepEqual(await response.json(), { id, state: 'pending' });
  assert.deepEqual(await (await request('/' + id)).json(), { id, state: 'pending' });
  assert.equal((await request()).status, 401);
  assert.equal((await request('/' + id + '/audio')).status, 401);
  assert.equal((await request('/' + id + '/pack')).status, 401);
  assert.equal((await request('/' + id + '/details')).status, 401);
  const preview = await request('/' + id + '/audio', { headers: auth });
  assert.equal(preview.headers.get('content-type'), 'audio/wav');
  assert.deepEqual(new Uint8Array(await preview.arrayBuffer()), audio);
  const zip = readZip(await (await request('/' + id + '/pack', { headers: auth })).arrayBuffer());
  const metadata = JSON.parse(zip.get('voice.json'));
  assert.equal(metadata.promptText, '第一句。\n第二句。');
  assert.equal(metadata.author, '社区投稿');
  assert.equal(metadata.source.sha256, await sha256Hex(audio));
  assert.deepEqual(Buffer.from(audio), zip.get('speaker.wav'));
  assert.equal((await (await request('', { headers: auth })).json()).items[0].id, id);
  const retry = await request('', { method: 'POST', body: form(id) });
  assert.equal(retry.status, 200);
  assert.equal(data.size, 1);
});

test('incomplete or malformed submissions produce specific errors without storing files', async () => {
  const { request, data } = fixture();
  for (const input of [
    form(undefined, { promptText: '   ' }),
    form(undefined, { consent: 'no' }),
    form(undefined, { audio: new File([new Uint8Array(48044)], 'fake.wav') }),
  ]) {
    assert.equal((await request('', { method: 'POST', body: input })).status, 400);
  }
  const big = form(undefined, { audio: new File([new Uint8Array(1500000)], 'big.wav') });
  assert.equal((await request('', { method: 'POST', body: big })).status, 413);
  assert.equal(data.size, 0);
});

test('reject and publish use authorized transitions, and publishing can safely be retried', async () => {
  const { request, review } = fixture();
  const pendingId = crypto.randomUUID();
  await request('', { method: 'POST', body: form(pendingId) });
  assert.equal((await review(pendingId, 'complete', 'voice-ready')).status, 409);
  assert.equal((await request('/' + pendingId + '/status', { method: 'POST' })).status, 401);
  assert.equal((await review(pendingId, 'claim')).status, 200);
  assert.equal((await review(pendingId, 'claim')).status, 200);
  assert.equal((await review(pendingId, 'reject')).status, 409);
  assert.equal((await review(pendingId, 'complete', 'voice-ready')).status, 200);
  assert.equal((await review(pendingId, 'complete', 'voice-ready')).status, 200);
  assert.deepEqual(await (await request('/' + pendingId)).json(), {
    id: pendingId, state: 'published', voiceId: 'voice-ready',
  });

  const other = crypto.randomUUID();
  await request('', { method: 'POST', body: form(other) });
  assert.equal((await review(other, 'reject')).status, 200);
  assert.equal((await review(other, 'claim')).status, 409);
  assert.deepEqual(await (await request('/' + other)).json(), { id: other, state: 'rejected' });

  const duplicate = crypto.randomUUID();
  await request('', { method: 'POST', body: form(duplicate) });
  assert.equal((await review(duplicate, 'claim')).status, 200);
  assert.equal((await review(duplicate, 'invalid', null, 'duplicate')).status, 200);
  assert.deepEqual(await (await request('/' + duplicate)).json(), {
    id: duplicate, state: 'rejected', reason: 'duplicate',
  });
});

test('production requires the site origin and a configured verification secret', async () => {
  const site = 'https://taoruiliu19.github.io';
  const { request, data } = fixture({ SITE_ORIGIN: site });
  const bad = await request('', { method: 'POST', body: form(), headers: { Origin: 'https://invalid.example' } });
  assert.equal(bad.status, 403);
  assert.equal(bad.headers.get('access-control-allow-origin'), null);
  const goodOrigin = await request('', { method: 'OPTIONS' });
  assert.equal(goodOrigin.status, 204);
  assert.equal(goodOrigin.headers.get('access-control-allow-origin'), site);
  assert.equal((await request('', { method: 'POST', body: form() })).status, 503);
  assert.equal(data.size, 0);
});
