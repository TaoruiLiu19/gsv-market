import { submissionsApi } from './submission-config.mjs';

const local = ['127.0.0.1', 'localhost'].includes(location.hostname);
export const endpoint = submissionsApi || (local ? location.origin : '');

export async function api(path = '', options = {}) {
  if (!endpoint) throw new Error('在线投稿暂未开放。');
  let response;
  try {
    response = await fetch(endpoint.replace(/\/$/, '') + '/api/submissions' + path, {
      ...options, signal: options.signal || AbortSignal.timeout(30000),
    });
  } catch {
    throw new Error('连接失败，请重试。');
  }
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    throw new Error(problem?.error || '服务暂不可用，请重试。');
  }
  return response;
}
