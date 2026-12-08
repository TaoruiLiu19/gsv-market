import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const id = process.env.SUBMISSION_ID || '';
if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)) {
  throw new Error('Invalid submission ID.');
}
const base = new URL(process.env.SUBMISSIONS_API_URL);
const token = process.env.SUBMISSIONS_REVIEW_TOKEN;
if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' || base.search || base.hash || !token) {
  throw new Error('Configure the HTTPS submission API and the reviewer secret.');
}
const submissionRef = createHash('sha256').update(id).digest('hex');
const market = new URL('https://taoruiliu19.github.io/gsv-market/');

async function request(resource, body) {
  const url = new URL('/api/submissions/' + id + '/' + resource, base);
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error('Submission API returned HTTP ' + response.status + ' for ' + resource);
  return response;
}

function run(script, args) {
  const processResult = spawnSync(process.execPath, [script, ...args], { stdio: 'inherit' });
  if (processResult.error) throw processResult.error;
  if (processResult.status !== 0) throw new Error(script + ' failed.');
}

async function stage() {
  const current = await (await request('status', { action: 'claim' })).json();
  const manifest = JSON.parse(await readFile('voices.json', 'utf8'));
  const output = async (value) => {
    if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, value + '\n');
  };
  if (manifest.voices.some((voice) => voice.submissionRef === submissionRef)) {
    await output('ready=true');
    return;
  }
  if (current.state === 'published') throw new Error('Published submission missing from the repository.');

  const directory = await mkdtemp(join(tmpdir(), 'voice-submission-'));
  try {
    const bundle = join(directory, 'submission.zip');
    const out = join(directory, 'validated');
    const pack = new Uint8Array(await (await request('pack')).arrayBuffer());
    await writeFile(bundle, pack);
    try {
      run('scripts/submission.mjs', ['validate', '--zip', bundle, '--out', out]);
    } catch (error) {
      const report = await readFile(join(out, 'status.json'), 'utf8').then(JSON.parse).catch(() => null);
      if (report?.reviewReason !== 'duplicate') throw error;
      await request('status', { action: 'invalid', reason: 'duplicate' });
      return;
    }
    run('scripts/submission.mjs', ['publish', '--out', out, '--submission-ref', submissionRef, '--no-push']);
    await output('committed=true\nready=true');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function verifyPublicVoice() {
  const query = '?check=' + Date.now();
  const manifest = await fetch(new URL('voices.json' + query, market), {
    redirect: 'error', signal: AbortSignal.timeout(5000),
  });
  if (!manifest.ok) throw new Error('Public manifest is unavailable.');
  const { voices } = await manifest.json();
  const entry = voices.find((voice) => voice.submissionRef === submissionRef);
  if (!entry) throw new Error('Submitted voice is missing from the public manifest.');
  const audio = new URL('voices/' + encodeURIComponent(entry.id) + '.mp3' + query, market);
  const response = await fetch(audio, { signal: AbortSignal.timeout(5000), redirect: 'error' });
  if (!response.ok) throw new Error('Public audio is unavailable.');
  const fingerprint = createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
  if (fingerprint !== entry.sha256.speaker || fingerprint !== entry.sha256.prompt) {
    throw new Error('The public audio hash differs from the manifest.');
  }
  return entry.id;
}

async function complete() {
  let voiceId;
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      voiceId = await verifyPublicVoice();
      break;
    } catch (error) {
      if (attempt === 7) throw error;
      await delay(2500);
    }
  }
  await request('status', { action: 'complete', voiceId });
}

switch (process.argv[2]) {
  case 'stage': await stage(); break;
  case 'complete': await complete(); break;
  default: throw new Error('Use stage or complete.');
}
