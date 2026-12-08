import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const [id, expected] = process.argv.slice(2);
if (!/^voice-[a-f0-9]{8,64}$/.test(id || '') || !/^[a-f0-9]{64}$/.test(expected || '')) {
  throw new Error('Invalid voice ID or SHA-256 from the publish job.');
}

// 默认校验线上市场；本地或 fork 测试可用 GSV_PAGES_BASE 覆盖。
const market = new URL(process.env.GSV_PAGES_BASE || 'https://taoruiliu19.github.io/gsv-market/');
const attempts = Number(process.env.GSV_VERIFY_ATTEMPTS || 20);
const interval = Number(process.env.GSV_VERIFY_INTERVAL_MS || 3000);

async function verify() {
  const bust = '?check=' + Date.now();
  const listing = await fetch(new URL('voices.json' + bust, market), { signal: AbortSignal.timeout(8000) });
  if (!listing.ok) throw new Error(`公开市场清单不可用（HTTP ${listing.status}）。`);
  const { voices } = await listing.json();
  const entry = voices.find((voice) => voice.id === id);
  if (entry?.sha256?.speaker !== expected || entry?.sha256?.prompt !== expected) {
    throw new Error('公开清单还未包含这条音色。');
  }
  const audio = await fetch(new URL('voices/' + id + '.mp3' + bust, market), { signal: AbortSignal.timeout(8000) });
  if (!audio.ok) throw new Error(`公开音频不可用（HTTP ${audio.status}）。`);
  const hash = createHash('sha256').update(Buffer.from(await audio.arrayBuffer())).digest('hex');
  if (hash !== expected) throw new Error('公开音频的哈希与提交不一致。');
}

// Pages 部署完成后 CDN 仍可能有几十秒延迟，这里最多等约 1 分钟。
for (let attempt = 1; ; attempt++) {
  try {
    await verify();
    console.log(`verified ${id} on ${market.href}`);
    break;
  } catch (error) {
    if (attempt >= attempts) throw error;
    await delay(interval);
  }
}
