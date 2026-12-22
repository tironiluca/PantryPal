import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

const directory = 'dist/pantrypal';
const base = '/PantryPal/';
const read = (file) => readFile(join(directory, file), 'utf8');

const index = await read('index.html');
assert.ok(index.includes(`<base href="${base}">`), 'Missing Pages base href');
assert.ok(!index.includes('src="/_vercel/'), 'Pages index includes a Vercel-only script');
assert.equal(await read('404.html'), index, 'SPA fallback must match the generated index');

const worker = JSON.parse(await read('ngsw.json'));
assert.equal(worker.index, `${base}index.html`, 'Service worker index must respect the Pages base');
for (const asset of ['assets/i18n/en.json', 'assets/i18n/it.json', 'assets/sql-wasm.wasm', 'manifest.webmanifest']) {
  assert.ok((await stat(join(directory, asset))).size > 0, `Missing or empty ${asset}`);
  assert.ok(worker.hashTable[`${base}${asset}`], `Service worker has no hash for ${asset}`);
}
await stat(join(directory, 'ngsw-worker.js'));

console.log('Pages build verified (base path, SPA fallback, PWA and local assets).');
