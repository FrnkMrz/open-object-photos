/**
 * Dateien für die verschiebbare Karte der öffentlichen Fotoseite: Kartenskript (assets/map.js) und Leaflet
 * (BSD-2-Clause, mit Lizenz) werden ins öffentliche Verzeichnis kopiert, nichts kommt von einem CDN.
 * Das Skript bekommt eine Inhaltsversion (?v=…), damit Browser nach einer Änderung nicht die alte Fassung nutzen.
 */
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);

/** @returns {Promise<{ script: string, leaflet: string }>} Pfade relativ zum Verzeichnis */
export async function writeMapAssets(outDir) {
  const pkgPath = require.resolve('leaflet/package.json');
  const { version } = JSON.parse(await readFile(pkgPath, 'utf8'));
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`unerwartete Leaflet-Version ${version}`);
  const src = path.dirname(pkgPath);
  const leaflet = `vendor/leaflet-${version}/`;
  const dest = path.join(outDir, leaflet);
  await mkdir(dest, { recursive: true });
  await copyFile(path.join(src, 'dist/leaflet.js'), path.join(dest, 'leaflet.js'));
  await copyFile(path.join(src, 'dist/leaflet.css'), path.join(dest, 'leaflet.css'));
  await copyFile(path.join(src, 'LICENSE'), path.join(dest, 'LICENSE'));
  const js = await readFile(path.join(import.meta.dirname, 'assets/map.js'));
  await writeFile(path.join(outDir, 'map.js'), js);
  const v = createHash('sha256').update(js).digest('hex').slice(0, 12);
  return { script: `map.js?v=${v}`, leaflet };
}
