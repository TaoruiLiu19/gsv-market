import { encodeWav } from './pack.mjs';
import { api, endpoint } from './submission-api.mjs';
import { turnstileSiteKey } from './submission-config.mjs';

const $ = (id) => document.getElementById(id);
const form = $('submission');
const file = $('file');
const drop = $('drop');
const record = $('record');
const submit = $('submit');
const sampleRate = 24000;
const receiptPattern = /^#receipt=([0-9a-f-]{36})$/i;

let audio;
let previewUrl;
let audioVersion = 0;
let attemptId;
let busy = false;
let recorder;
let recording = false;
let turnstileScript;
let receiptRequest = 0;

function feedback(id, kind, message) {
  const element = $(id);
  element.className = message ? 'status show ' + kind : 'status';
  element.textContent = message;
}

function activeControls() {
  submit.disabled = !audio || busy || recording || !endpoint;
  record.disabled = busy;
  drop.disabled = busy || recording;
}

async function prepareAudio(blob) {
  const version = ++audioVersion;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  $('preview').removeAttribute('src');
  $('player').style.display = 'none';
  audio = null;
  attemptId = undefined;
  activeControls();
  feedback('audioStatus', 'info', '正在处理音频…');
  let context;
  try {
    if (blob.size > 15 * 1024 * 1024) throw new Error('请使用 15 MB 以内的音频。');
    context = new (window.AudioContext || window.webkitAudioContext)();
    const buffer = await context.decodeAudioData(await blob.arrayBuffer());
    const frames = Math.round(buffer.duration * sampleRate);
    if (frames < sampleRate || frames > 30 * sampleRate) throw new Error('请选择 1–30 秒的音频。');
    const offline = new OfflineAudioContext(1, frames, sampleRate);
    const source = offline.createBufferSource();
    source.buffer = buffer;
    source.connect(offline.destination);
    source.start();
    const rendered = await offline.startRendering();
    if (version !== audioVersion) return;
    audio = new File([encodeWav(rendered.getChannelData(0), sampleRate)], 'speaker.wav', { type: 'audio/wav' });
    previewUrl = URL.createObjectURL(audio);
    $('preview').src = previewUrl;
    $('audioDuration').textContent = (frames / sampleRate).toFixed(1) + ' 秒';
    $('player').style.display = 'block';
    feedback('audioStatus', '', '');
  } catch (error) {
    if (version === audioVersion) {
      const detail = error instanceof DOMException ? '无法读取此文件，请换一段音频。' : error.message;
      feedback('audioStatus', 'err', detail);
    }
  } finally {
    if (context) await context.close().catch(() => {});
    activeControls();
  }
}

drop.addEventListener('click', () => file.click());
drop.addEventListener('dragover', (event) => event.preventDefault());
drop.addEventListener('drop', (event) => {
  event.preventDefault();
  if (!drop.disabled && event.dataTransfer.files[0]) void prepareAudio(event.dataTransfer.files[0]);
});
file.addEventListener('change', () => {
  if (file.files[0]) void prepareAudio(file.files[0]);
  file.value = '';
});

record.addEventListener('click', async () => {
  if (recorder?.state === 'recording') {
    recorder.stop();
    return;
  }
  if (recording || busy) return;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    feedback('audioStatus', 'err', '当前浏览器无法录制，请选择音频文件。');
    return;
  }
  recording = true;
  activeControls();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recorder = new MediaRecorder(stream);
    const chunks = [];
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = () => {
      clearTimeout(limit);
      stream.getTracks().forEach((track) => track.stop());
      record.textContent = '录制一段';
      recording = false;
      activeControls();
      if (chunks.length) void prepareAudio(new Blob(chunks, { type: recorder.mimeType }));
      else feedback('audioStatus', 'err', '录音为空，请重试。');
    };
    recorder.start();
    const limit = setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, 29500);
    record.textContent = '停止录制';
    feedback('audioStatus', 'info', '正在录制，最长 30 秒。');
  } catch {
    stream?.getTracks().forEach((track) => track.stop());
    recording = false;
    activeControls();
    feedback('audioStatus', 'err', '无法使用麦克风，请检查权限或选择音频文件。');
  }
});

