/**
 * Baut die GitHub-Pages-Seite nach dist/site:
 *   index.html, demo.js, demo.css     Demo-Seite
 *   packages/core, packages/reader    Reader als ES-Modul (direkt einbindbar)
 *   schema/                           JSON-Schemas
 *   registry/publishers.json          bekannte Verzeichnisse
 *   examples/test/                    Testverzeichnis aus examples/test-source
 *   example/                          Beispielseite ohne Feuerwehrbezug (Kopiervorlage)
 *   examples/walk/                    ihr Fotoverzeichnis aus examples/walk-source
 * Zum Schluss bekommen Skript- und Stil-Verweise eine Version (?v=…), siehe asset-version.mjs.
 */
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildDirectory } from '../packages/builder/build.js';
import { MODELS } from '../packages/scan/models.js';
import { build as esbuild } from 'esbuild';
import { setupLinks } from './setup-links.mjs';
import { versionAssets } from './asset-version.mjs';

/** Dateien aus packages/scan, die der Browser braucht (ohne sharp/onnxruntime-node). */
const MIT_TEXT = `MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
`;

const SCAN_BROWSER_FILES = ['browser.js', 'decode.js', 'models.js', 'pipeline.js', 'rules.js', 'suggest.js'];

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'dist/site');

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(path.join(root, 'site'), out, { recursive: true });
for (const dir of ['packages/core', 'packages/reader', 'packages/redact', 'schema', 'registry']) {
  await cp(path.join(root, dir), path.join(out, dir), { recursive: true });
}
const manageDir = path.join(out, 'manage');
const managePage = path.join(manageDir, 'index.html');
const registry = JSON.parse(await readFile(path.join(out, 'registry/publishers.json'), 'utf8'));
const links = await setupLinks(registry.publishers, manageDir);
await writeFile(managePage, (await readFile(managePage, 'utf8')).replace('<!-- setup-links -->', links));

// Leaflet (BSD-2-Clause) für die Karte „Position korrigieren“ auf der Seite „Meine Fotos“ und für die Beispielseite (selbst gehostet, kein CDN)
const leafletDist = path.join(root, 'node_modules/leaflet/dist');
const leafletOut = path.join(out, 'manage/vendor/leaflet');
await mkdir(leafletOut, { recursive: true });
for (const f of ['leaflet.js', 'leaflet.css']) await cp(path.join(leafletDist, f), path.join(leafletOut, f));
await cp(path.join(leafletDist, 'images'), path.join(leafletOut, 'images'), { recursive: true });
await cp(path.join(root, 'node_modules/leaflet/LICENSE'), path.join(leafletOut, 'LICENSE'));
// Leser für die roten Objektpunkte im Dialog „Position korrigieren“ (PMTiles der Pipeline): wie auf der Fotoseite
// mit esbuild zu einer Datei gebündelt, weil der Browser die Pakete pmtiles, @mapbox/vector-tile und pbf nicht auflöst
await esbuild({
  entryPoints: [path.join(root, 'packages/publish/assets/objects.js')],
  outfile: path.join(out, 'manage/objects.js'),
  bundle: true,
  format: 'esm',
  minify: true,
  target: 'es2022',
  legalComments: 'none'
});
// HEIC-Decoder (libheif, LGPL-3.0) als eigene Datei mit Lizenz; lädt die Bearbeiten-Seite nur bei Bedarf (heic-decode.js)
const libheifDir = path.join(root, 'node_modules/libheif-js/libheif-wasm');
const vendorDir = path.join(out, 'packages/redact/vendor/libheif');
await mkdir(vendorDir, { recursive: true });
await cp(path.join(libheifDir, 'libheif-bundle.mjs'), path.join(vendorDir, 'libheif-bundle.mjs'));
await cp(path.join(libheifDir, 'LICENSE'), path.join(vendorDir, 'LICENSE'));
// Inhaltsprüfung im Browser (Plan 4.6.2): nur die Teile ohne Node-Abhängigkeiten, dazu onnxruntime-web (MIT)
const scanOut = path.join(out, 'packages/scan');
await mkdir(scanOut, { recursive: true });
for (const f of SCAN_BROWSER_FILES) await cp(path.join(root, 'packages/scan', f), path.join(scanOut, f));
const ortDir = path.join(root, 'node_modules/onnxruntime-web');
const ortOut = path.join(scanOut, 'vendor/ort');
await mkdir(ortOut, { recursive: true });
for (const f of ['ort.wasm.bundle.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) await cp(path.join(ortDir, 'dist', f), path.join(ortOut, f));
// Das npm-Paket enthält keine LICENSE-Datei (nur "license": "MIT" in package.json): Hinweis selbst schreiben
const ortPkg = JSON.parse(await readFile(path.join(ortDir, 'package.json'), 'utf8'));
await writeFile(
  path.join(ortOut, 'LICENSE'),
  `onnxruntime-web ${ortPkg.version} (${ortPkg.license}), Copyright (c) Microsoft Corporation\nhttps://github.com/microsoft/onnxruntime/blob/main/LICENSE\n\n${MIT_TEXT}`
);
// Modelldateien (rund 130 MB) kommen nicht ins Repo: --models <ordner> (vorher fetch-models.js) kopiert sie nach models/.
// Ohne den Schalter fehlen sie, die Seite meldet dann „Automatische Prüfung nicht verfügbar“.
const modelsArg = process.argv.indexOf('--models');
if (modelsArg > 0) {
  const modelsDir = path.resolve(process.argv[modelsArg + 1] ?? '');
  await mkdir(path.join(out, 'models'), { recursive: true });
  for (const m of Object.values(MODELS)) await cp(path.join(modelsDir, m.file), path.join(out, 'models', m.file));
}
const { photoCount } = await buildDirectory({
  sourceDir: path.join(root, 'examples/test-source'),
  outDir: path.join(out, 'examples/test')
});
const walk = await buildDirectory({ sourceDir: path.join(root, 'examples/walk-source'), outDir: path.join(out, 'examples/walk') });
// Foto-Verzeichnisse und fremder Code (libheif) bleiben unverändert
const vendors = ['packages/redact/vendor', 'packages/scan/vendor', 'manage/vendor'].map((d) => path.join(out, d) + path.sep);
const version = await versionAssets(out, {
  skip: (p) => p === path.join(out, 'examples') || p === path.join(out, 'models'),
  keep: (p) => vendors.some((v) => p.startsWith(v))
});
console.log(`Seite gebaut: ${out} (${photoCount} Testfotos, ${walk.photoCount} Beispielfotos, Version ${version})`);
