/**
 * Startseite des öffentlichen Fotoverzeichnisses (index.html): Herausgeber, Lizenz, Stand und alle Fotos als
 * Vorschaubilder. Ohne Skript und ohne fremde Hosts; die Daten selbst bleiben manifest.json und z18/…/index.json.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { KIND_LABELS_DE } from '../redact/core.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Kontakt als Link: E-Mail-Adresse oder https-Adresse, sonst nur Text. */
function contactLink(c) {
  if (/^[^\s@:]+@[^\s@]+$/.test(c ?? '')) return `<a href="mailto:${esc(c)}">${esc(c)}</a>`;
  if (/^https:\/\//.test(c ?? '')) return `<a href="${esc(c)}">${esc(c)}</a>`;
  return esc(c);
}

/** Impressum und Datenschutz als Links (nur https), getrennt durch „·“; leer, wenn keins gesetzt ist. */
function legalLinks(manifest) {
  return [
    ['imprintUrl', 'Impressum'],
    ['privacyUrl', 'Datenschutz']
  ]
    .filter(([k]) => /^https:\/\/[^\s<>"'`]+$/.test(manifest[k] ?? ''))
    .map(([k, label]) => `<a href="${esc(manifest[k])}">${label}</a>`)
    .join(' · ');
}

/** Seite zum Hochladen (Bearbeiten-Seite des Werkzeugs). */
export const UPLOAD_PAGE_URL = 'https://frnkmrz.github.io/open-object-photos/upload/';

/** GitHub-Pages-Adresse eines Repos „konto/name“ (Sonderfall: Repo „konto.github.io“ liegt an der Wurzel). */
export function pagesUrl(publicRepo) {
  const m = /^([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)$/.exec(publicRepo ?? '');
  if (!m) return null;
  const host = `${m[1].toLowerCase()}.github.io`;
  return m[2].toLowerCase() === host ? `https://${host}/` : `https://${host}/${m[2]}/`;
}

/** Link zum Hochladen: Quell-Repo und Rückweg auf diese Seite gleich mitgeben. */
export function uploadLink(sourceRepo, backUrl, base = UPLOAD_PAGE_URL) {
  const q = new URLSearchParams();
  if (sourceRepo) q.set('repo', sourceRepo);
  if (backUrl) q.set('back', backUrl);
  const qs = q.toString();
  return qs ? `${base}?${qs}` : base;
}

/** Liest die Zellen-Indizes, die buildDirectory geschrieben hat. */
export async function readCells(outDir, manifest) {
  const cells = [];
  for (const cell of Object.keys(manifest.cells ?? {})) {
    const index = JSON.parse(await readFile(path.join(outDir, `z${manifest.zoom}`, cell, 'index.json'), 'utf8'));
    cells.push({ cell, photos: index.photos ?? [] });
  }
  return cells;
}

/**
 * @param {object} manifest
 * @param {Array<{cell:string, photos:Array<{id:string, kind:string, lat:number, lon:number, date?:string, w?:number, h?:number}>}>} cells
 * @param {{ uploadUrl?: string }} [o]  Link zum Hochladen (ohne: kein Link)
 */
export function renderIndexPage(manifest, cells, { uploadUrl } = {}) {
  const photos = cells
    .flatMap(({ cell, photos: list }) => list.map((p) => ({ ...p, cell })))
    .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')) || a.id.localeCompare(b.id));
  const counts = {};
  for (const p of photos) counts[p.kind] = (counts[p.kind] ?? 0) + 1;
  const summary = Object.entries(counts)
    .map(([k, n]) => `${n} × ${esc(KIND_LABELS_DE[k] ?? k)}`)
    .join(', ');
  const z = manifest.zoom;
  const legal = legalLinks(manifest);
  const items = photos
    .map((p) => {
      const base = `z${z}/${p.cell}/${p.id}`;
      const label = KIND_LABELS_DE[p.kind] ?? p.kind;
      const map = `https://openfiremap.org/#19/${p.lat}/${p.lon}`;
      return (
        `<li><a href="${esc(base)}.jpg"><img src="${esc(base)}.thumb.webp" alt="${esc(label)}${p.date ? `, ${esc(p.date)}` : ''}" loading="lazy"></a>` +
        `<span>${esc(label)}${p.date ? ` · ${esc(p.date)}` : ''} · <a href="${esc(map)}">Karte</a></span></li>`
      );
    })
    .join('\n');
  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'unsafe-inline'">
<meta name="referrer" content="no-referrer">
<title>${esc(manifest.publisher)}: Objektfotos</title>
<style>
body{font:16px/1.5 system-ui,sans-serif;margin:0 auto;max-width:72rem;padding:1rem;color:#1e293b}
h1{font-size:1.5rem;margin:.5rem 0}
dl{display:grid;grid-template-columns:max-content 1fr;gap:.25rem 1rem;margin:1rem 0}
dt{color:#475569}
ul{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:1rem}
li{display:flex;flex-direction:column;gap:.25rem;font-size:.875rem}
img{width:100%;height:240px;object-fit:cover;background:#e2e8f0;border-radius:4px}
a{color:#1d4ed8}
footer{margin:2rem 0 1rem;padding-top:1rem;border-top:1px solid #cbd5e1;font-size:.875rem;color:#475569}
.upload a{display:inline-block;padding:.5rem 1rem;border-radius:6px;background:#b91c1c;color:#fff;text-decoration:none;font-weight:600}
.upload a:hover{background:#991b1b}
</style>
</head>
<body>
<h1>${esc(manifest.publisher)}: Objektfotos</h1>
<p>Fotos von Hydranten, Ansaugpunkten, Defibrillatoren und Feuerwachen. Gesichter und Kennzeichen sind vor der Veröffentlichung geprüft und gegebenenfalls geschwärzt.</p>
${/^https:\/\//.test(uploadUrl ?? '') ? `<p class="upload"><a href="${esc(uploadUrl)}">Neue Fotos hochladen</a></p>\n` : ''}<dl>
<dt>Fotos</dt><dd>${photos.length}${summary ? ` (${summary})` : ''}</dd>
<dt>Stand</dt><dd>${esc(String(manifest.updated ?? "").replace("T", " ").replace(/:\d\dZ$/, " UTC"))}</dd>
<dt>Lizenz</dt><dd><a href="${/^https:\/\//.test(manifest.licenseUrl ?? '') ? esc(manifest.licenseUrl) : '#'}">${esc(manifest.license)}</a></dd>
<dt>Meldungen</dt><dd>${contactLink(manifest.contact)}${legal ? ` · ${legal}` : ''}</dd>
<dt>Daten</dt><dd><a href="manifest.json">manifest.json</a> · Format <a href="https://github.com/FrnkMrz/open-object-photos">open-object-photos</a></dd>
</dl>
${photos.length ? `<ul>\n${items}\n</ul>` : '<p>Noch keine Fotos veröffentlicht.</p>'}
<footer>${esc(manifest.publisher)} · Gehostet bei GitHub Pages${legal ? ` · ${legal}` : ''}</footer>
</body>
</html>
`;
}
