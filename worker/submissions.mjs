import { timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { makeZip, sha256Hex } from '../assets/pack.mjs';
import { readZip } from '../scripts/zip.mjs';

const MAX_WAV = 44 + 30 * 24000 * 2;
const MAX_BODY = MAX_WAV + 16 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const VOICE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const LICENSES = new Set([
  '作者明确授权分发',
  'CC0 1.0（公共领域）',
  'CC BY 4.0（署名）',
  'CC BY-SA 4.0（署名-相同方式共享）',
]);
const PENDING = { state: 'pending' };
const HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(body, status = 200) {
  return Response.json(body, { status, headers: HEADERS });
}

async function readBounded(request, limit) {
  if (!request.body) throw new RequestError(400, '请求缺少内容。');
  if (Number(request.headers.get('Content-Length')) > limit) {
    throw new RequestError(413, '文件太大，请提交 30 秒内的音频。');
  }
  const reader = request.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > limit) {
        await reader.cancel();
        throw new RequestError(413, '文件太大，请提交 30 秒内的音频。');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

function text(form, field, max, { multiline = false } = {}) {
  const input = form.get(field);
  const value = typeof input === 'string' ? input.trim() : '';
  const controls = multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/;
  if ((input !== null && typeof input !== 'string') || value.length > max || controls.test(value)) {
    throw new RequestError(400, '投稿文案或署名格式不正确。');
  }
  return value;
}

function wavDuration(bytes) {
  if (bytes.length < 44 + 24000 * 2 || bytes.length > MAX_WAV || bytes.length % 2 !== 0) {
    throw new RequestError(400, '请提交 1–30 秒的音频。');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset, value) => view.getUint32(offset) === value;
  if (!tag(0, 0x52494646) || !tag(8, 0x57415645) || !tag(12, 0x666d7420) || !tag(36, 0x64617461)
    || view.getUint32(4, true) !== bytes.length - 8 || view.getUint32(16, true) !== 16
    || view.getUint16(20, true) !== 1 || view.getUint16(22, true) !== 1
    || view.getUint32(24, true) !== 24000 || view.getUint32(28, true) !== 48000
    || view.getUint16(32, true) !== 2 || view.getUint16(34, true) !== 16
    || view.getUint32(40, true) !== bytes.length - 44) {
    throw new RequestError(400, '音频格式无效，请在投稿页重新选择音频。');
  }
  return (bytes.length - 44) / 48000;
}

async function verifyHuman(form, env, origin) {
  if (env.LOCAL_TEST === '1' && /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(origin)) return;
  if (!env.TURNSTILE_SECRET) throw new RequestError(503, '投稿服务正在准备，请稍后重试。');
  const token = text(form, 'token', 2048);
  if (!token) throw new RequestError(400, '请完成人机验证。');
  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token }),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new RequestError(503, '验证服务暂不可用，请重试。');
  const result = await response.json();
  if (!result.success || result.hostname !== new URL(origin).hostname || result.action !== 'voice_submit') {
    throw new RequestError(400, '验证已失效，请重新提交。');
  }
}

function isReviewer(request, env) {
  if (!env.REVIEW_TOKEN || env.REVIEW_TOKEN.length < 32) return false;
  const expected = Buffer.from('Bearer ' + env.REVIEW_TOKEN);
  const actual = Buffer.from(request.headers.get('Authorization') || '');
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}

const packageKey = (id) => 'uploads/' + id + '.zip';
const statusKey = (id) => 'receipts/' + id + '.json';

async function status(bucket, id) {
  const object = await bucket.get(statusKey(id));
  return { value: object ? await object.json() : PENDING, etag: object?.etag };
}

async function submit(request, env, origin) {
  const type = request.headers.get('Content-Type') || '';
  if (!type.startsWith('multipart/form-data;')) throw new RequestError(415, '请在投稿页提交音频。');
  let form;
  const body = await readBounded(request, MAX_BODY);
  try {
    form = await new Response(body, { headers: { 'Content-Type': type } }).formData();
  } catch {
    throw new RequestError(400, '投稿数据不完整，请重试。');
  }
  const id = text(form, 'id', 36);
  if (!UUID.test(id)) throw new RequestError(400, '投稿编号无效，请刷新页面后重试。');
  if (await env.SUBMISSIONS.head(packageKey(id))) return json({ id, ...(await status(env.SUBMISSIONS, id)).value });

  const promptText = text(form, 'promptText', 4000, { multiline: true }).replace(/\r\n?/g, '\n');
  if (!promptText) throw new RequestError(400, '请填写音频里说的话。');
  if (promptText.length > 2000) throw new RequestError(400, '音频原文最多 2000 字。');
  if (form.get('consent') !== 'yes') throw new RequestError(400, '请确认授权。');
  const audio = form.get('audio');
  if (!(audio instanceof File)) throw new RequestError(400, '请先选择或录制音频。');
  const wav = new Uint8Array(await audio.arrayBuffer());
  const durationSec = wavDuration(wav);
  const name = text(form, 'name', 60) || '社区音色 ' + id.slice(0, 8);
  const author = text(form, 'author', 40) || '社区投稿';
  const license = text(form, 'license', 40) || '作者明确授权分发';
  if (!LICENSES.has(license)) throw new RequestError(400, '请选择表单中的许可。');
  await verifyHuman(form, env, origin);
  const voice = {
    schema: 1, kind: 'gsv-voice-pack', name, author, license, promptText, consent: true,
    source: { format: 'wav', durationSec, sizeBytes: wav.length, sha256: await sha256Hex(wav) },
  };
  const pack = makeZip([
    { name: 'voice.json', data: new TextEncoder().encode(JSON.stringify(voice)) },
    { name: 'speaker.wav', data: wav },
  ]);
  if (!await env.SUBMISSIONS.put(packageKey(id), pack, { onlyIf: { etagDoesNotMatch: '*' } })
    && !await env.SUBMISSIONS.head(packageKey(id))) {
    throw new RequestError(503, '暂未保存，请重试。');
  }
  return json({ id, ...PENDING }, 201);
}

