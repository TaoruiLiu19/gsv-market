import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const [id, expected] = process.argv.slice(2);
if (!/^voice-[a-f0-9]{8,64}$/.test(id || '') || !/^[a-f0-9]{64}$/.test(expected || '')) {
  throw new Error('Invalid voice ID or SHA-256 from the publish job.');
}
const market = new URL('https://taoruiliu19.github.io/gsv-market/');
async function verify() {
  const bust = '?check=' + Date.now();
  const listing = await fetch(new URL('voices.json' + bust, market), { signal: AbortSignal.timeout(5000) });
  if (!listing.ok) throw new Error('公开市场清单不可用。');
  const { voices } = await listing.json();
  const entry = voices.find((voice) => voice.id === id);
  if (entry?.sha256?.speaker !== expected || entry?.sha256?.prompt !== expected) {
    throw new Error('公开清单还未包含这条音色。');
  }
  const audio = await fetch(new URL('voices/' + id + '.mp3' + bust, market), { signal: AbortSignal.timeout(5000) });
  if (!audio.ok) throw new Error('公开音频不可用。');
  const hash = createHash('sha256').update(Buffer.from(await audio.arrayBuffer())).digest('hex');
  if (hash !== expected) throw new Error('公开音频的哈希与提交不一致。');
}
for (let attempt = 0; ; attempt++) {
  try {
    await verify();
    break;
  } catch (error) {
    if (attempt === 7) throw error;
    await delay(2500);
  }
}
