/**
 * Baut die GitHub-Pages-Seite nach dist/site:
 *   index.html, demo.js, demo.css     Demo-Seite
 *   packages/core, packages/reader    Reader als ES-Modul (direkt einbindbar)
 *   schema/                           JSON-Schemas
 *   registry/publishers.json          bekannte Verzeichnisse
 *   examples/test/                    Testverzeichnis aus examples/test-source
 */
import { cp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { buildDirectory } from '../packages/builder/build.js';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'dist/site');

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(path.join(root, 'site'), out, { recursive: true });
for (const dir of ['packages/core', 'packages/reader', 'packages/redact', 'schema', 'registry']) {
  await cp(path.join(root, dir), path.join(out, dir), { recursive: true });
}
const { photoCount } = await buildDirectory({
  sourceDir: path.join(root, 'examples/test-source'),
  outDir: path.join(out, 'examples/test')
});
console.log(`Seite gebaut: ${out} (${photoCount} Testfotos)`);