function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  turnstileScript ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.onload = () => window.turnstile ? resolve(window.turnstile) : reject(new Error('验证组件暂不可用。'));
    script.onerror = () => {
      script.remove();
      reject(new Error('验证组件加载失败，请重试。'));
    };
    document.head.append(script);
  }).catch((error) => {
    turnstileScript = undefined;
    throw error;
  });
  return turnstileScript;
}

async function token() {
  if (!turnstileSiteKey) return '';
  const turnstile = await loadTurnstile();
  await new Promise((resolve) => turnstile.ready(resolve));
  let widget, timeout;
  try {
    return await new Promise((resolve, reject) => {
      const failed = () => reject(new Error('验证未完成，请重新提交。'));
      timeout = setTimeout(failed, 90000);
      widget = turnstile.render('#challenge', {
        sitekey: turnstileSiteKey,
        action: 'voice_submit',
        execution: 'execute',
        appearance: 'interaction-only',
        callback: resolve,
        'error-callback': failed,
        'expired-callback': failed,
        'timeout-callback': failed,
      });
      turnstile.execute(widget);
    });
  } finally {
    clearTimeout(timeout);
    if (widget !== undefined) turnstile.remove(widget);
  }
}

function showReceipt(id) {
  form.hidden = true;
  $('receipt').hidden = false;
  $('receiptLink').href = '#receipt=' + id;
  $('receiptTitle').focus();
}

const receiptLabels = {
  pending: '已收到，等待人工审核。可以保存此链接，稍后查看。',
  publishing: '审核已通过，音色正在上架。',
  rejected: '这条投稿未通过审核。你可以调整材料后重新投稿。',
  published: '音色已上架，现在可以试听、分享或在 DSH 内安装。',
};

function renderReceipt(state, id) {
  showReceipt(id);
  $('receiptStatus').textContent = state.reason === 'duplicate'
    ? '这个音色名称或音频已存在。可以在市场搜索已有音色，或调整材料后重新投稿。'
    : receiptLabels[state.state] || '状态暂不可用，请刷新进度。';
  $('publishedVoice').hidden = state.state !== 'published' || !state.voiceId;
  if (!$('publishedVoice').hidden) $('publishedVoice').href = './?voice=' + encodeURIComponent(state.voiceId);
}

async function refreshReceipt() {
  const match = location.hash.match(receiptPattern);
  if (!match) {
    receiptRequest++;
    $('receipt').hidden = true;
    form.hidden = false;
    return;
  }
  const id = match[1];
  const request = ++receiptRequest;
  showReceipt(id);
  $('receiptStatus').textContent = '正在查询…';
  $('publishedVoice').hidden = true;
  try {
    const response = await api('/' + id);
    const state = await response.json();
    if (request === receiptRequest) renderReceipt(state, id);
  } catch (error) {
    if (request === receiptRequest) $('receiptStatus').textContent = error.message;
  }
}

form.addEventListener('input', () => { if (!busy) attemptId = undefined; });
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy || !audio || !form.reportValidity()) return;
  const data = new FormData(form);
  if (!String(data.get('promptText')).trim()) {
    feedback('submitStatus', 'err', '请填写音频里说的话。');
    $('promptText').focus();
    return;
  }
  busy = true;
  const controls = [...form.querySelectorAll('textarea, input:not([type=file]), select')];
  controls.forEach((element) => { element.disabled = true; });
  activeControls();
  feedback('submitStatus', 'info', '正在提交，请保留此页面…');
  try {
    attemptId ||= crypto.randomUUID();
    data.set('id', attemptId);
    data.set('audio', audio);
    data.set('token', await token());
    const response = await api('', { method: 'POST', body: data });
    const state = await response.json();
    history.replaceState(null, '', '#receipt=' + state.id);
    renderReceipt(state, state.id);
    feedback('submitStatus', '', '');
  } catch (error) {
    feedback('submitStatus', 'err', error.message + ' 音频和文案已保留。');
  } finally {
    busy = false;
    controls.forEach((element) => { element.disabled = false; });
    activeControls();
  }
});

$('refreshReceipt').addEventListener('click', refreshReceipt);
window.addEventListener('hashchange', refreshReceipt);
if (!endpoint) feedback('submitStatus', 'info', '在线投稿暂未开放。');
void refreshReceipt();
