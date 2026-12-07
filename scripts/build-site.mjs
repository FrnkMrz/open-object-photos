/**
 * Baut die GitHub-Pages-Seite nach dist/site:
 *   index.html, demo.js, demo.css     Demo-Seite
 *   packages/core, packages/reader    Reader als ES-Modul (direkt einbindbar)
 *   schema/                           JSON-Schemas
 *   registry/publishers.json          bekannte Verzeichnisse
 *   examples/test/                    Testverzeichnis aus examples/test-source
 * Zum Schluss bekommen Skript- und Stil-Verweise eine Version (?v=…), siehe asset-version.mjs.
 */
import { cp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { buildDirectory } from '../packages/builder/build.js';
import { versionAssets } from './asset-version.mjs';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'dist/site');

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(path.join(root, 'site'), out, { recursive: true });
for (const dir of ['packages/core', 'packages/reader', 'packages/redact', 'schema', 'registry']) {
  await cp(path.join(root, dir), path.join(out, dir), { recursive: true });
}
// HEIC-Decoder (libheif, LGPL-3.0) als eigene Datei mit Lizenz; lädt die Bearbeiten-Seite nur bei Bedarf (heic-decode.js)
const libheifDir = path.join(root, 'node_modules/libheif-js/libheif-wasm');
const vendorDir = path.join(out, 'packages/redact/vendor/libheif');
await mkdir(vendorDir, { recursive: true });
await cp(path.join(libheifDir, 'libheif-bundle.mjs'), path.join(vendorDir, 'libheif-bundle.mjs'));
await cp(path.join(libheifDir, 'LICENSE'), path.join(vendorDir, 'LICENSE'));
const { photoCount } = await buildDirectory({
  sourceDir: path.join(root, 'examples/test-source'),
  outDir: path.join(out, 'examples/test')
});
// Testverzeichnis und fremder Code (libheif) bleiben unverändert
const vendor = path.join(out, 'packages/redact/vendor') + path.sep;
const version = await versionAssets(out, {
  skip: (p) => p === path.join(out, 'examples'),
  keep: (p) => p.startsWith(vendor)
});
console.log(`Seite gebaut: ${out} (${photoCount} Testfotos, Version ${version})`);
