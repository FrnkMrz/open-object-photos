/**
 * Zeichnet die Bilder der Beispielseite (site/example): ein erfundener Spazierweg, keine echten Aufnahmen und Objekte.
 * Ergebnis: examples/walk-source/photos/<art>/*.jpg mit GPS-EXIF.
 * Die Positionen liegen im Nürnberger Stadtpark und sind frei gewählt. Der Turm steht weit weg von der Kamera:
 * Seine beiden Bilder tragen deshalb zusätzlich die Objektposition.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { buildExifSegment, rewriteJpeg } from '../packages/core/jpeg-exif.js';

const ROOT = path.resolve(import.meta.dirname, '../examples/walk-source/photos');
const W = 1600;
const H = 1200;
const base = { lat: 49.4655, lon: 11.0935 };
const at = ([north, east]) => ({
  lat: base.lat + north / 111195,
  lon: base.lon + east / (111195 * Math.cos((base.lat * Math.PI) / 180))
});

// --- Bausteine der Zeichnungen (Boden bei y = 760) ------------------------------------------------
const sky = (top, bottom) => `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#sky)"/>`;
const day = sky('#7ec4ea', '#e3f3f7');
const sun = (x, y) => `<circle cx="${x}" cy="${y}" r="80" fill="#ffe08a"/>`;
const ground = (color) => `<path d="M0 760 Q400 710 800 755 T1600 740 V1200 H0Z" fill="${color}"/>`;
const hills = `<path d="M0 760 L0 610 Q250 470 520 620 T1050 580 T1600 630 V900 H0Z" fill="#8fb59a"/>`;
const path_ = `<path d="M620 1200 Q760 950 700 760 H760 Q880 950 980 1200Z" fill="#e2cfa3"/>`;
const pond = `<ellipse cx="1080" cy="850" rx="470" ry="95" fill="#5fa8c9"/><path d="M800 840 h220 M1080 880 h260 M930 810 h160" stroke="#a9d6e8" stroke-width="8" stroke-linecap="round"/>`;
const tree = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-22 0 L-12 -190 H12 L22 0Z" fill="#74502f"/><circle cx="-70" cy="-220" r="95" fill="#3f8a4c"/><circle cx="70" cy="-225" r="100" fill="#3a7f46"/><circle cx="0" cy="-310" r="115" fill="#4a9a58"/></g>`;
const bench = (x, y, color) => `<g transform="translate(${x} ${y})"><g fill="#3c4650"><rect x="-230" y="-60" width="22" height="150"/><rect x="208" y="-60" width="22" height="150"/><rect x="-230" y="-210" width="22" height="170"/><rect x="208" y="-210" width="22" height="170"/></g><g fill="${color}"><rect x="-280" y="-205" width="560" height="40" rx="8"/><rect x="-280" y="-150" width="560" height="40" rx="8"/><rect x="-290" y="-70" width="580" height="38" rx="8"/><rect x="-300" y="-24" width="600" height="38" rx="8"/></g></g>`;
const tower = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-70 0 L-52 -430 H52 L70 0Z" fill="#c9b79c"/><path d="M0 0 H70 L52 -430 H0Z" fill="#b29f83"/><rect x="-85" y="-475" width="170" height="50" fill="#8d7a60"/><path d="M-95 -475 L0 -600 L95 -475Z" fill="#a4452f"/><g fill="#4a4034"><rect x="-14" y="-360" width="28" height="60" rx="14"/><rect x="-14" y="-230" width="28" height="60" rx="14"/><path d="M-24 0 V-70 Q0 -100 24 -70 V0Z"/></g></g>`;
const signpost = `<g transform="translate(800 960)"><rect x="-20" y="-640" width="40" height="640" fill="#74502f"/><g fill="#f3e3b5" stroke="#74502f" stroke-width="8"><path d="M-10 -590 H330 L390 -535 L330 -480 H-10Z"/><path d="M10 -440 H-330 L-390 -385 L-330 -330 H10Z"/></g><g font-family="Helvetica, Arial, sans-serif" font-size="68" font-weight="700" fill="#4a3520"><text x="70" y="-511">Turm</text><text x="-290" y="-361">Teich</text></g></g>`;
const railing = `<g stroke="#74502f" stroke-width="26" stroke-linecap="round"><path d="M60 900 H1540 M60 1000 H1540"/><path d="M160 860 V1090 M580 860 V1090 M1020 860 V1090 M1440 860 V1090"/></g>`;

/** pos und object: Meter nach [Norden, Osten] vom Ausgangspunkt */
const TOWER = [150, 40];
const photos = [
  { kind: 'bench', name: 'bank-am-teich', pos: [-60, -20], bearing: 80, scene: day + sun(1330, 220) + hills + ground('#7fb069') + pond + tree(230, 800, 1.3) + bench(560, 960, '#a8683a') },
  { kind: 'bench', name: 'bank-auf-der-wiese', pos: [35, -130], bearing: 200, scene: day + hills + ground('#9cc26b') + tree(1330, 800, 1.5) + tree(1130, 780, 0.9) + bench(700, 950, '#b23b3b') },
  { kind: 'guidepost', name: 'wegweiser', pos: [5, 15], bearing: 10, scene: day + sun(260, 210) + hills + ground('#8aba66') + path_ + tree(1380, 790, 1.2) + signpost },
  { kind: 'tree', name: 'alte-linde', pos: [-20, 120], bearing: 300, scene: day + hills + ground('#8aba66') + tree(800, 1010, 2.5) },
  { kind: 'viewpoint', name: 'blick-ins-tal', pos: [100, -70], bearing: 270, scene: sky('#f4a66a', '#fdebc8') + sun(1100, 470) + hills + `<path d="M0 800 Q420 640 830 760 T1600 720 V1200 H0Z" fill="#5f8f6b"/>` + tower(420, 740, 0.28) + railing },
  { kind: 'tower', name: 'turm-von-sueden', pos: [30, 45], object: TOWER, scene: day + sun(300, 230) + hills + ground('#8aba66') + path_ + tower(800, 790, 0.95) + tree(1330, 820, 1.1) },
  { kind: 'tower', name: 'turm-von-osten', pos: [140, 165], object: TOWER, scene: sky('#9fb9cc', '#eef1ee') + hills + ground('#7fa564') + tree(270, 830, 1.5) + tree(1240, 790, 0.9) + tower(760, 780, 0.8) },
  { kind: 'photo', name: 'teich-am-abend', pos: [-95, 45], bearing: 340, scene: sky('#e98a6b', '#fbdcb0') + sun(420, 560) + hills + ground('#6d9a62') + `<g transform="translate(-280 60)">${pond}</g>` + tree(1390, 830, 1.4) }
];

const caption = `<rect y="1110" width="${W}" height="90" fill="#1f2937"/><text x="800" y="1170" font-family="Helvetica, Arial, sans-serif" font-size="46" fill="#fff" text-anchor="middle">Beispielbild · gezeichnet, kein echter Ort</text>`;

for (const p of photos) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${p.scene}${caption}</svg>`;
  const jpeg = await sharp(Buffer.from(svg)).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  const exif = buildExifSegment({
    ...at(p.pos),
    accuracyM: 5,
    date: '2026-06-14',
    ...(p.bearing !== undefined ? { bearingDeg: p.bearing } : {}),
    ...(p.object ? { object: at(p.object) } : {})
  });
  const dir = path.join(ROOT, p.kind);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, `${p.name}.jpg`), rewriteJpeg(new Uint8Array(jpeg), exif));
  console.log(`${p.kind}/${p.name}.jpg`);
}