async function changeStatus(request, bucket, id) {
  let body;
  const bytes = await readBounded(request, 2048);
  try { body = JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw new RequestError(400, '状态格式无效。'); }
  const action = body?.action;
  if (!['claim', 'reject', 'invalid', 'complete'].includes(action)) {
    throw new RequestError(400, '无法识别审核操作。');
  }
  const current = await status(bucket, id);
  const state = current.value.state;
  if (action === 'claim' && (state === 'publishing' || state === 'published')) return json(current.value);
  if (action === 'complete' && state === 'published' && current.value.voiceId === body.voiceId) {
    return json(current.value);
  }

  let next;
  if (action === 'claim' && state === 'pending') next = { state: 'publishing' };
  if (action === 'reject' && state === 'pending') next = { state: 'rejected' };
  if (action === 'invalid' && state === 'publishing' && body.reason === 'duplicate') {
    next = { state: 'rejected', reason: 'duplicate' };
  }
  if (action === 'complete' && state === 'publishing' && VOICE_ID.test(String(body.voiceId))) {
    next = { state: 'published', voiceId: body.voiceId };
  }
  if (!next) throw new RequestError(409, '投稿状态已变化，请刷新。');
  const onlyIf = current.etag ? { etagMatches: current.etag } : { etagDoesNotMatch: '*' };
  if (!await bucket.put(statusKey(id), JSON.stringify(next), { onlyIf })) {
    throw new RequestError(409, '投稿状态已变化，请刷新。');
  }
  return json(next);
}

async function handle(request, env, origin) {
  const url = new URL(request.url);
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0] !== 'api' || parts[1] !== 'submissions' || parts.length > 4) {
    throw new RequestError(404, '找不到这个地址。');
  }
  const [, , id, resource] = parts;
  const { method } = request;
  const bucket = env.SUBMISSIONS;
  if (!id && method === 'POST') return submit(request, env, origin);
  if (!id && method === 'GET') {
    if (!isReviewer(request, env)) throw new RequestError(401, '需要审核凭据。');
    const page = await bucket.list({ prefix: 'uploads/', limit: 30, cursor: url.searchParams.get('cursor') || undefined });
    const items = await Promise.all(page.objects.map(async (object) => {
      const id = object.key.slice(8, -4);
      return { id, receivedAt: object.uploaded.toISOString(), ...(await status(bucket, id)).value };
    }));
    return json({ items, cursor: page.truncated ? page.cursor : null });
  }
  if (!UUID.test(id || '')) throw new RequestError(404, '找不到这条投稿。');
  if (method === 'GET' && !resource) {
    const receipt = await status(bucket, id);
    if (receipt.etag || await bucket.head(packageKey(id))) return json({ id, ...receipt.value });
  }
  if (resource && !isReviewer(request, env)) throw new RequestError(401, '需要审核凭据。');
  if (method === 'POST' && resource === 'status' && await bucket.head(packageKey(id))) {
    return changeStatus(request, bucket, id);
  }
  if (method === 'GET' && ['pack', 'audio', 'details'].includes(resource)) {
    const object = await bucket.get(packageKey(id));
    if (!object) throw new RequestError(404, '找不到这条投稿。');
    if (resource === 'pack') return new Response(object.body, { headers: { ...HEADERS, 'Content-Type': 'application/zip' } });
    const pack = readZip(await object.arrayBuffer());
    return resource === 'details'
      ? json(JSON.parse(pack.get('voice.json').toString('utf8')))
      : new Response(pack.get('speaker.wav'), { headers: { ...HEADERS, 'Content-Type': 'audio/wav' } });
  }
  throw new RequestError(404, '找不到这条投稿。');
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = env.SITE_ORIGIN === origin;
    let response;
    try {
      if (origin && !allowed) throw new RequestError(403, '请从音色市场发起请求。');
      if (request.method === 'OPTIONS') response = new Response(null, { status: 204 });
      else response = await handle(request, env, origin || env.SITE_ORIGIN);
    } catch (error) {
      if (!(error instanceof RequestError)) console.error(error?.name, error?.message);
      response = json({ error: error instanceof RequestError ? error.message : '服务暂不可用，请重试。' },
        error instanceof RequestError ? error.status : 503);
    }
    if (allowed) {
      response.headers.set('Vary', 'Origin');
      response.headers.set('Access-Control-Allow-Origin', origin);
      response.headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      response.headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
    return response;
  },
};
