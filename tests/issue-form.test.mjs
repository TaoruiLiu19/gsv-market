import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { encodeWav, makeZip } from '../assets/pack.mjs';
import { parseVoiceIssue } from '../scripts/issue-form.mjs';
import { validate } from '../scripts/submission.mjs';

const url = 'https://github.com/user-attachments/files/123/example.wav';
const authorized = '- [x] 我确认拥有此声音的公开分发授权，同意审核通过后在音色市场公开展示与分发。';
const form = ({
  audio = '[example.wav](' + url + ')', text = '这是音频的原文。\n\n下一段。',
  name = '_No response_', author = '_No response_', consent = authorized,
} = {}) => [
  '### 参考音频', audio, '### 音频原文', text, '### 音色名称（选填）', name,
  '### 公开署名（选填）', author, '### 授权确认', consent,
].join('\n\n');

test('form extracts the audio and original words without requiring a ZIP or an optional title', () => {
  const result = parseVoiceIssue(form().replace(/\n/g, '\r\n'));
  assert.deepEqual(result, {
    url, name: '', author: '', promptText: '这是音频的原文。\n\n下一段。',
    license: '作者明确授权分发', consent: true,
  });
  assert.equal(parseVoiceIssue(form({ audio: 'https://github.com/user-attachments/assets/6553cae2-5fe9-4393-84a6-44bf7fb8fd1d' })).name, '');
  assert.equal(parseVoiceIssue('### 音色包\n[legacy.zip](https://github.com/user-attachments/files/333/legacy.zip)'), null);
});

test('form requires one GitHub upload, original words and checked authorization', () => {
  assert.throws(() => parseVoiceIssue(form({ audio: 'example.wav' })), { cause: 'missing-attachment' });
  assert.throws(() => parseVoiceIssue(form({ audio: '[test](https://example.com/example.wav)' })), { cause: 'missing-attachment' });
  assert.throws(() => parseVoiceIssue(form({ audio: url + '\nhttps://github.com/user-attachments/files/123/other.mp3' })), /一个参考音频/);
  assert.throws(() => parseVoiceIssue(form({ text: '_No response_' })), /实际说的话/);
  assert.throws(() => parseVoiceIssue(form({ consent: authorized.replace('[x]', '[ ]') })), /授权/);
});

test('accepts the uppercase X that GitHub writes for checked boxes', () => {
  const result = parseVoiceIssue(form({ consent: authorized.replace('[x]', '[X]') }));
  assert.equal(result.consent, true);
  assert.equal(result.url, url);
});

test('direct and legacy samples reach the same manifest writer, with format and size checks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gsv-form-test-'));
  const originalProbe = process.env.GSV_FAKE_PROBE;
  const originalTranscode = process.env.GSV_FAKE_TRANSCODE;
  const probe = (format) => JSON.stringify({
    streams: [{ codec_type: 'audio', channels: 1, sample_rate: 24000 }],
    format: { duration: '1.2', format_name: format },
  });
  process.env.GSV_FAKE_PROBE = probe('wav');
  process.env.GSV_FAKE_TRANSCODE = '1';
  try {
    const bytes = encodeWav(Float32Array.from({ length: 28800 }, (_, i) => Math.sin(i / 15) * 0.1), 24000);
    const manifest = join(root, 'voices.json');
    const body = join(root, 'body.md');
    const out = join(root, 'result');
    await writeFile(manifest, JSON.stringify({ version: '1.0.5', voices: [] }));
    await writeFile(body, form());
    const fetcher = async (location) => {
      assert.equal(location, url);
      return new Response(bytes);
    };

    await validate(body, out, root, null, { author: 'gh-user', fetcher });
    const entry = JSON.parse(await readFile(join(out, 'entry.json'), 'utf8'));
    assert.match(entry.id, /^voice-[0-9a-f]+$/);
    assert.match(entry.name, /^社区音色 /);
    assert.equal(entry.author, 'gh-user');
    assert.equal(entry.promptText, '这是音频的原文。\n\n下一段。');
    assert.deepEqual(entry.sha256.speaker, entry.sha256.prompt);
    await validate(body, out, root, null, { fetcher });
    const anonymous = JSON.parse(await readFile(join(out, 'entry.json'), 'utf8'));
    assert.equal(anonymous.author, '匿名');
    process.env.GSV_FAKE_PROBE = probe('ogg');
    await assert.rejects(validate(body, out, root, null, { author: 'gh-user', fetcher }), /须为 WAV 或 MP3/);
    await assert.rejects(validate(body, out, root, null, {
      author: 'gh-user', fetcher: async () => new Response(new Uint8Array(15 * 1024 * 1024 + 1)),
    }), /15MB/);
    process.env.GSV_FAKE_PROBE = probe('wav');

    const zip = join(root, 'old.zip');
    await writeFile(zip, makeZip([
      { name: 'voice.json', data: Buffer.from(JSON.stringify({
        name: '旧投稿', author: '旧作者', consent: true, license: '作者明确授权分发', promptText: '旧投稿原文',
      })) },
      { name: 'speaker.wav', data: bytes },
    ]));
    await validate(null, out, root, zip);
    const legacy = JSON.parse(await readFile(join(out, 'entry.json'), 'utf8'));
    assert.equal(legacy.name, '旧投稿');
    assert.equal(legacy.id, entry.id);
  } finally {
    if (originalProbe === undefined) delete process.env.GSV_FAKE_PROBE;
    else process.env.GSV_FAKE_PROBE = originalProbe;
    if (originalTranscode === undefined) delete process.env.GSV_FAKE_TRANSCODE;
    else process.env.GSV_FAKE_TRANSCODE = originalTranscode;
    if (dirname(root) === resolve(tmpdir())) await rm(root, { recursive: true, force: true });
  }
});
