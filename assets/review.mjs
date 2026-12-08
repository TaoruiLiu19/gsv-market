import { api } from './submission-api.mjs';

const $ = (id) => document.getElementById(id);
const workflow = 'https://github.com/TaoruiLiu19/gsv-market/actions/workflows/publish-receipt.yml';
const queue = $('queue');
const more = $('more');
let cursor = null;
let bearer = '';

function authorized(path, options = {}) {
  return api(path, { ...options, headers: { ...options.headers, Authorization: 'Bearer ' + bearer } });
}

function node(tag, text) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  return element;
}

async function list(append = false) {
  $('feedback').textContent = '正在读取投稿…';
  try {
    const search = append && cursor ? '?cursor=' + encodeURIComponent(cursor) : '';
    const data = await (await authorized(search)).json();
    if (!append) queue.replaceChildren();
    cursor = data.cursor;
    more.hidden = !cursor;
    for (const item of data.items) {
      if (item.state === 'pending' || item.state === 'publishing') queue.append(card(item));
    }
    $('feedback').textContent = queue.childElementCount ? '' : cursor ? '本页没有待审投稿。' : '没有待审投稿。';
  } catch (error) {
    $('feedback').textContent = error.message;
  }
}

function card(item) {
  const section = node('section');
  const heading = node('strong', item.id);
  const time = node('p', '提交于 ' + new Date(item.receivedAt).toLocaleString());
  const preview = node('button', '读取文案并试听');
  const details = node('div');
  const result = node('p');
  result.setAttribute('role', 'status');
  preview.type = 'button';
  preview.onclick = async () => {
    preview.disabled = true;
    try {
      const [info, blob] = await Promise.all([
        authorized('/' + item.id + '/details').then((response) => response.json()),
        authorized('/' + item.id + '/audio').then((response) => response.blob()),
      ]);
      const audio = node('audio');
      audio.controls = true;
      audio.src = URL.createObjectURL(blob);
      window.addEventListener('pagehide', () => URL.revokeObjectURL(audio.src), { once: true });
      const open = node('a', item.state === 'publishing' ? '继续 GitHub 上架流程' : '打开放行流程');
      open.href = workflow;
      open.target = '_blank';
      open.rel = 'noopener';
      const copy = node('button', '复制投稿编号');
      copy.type = 'button';
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(item.id);
          result.textContent = '已复制。把编号粘贴到 GitHub 的“投稿编号”字段。';
        } catch { result.textContent = '可选择标题中的编号并复制。'; }
      };
      details.replaceChildren(node('h2', info.name), node('p', [info.author, info.license].join(' · ')),
        node('pre', info.promptText), audio, copy, open);
      if (item.state === 'pending') {
        const reject = node('button', '退回投稿');
        reject.type = 'button';
        reject.onclick = async () => {
          if (!confirm('退回这条投稿？投稿人会在回执页看到结果。')) return;
          reject.disabled = true;
          try {
            await authorized('/' + item.id + '/status', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'reject' }),
            });
            details.replaceChildren();
            URL.revokeObjectURL(audio.src);
            result.textContent = '已退回。';
          } catch (error) {
            result.textContent = error.message;
            reject.disabled = false;
          }
        };
        details.append(reject);
      }
      preview.hidden = true;
    } catch (error) {
      result.textContent = error.message;
    } finally { preview.disabled = false; }
  };
  section.append(heading, time, preview, details, result);
  return section;
}

$('access').addEventListener('submit', (event) => {
  event.preventDefault();
  bearer = $('token').value.trim();
  $('token').value = '';
  void list();
});
more.addEventListener('click', () => list(true));
