import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';

const out = resolve(process.argv[2] || 'dist');
const { SUBMISSIONS_API_URL, TURNSTILE_SITE_KEY } = process.env;
if (process.env.CI === 'true' && (!SUBMISSIONS_API_URL || !TURNSTILE_SITE_KEY)) {
  throw new Error('Set the Pages deployment variables SUBMISSIONS_API_URL and TURNSTILE_SITE_KEY.');
}
if (SUBMISSIONS_API_URL) {
  const url = new URL(SUBMISSIONS_API_URL);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('SUBMISSIONS_API_URL must be an HTTPS origin.');
  }
}
await mkdir(out, { recursive: true });
for (const file of ['index.html', 'upload.html', 'review.html', 'voices.json', 'voices', 'assets']) {
  await cp(file, join(out, file), { recursive: true });
}
const voicesHash = createHash('sha256').update(await readFile('voices.json')).digest('hex');
await writeFile(join(out, 'build-meta.json'), JSON.stringify({ voicesHash }) + '\n');
await writeFile(join(out, 'assets', 'submission-config.mjs'),
  'export const submissionsApi = ' + JSON.stringify(SUBMISSIONS_API_URL || '') + ';\n' +
  'export const turnstileSiteKey = ' + JSON.stringify(TURNSTILE_SITE_KEY || '') + ';\n');
