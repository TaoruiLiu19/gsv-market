import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { Readable } from 'node:stream';
import worker from '../worker/submissions.mjs';
import { encodeWav } from '../assets/pack.mjs';
import { memoryBucket } from './memory-bucket.mjs';

const executable = process.env.GSV_TEST_BROWSER;
if (!executable) throw new Error('Set GSV_TEST_BROWSER to a Chromium or Edge executable.');
const site = new URL('../', import.meta.url);
const profile = await mkdtemp(join(tmpdir(), 'gsv-market-browser-'));
const env = {
  SUBMISSIONS: memoryBucket(), LOCAL_TEST: '1',
  REVIEW_TOKEN: 'browser-test-review-token-abcdefg',
};
let firstAttempt = true;
let child;
let socket;
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, env.SITE_ORIGIN);
    if (url.pathname.startsWith('/api/submissions')) {
      if (req.method === 'POST' && url.pathname === '/api/submissions' && firstAttempt) {
        firstAttempt = false;
        req.resume();
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: '模拟一次暂时故障。' }));
        return;
      }
      const request = new Request(url, {
        method: req.method, headers: req.headers,
        ...(req.method === 'POST' ? { body: Readable.toWeb(req), duplex: 'half' } : {}),
      });
      const response = await worker.fetch(request, env);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) Readable.fromWeb(response.body).pipe(res);
      else res.end();
      return;
    }
    const path = url.pathname === '/' ? '/index.html' : url.pathname;
    const mime = path.endsWith('.mjs') ? 'text/javascript' : path.endsWith('.json') ? 'application/json' : 'text/html';
    if (!/^\/(?:(?:index|upload|review)\.html|[a-z-]+\.json|assets\/[a-z-]+\.mjs)$/.test(path)) {
      res.writeHead(404).end();
      return;
    }
    const bytes = await readFile(new URL('.' + path, site));
    res.writeHead(200, { 'Content-Type': mime });
    res.end(bytes);
  } catch (error) { res.writeHead(500).end(error.message); }
});

async function waitFor(read, description) {
  const until = Date.now() + 12000;
  while (Date.now() < until) {
    const value = await read();
    if (value) return value;
    await delay(80);
  }
  throw new Error('Timed out: ' + description);
}

try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  env.SITE_ORIGIN = 'http://127.0.0.1:' + server.address().port;
  child = spawn(executable, ['--headless=new', '--disable-gpu', '--no-first-run',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'],
    { windowsHide: true, stdio: 'ignore' });
  const ports = await waitFor(() => readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => ''),
    'headless browser debugging port');
  const cdp = 'http://127.0.0.1:' + ports.split('\n')[0].trim();
  const pages = await (await fetch(cdp + '/json/list')).json();
  socket = new WebSocket(pages.find((page) => page.type === 'page').webSocketDebuggerUrl);
  await once(socket, 'open');
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    const callback = pending.get(message.id);
    if (callback) {
      callback(message);
      pending.delete(message.id);
    }
  });
  const send = (method, params) => new Promise((done, reject) => {
    const id = ++sequence;
    pending.set(id, (message) => message.error ? reject(new Error(message.error.message)) : done(message.result));
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evalPage = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || 'Browser evaluation failed.');
    return result.result.value;
  };
  await send('Page.navigate', { url: env.SITE_ORIGIN + '/upload.html' });
  await waitFor(() => evalPage('Boolean(document.getElementById("drop"))'), 'upload page');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  assert.equal(await evalPage('document.documentElement.scrollWidth <= innerWidth'), true);
  assert.equal(await evalPage('getComputedStyle(document.getElementById("audioHint")).fontSize'), '12.5px');
  const wav = Buffer.from(encodeWav(Float32Array.from({ length: 28800 }, (_, i) => Math.sin(i / 12) * 0.1), 24000));
  await evalPage('(() => { const data = new DataTransfer();' +
    'data.items.add(new File([Uint8Array.from(atob(' + JSON.stringify(wav.toString('base64')) +
    '), x => x.charCodeAt(0))], "test.wav", {type:"audio/wav"}));' +
    'const input = document.getElementById("file"); input.files = data.files; input.dispatchEvent(new Event("change")); })()');
  await waitFor(() => evalPage('!document.getElementById("submit").disabled'), 'audio decoded in browser');
  await evalPage('document.querySelector("textarea").value = "这是浏览器投稿测试。";' +
    'document.querySelector("[name=consent]").checked = true; document.getElementById("submit").click();');
  await waitFor(() => evalPage('document.getElementById("submitStatus").textContent.includes("已保留")'), 'failure and retry state');
  assert.equal(await evalPage('document.querySelector("textarea").value'), '这是浏览器投稿测试。');
  await evalPage('document.getElementById("submit").click()');
  await waitFor(() => evalPage('location.hash.startsWith("#receipt=")'), 'receipt URL from one click');
  const receipt = await evalPage('location.href');
  await send('Page.navigate', { url: receipt });
  await waitFor(() => evalPage('document.getElementById("receiptStatus")?.textContent.includes("等待人工审核")'), 'receipt after reload');
  const id = new URL(receipt).hash.slice('#receipt='.length);
  assert.equal(env.SUBMISSIONS.data.size, 1);
  await send('Page.navigate', { url: env.SITE_ORIGIN + '/review.html' });
  await waitFor(() => evalPage('Boolean(document.getElementById("access"))'), 'review page');
  await evalPage('document.getElementById("token").value = ' + JSON.stringify(env.REVIEW_TOKEN) +
    '; document.querySelector("#access button").click();');
  await waitFor(() => evalPage('Boolean(document.querySelector("#queue button"))'), 'private review queue');
  await evalPage('document.querySelector("#queue button").click()');
  await waitFor(() => evalPage('document.querySelector("#queue pre")?.textContent === "这是浏览器投稿测试。"'),
    'reviewer audio and transcript');

  const reviewer = { Authorization: 'Bearer ' + env.REVIEW_TOKEN };
  const auth = { ...reviewer, 'Content-Type': 'application/json' };
  const api = env.SITE_ORIGIN + '/api/submissions/' + id;
  const source = await fetch(api + '/details', { headers: reviewer });
  assert.equal((await source.json()).promptText, '这是浏览器投稿测试。');
  for (const update of [{ action: 'claim' }, { action: 'complete', voiceId: 'voice-5cadda94' }]) {
    const response = await fetch(api + '/status', { method: 'POST', headers: auth, body: JSON.stringify(update) });
    assert.equal(response.status, 200);
  }
  await send('Page.navigate', { url: receipt });
  await waitFor(() => evalPage('!document.getElementById("publishedVoice").hidden'), 'published voice link');
  await evalPage('document.getElementById("publishedVoice").click()');
  await waitFor(() => evalPage('document.querySelector(".card.selected")?.dataset.id === "voice-5cadda94"'), 'shared voice card');
  console.log('Browser smoke passed: upload, retry, receipt reload, review state, published voice link.');
} finally {
  socket?.close();
  if (child && child.exitCode === null && child.pid) {
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  }
  server.close();
  server.closeAllConnections();
  if (dirname(profile) === resolve(tmpdir())) {
    await rm(profile, { recursive: true, force: true, maxRetries: 4 }).catch(() => {});
  }
}
