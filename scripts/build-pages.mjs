import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';

const out = resolve(process.argv[2] || 'dist');
await mkdir(out, { recursive: true });
for (const file of ['index.html', 'plugin.html', 'upload.html', 'voices.json', 'voices', 'assets', 'robots.txt', 'sitemap.xml', 'llms.txt']) {
  await cp(file, join(out, file), { recursive: true });
}
const voicesHash = createHash('sha256').update(await readFile('voices.json')).digest('hex');
await writeFile(join(out, 'build-meta.json'), JSON.stringify({ voicesHash }) + '\n');
