const SECTIONS = ['参考音频', '音频原文', '音色名称（选填）', '公开署名（选填）', '授权确认'];
const CONSENT = '我确认拥有此声音的公开分发授权，同意审核通过后在音色市场公开展示与分发。';

const attachment = /https:\/\/github\.com\/user-attachments\/(?:files\/\d+\/[^\s)"'<>]+|assets\/[a-f0-9-]{36})(?=[\s)"'<>]|$)/gi;

export function parseVoiceIssue(body) {
  const markdown = body.replace(/\r\n?/g, '\n');
  const headings = [...markdown.matchAll(/^### ([^\n]+)$/gm)].filter((item) => SECTIONS.includes(item[1].trim()));
  if (!headings.some((item) => item[1].trim() === '参考音频')) return null;
  const fields = new Map();
  for (const [index, item] of headings.entries()) {
    const key = item[1].trim();
    if (fields.has(key)) throw new Error('表单字段重复，请保留一份音频和原文。');
    const value = markdown.slice(item.index + item[0].length, headings[index + 1]?.index).trim();
    fields.set(key, value === '_No response_' ? '' : value);
  }
  const urls = [...new Set((fields.get('参考音频') || '').match(attachment) || [])];
  if (!urls.length) throw new Error('没有在「参考音频」里找到附件。请把 WAV / MP3 拖进该输入框，等出现文件链接后再保存。', {
    cause: 'missing-attachment',
  });
  if (urls.length !== 1) throw new Error('一份投稿只能有一个参考音频，请删除多余的附件。');
  const promptText = fields.get('音频原文');
  if (!promptText) throw new Error('请填写音频里实际说的话。');
  const authorized = (fields.get('授权确认') || '').split('\n')
    .some((line) => line.trim().replace(/^-\s+\[[xX]\]\s+/, '') === CONSENT
      && /^-\s+\[[xX]\]\s+/.test(line.trim()));
  if (!authorized) throw new Error('请确认拥有声音的公开分发授权。');
  return {
    url: urls[0],
    name: fields.get('音色名称（选填）') || '',
    author: fields.get('公开署名（选填）') || '',
    promptText,
    license: '作者明确授权分发',
    consent: true,
  };
}
