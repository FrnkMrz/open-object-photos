/**
 * Erzeugt synthetische Testfotos (Grafik mit Beschriftung, keine echten Aufnahmen) mit GPS-EXIF.
 * Ergebnis: examples/test-source/photos/<art>/*.jpg
 * Die Positionen liegen in Nürnberg rund um den Hauptmarkt und sind frei gewählt.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { buildExifSegment, rewriteJpeg } from '../packages/core/jpeg-exif.js';

const ROOT = path.resolve(import.meta.dirname, '../examples/test-source/photos');
const base = { lat: 49.45395, lon: 11.07755 };
const north = (m) => m / 111195;
const east = (m) => m / (111195 * Math.cos((base.lat * Math.PI) / 180));

const photos = [
  { kind: 'fire_hydrant', name: 'hydrant-a', title: 'Hydrant A', dn: 0, de: 0, bearing: 20, color: '#b91c1c' },
  { kind: 'fire_hydrant', name: 'hydrant-b', title: 'Hydrant B (15 m östlich von A)', dn: 2, de: 15, bearing: 300, color: '#c2410c' },
  { kind: 'fire_hydrant', name: 'hydrant-c', title: 'Hydrant C (60 m südlich)', dn: -60, de: 5, color: '#be123c' },
  { kind: 'defibrillator', name: 'aed-a', title: 'Defibrillator', dn: 20, de: -25, bearing: 90, color: '#15803d' },
  { kind: 'fire_station', name: 'wache-a', title: 'Feuerwache', dn: 140, de: 80, bearing: 180, color: '#1d4ed8' }
];

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

for (const p of photos) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200">
    <rect width="1600" height="1200" fill="${p.color}"/>
    <rect x="60" y="60" width="1480" height="1080" fill="none" stroke="#fff" stroke-width="12" stroke-dasharray="40 24"/>
    <text x="800" y="470" font-family="Helvetica, Arial, sans-serif" font-size="190" font-weight="700" fill="#fff" text-anchor="middle">TESTFOTO</text>
    <text x="800" y="640" font-family="Helvetica, Arial, sans-serif" font-size="80" fill="#fff" text-anchor="middle">${esc(p.title)}</text>
    <text x="800" y="790" font-family="Helvetica, Arial, sans-serif" font-size="56" fill="#fff" text-anchor="middle">kein echtes Objekt · open-object-photos</text>
  </svg>`;
  const jpeg = await sharp(Buffer.from(svg)).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  const exif = buildExifSegment({
    lat: base.lat + north(p.dn),
    lon: base.lon + east(p.de),
    accuracyM: 5,
    ...(p.bearing !== undefined ? { bearingDeg: p.bearing } : {}),
    date: '2026-12-05'
  });
  const dir = path.join(ROOT, p.kind);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, `${p.name}.jpg`), rewriteJpeg(new Uint8Array(jpeg), exif));
  console.log(`${p.kind}/${p.name}.jpg`);
}
