/**
 * Startseite des öffentlichen Fotoverzeichnisses (index.html): Herausgeber, Lizenz, Stand und alle Fotos als
 * Vorschaubilder. Die Daten selbst bleiben manifest.json und z18/…/index.json. Einziges Skript ist die kleine,
 * verschiebbare Karte in den Popups (assets/map.js mit Leaflet, beides selbst gehostet, siehe map-assets.js): erst
 * beim Öffnen eines Popups lädt der Browser Kacheln von tile.openstreetmap.org. Alles andere geht ohne Skript.
 *
 * Die Fotos stehen in aufklappbaren Gruppen: nach Datum, nach Ort (Ortsnamen aus places.json, siehe places.js) und
 * „am selben Objekt“. Umgeschaltet wird ohne Skript über Optionsfelder und CSS; geschlossene Gruppen und nicht
 * gewählte Ansichten laden keine Vorschaubilder (loading=lazy, nicht angezeigt). Gruppiert wird wie auf der Seite
 * „Meine Fotos“ (redact/grouping.js).
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { isKind } from '../core/constants.js';
import { KIND_LABELS_DE, kindLabelDe, KINDS, OSM_TAGS as OSM_TAG } from '../redact/core.js';
import { firstPath, groupByDate, groupByPlace, groupBySameObject } from '../redact/grouping.js';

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

/** Fotos aller Zellen, neueste zuerst, mit Zelle. */
function allPhotos(cells) {
  return cells
    .flatMap(({ cell, photos: list }) => list.map((p) => ({ ...p, cell })))
    .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')) || a.id.localeCompare(b.id));
}

/** Für die Gruppierung: Fotos über ihre Kennung zuordnen, Position aus dem Zellindex, Ortsnamen je Zelle. */
function groupingInput(photos, places) {
  const lookup = {
    cells: places?.cells && typeof places.cells === 'object' ? places.cells : {},
    files: Object.fromEntries(photos.map((p) => [p.id, { cell: p.cell, lat: p.lat, lon: p.lon }]))
  };
  return { lookup, grouped: photos.map((p) => ({ ...p, sha: p.id, state: 'published' })) };
}

/** Pfade der Kartendateien (writeMapAssets): nur relative, harmlose Pfade. */
function validMapAssets(m) {
  return m && /^map\.js\?v=[0-9a-f]{6,64}$/.test(m.script ?? '') && /^vendor\/leaflet-\d+\.\d+\.\d+\/$/.test(m.leaflet ?? '') && (m.objects === undefined || /^objects\.js\?v=[0-9a-f]{6,64}$/.test(m.objects)) ? m : null;
}

const coord = (p) => [Number(p.lat.toFixed(6)), Number(p.lon.toFixed(6))];

/**
 * Popup mit verschiebbarer Karte (HTML-Attribut popover; die Karte zeichnet assets/map.js beim Öffnen).
 * Ohne Skript bleibt der Hinweis im Kartenfeld stehen, der Link zur großen Karte geht immer.
 */
function mapPopup(id, title, pts, big) {
  const one = pts.length === 1;
  return (
    `<div popover id="${id}" class="mappop"><p><b>${esc(title)}</b></p>` +
    `<div class="lmap" role="region" aria-label="Kartenausschnitt mit ${one ? 'dem Aufnahmeort' : 'den Aufnahmeorten'}" data-points="${esc(JSON.stringify(pts.map(coord)))}"><p class="lmap-msg">Karte wird geladen …</p></div>` +
    `<p><small>${one ? 'Blauer Punkt: Aufnahmeort des Fotos' : 'Blaue Punkte: Aufnahmeorte der Fotos'}. Karte verschieben und zoomen möglich; Kartenkacheln kommen von tile.openstreetmap.org.</small></p>` +
    `<p class="mapact"><a href="${esc(big)}">Große Karte öffnen</a> <button type="button" popovertarget="${id}" popovertargetaction="hide">Schließen</button></p></div>\n`
  );
}

/** Rand um die 100-m-Zelle in Grad (ca. 30 m): ein Objekt knapp neben der Zelle wird noch gefunden. */
const CELL_PAD_DEG = 0.0003;

/**
 * Suchfeld für das Objekt zu einem Foto: die Zelle des Fotos (Kachel der Stufe z) plus kleiner Rand, als "süd,west,nord,ost".
 * Bewusst die Zelle und nie die genaue Fotoposition: Die Abfrage bei OpenStreetMap verrät nur das 100-m-Feld.
 * Gibt null zurück, wenn die Zelle nicht wie "x/y" aussieht.
 */
export function cellBbox(cell, z) {
  const m = /^(\d+)\/(\d+)$/.exec(cell ?? '');
  if (!m || !Number.isInteger(z) || z < 0 || z > 22) return null;
  const n = 2 ** z;
  const lon = (x) => (x / n) * 360 - 180;
  const lat = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  const [x, y] = [Number(m[1]), Number(m[2])];
  const f = (v) => Number(v.toFixed(5));
  return [f(lat(y + 1) - CELL_PAD_DEG), f(lon(x) - CELL_PAD_DEG), f(lat(y) + CELL_PAD_DEG), f(lon(x + 1) + CELL_PAD_DEG)].join(',');
}

/**
 * Link zur Seite „Meine Fotos“ des Werkzeugs, die das Foto gleich zum Verschieben des Aufnahmepunkts öffnet.
 * Aus der Upload-Adresse abgeleitet (gleiche Seite, gleiches Quell-Repo). Ohne gültige Upload-Adresse: null.
 * Die Seite erkennt das Foto an Art, Datum und Position (die Kennung allein reicht dort nicht, siehe manage.js).
 */
export function positionLink(uploadUrl, p) {
  if (!/^https:\/\//.test(uploadUrl ?? '') || !hasPos(p)) return null;
  let u;
  try {
    u = new URL(uploadUrl);
  } catch {
    return null;
  }
  u.pathname = u.pathname.replace(/\/upload\/?$/, '/manage/');
  if (!u.pathname.endsWith('/manage/')) return null;
  u.searchParams.delete('back');
  u.searchParams.set('move', `${p.kind}.${p.id}`);
  if (p.date) u.searchParams.set('date', p.date);
  u.searchParams.set('lat', p.lat.toFixed(6));
  u.searchParams.set('lon', p.lon.toFixed(6));
  return u.toString();
}

/** Link zu „Meine Fotos“, optional mit genau einem Foto zur Auswahl fürs Löschen. */
export function deleteLink(uploadUrl, p = null) {
  if (!/^https:\/\//.test(uploadUrl ?? '')) return null;
  let u;
  try {
    u = new URL(uploadUrl);
  } catch {
    return null;
  }
  u.pathname = u.pathname.replace(/\/upload\/?$/, '/manage/');
  if (!u.pathname.endsWith('/manage/')) return null;
  u.searchParams.delete('back');
  u.searchParams.delete('move');
  if (p) {
    if (!/^[a-z_]+$/.test(p.kind ?? '') || !/^[0-9a-f]{16}$/.test(p.id ?? '')) return null;
    u.searchParams.set('delete', `${p.kind}.${p.id}`);
    if (p.date) u.searchParams.set('date', p.date);
    if (hasPos(p)) {
      u.searchParams.set('lat', p.lat.toFixed(6));
      u.searchParams.set('lon', p.lon.toFixed(6));
    }
  } else {
    u.searchParams.delete('delete');
    u.searchParams.delete('date');
    u.searchParams.delete('lat');
    u.searchParams.delete('lon');
  }
  return u.toString();
}

const hasPos = (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon);

/** Kartenlink bzw. Popup mit Karte für eine Gruppe mit Position (ohne Kartendateien: nur der Link). */
function mapControl(g, n, withMap) {
  const big = `https://openfiremap.org/#19/${g.pos.lat.toFixed(5)}/${g.pos.lon.toFixed(5)}`;
  const pts = (g.items ?? []).filter(hasPos);
  if (!withMap || !pts.length) return { button: ` <a href="${esc(big)}">Karte</a>`, popup: '' };
  const id = `map-${n}`;
  return {
    button: ` <button type="button" class="mapbtn" popovertarget="${id}">Karte</button>`,
    popup: mapPopup(id, g.label, pts, big)
  };
}

const fotos = (n) => `${n} ${n === 1 ? 'Foto' : 'Fotos'}`;
const itemsOf = (g) => g.items ?? g.children.flatMap(itemsOf);

/**
 * Anzahl einer Gruppe: einmal für „alle Arten“ und je Art; CSS zeigt die zur gewählten Art passende (Art-Filter
 * ohne Skript). Fehlt eine Art in der Gruppe, blendet CSS die ganze Gruppe aus (:has).
 */
function countHtml(items) {
  const by = {};
  for (const p of items) by[p.kind] = (by[p.kind] ?? 0) + 1;
  return `<small class="n n-all">${fotos(items.length)}</small>` + Object.entries(by).map(([k, n]) => `<small class="n n-${k}">${fotos(n)}</small>`).join('');
}

/** Gruppen als verschachtelte <details>; aufgeklappt ist der erste Pfad (z. B. neuester Tag). */
function renderGroups(groups, itemHtml, withMap) {
  const open = new Set(firstPath(groups));
  let n = 0;
  const one = (g, depth) => {
    const m = g.pos ? mapControl(g, ++n, withMap) : { button: '', popup: '' };
    return (
    `<details class="g d${Math.min(depth, 2)}"${open.has(g.id) ? ' open' : ''}><summary><b>${esc(g.label)}</b> ${countHtml(itemsOf(g))}` +
    m.button +
    `</summary>\n` + m.popup +
    (g.children ? g.children.map((c) => one(c, depth + 1)).join('\n') : `<ul>\n${g.items.map(itemHtml).join('\n')}\n</ul>`) +
    `\n</details>`
    );
  };
  return groups.map((g) => one(g, 0)).join('\n');
}

/**
 * @param {object} manifest
 * @param {Array<{cell:string, photos:Array<{id:string, kind:string, lat:number, lon:number, date?:string, w?:number, h?:number}>}>} cells
 * @param {{ uploadUrl?: string, places?: { cells?: object }, mapAssets?: { script: string, leaflet: string } }} [o]
 *   uploadUrl: Link zum Hochladen (ohne: kein Link); places: Inhalt von places.json (ohne oder leer: keine Ansicht
 *   „Nach Ort“); mapAssets: Kartendateien (writeMapAssets), ohne: nur Links zur großen Karte, kein Skript
 */
export function renderIndexPage(manifest, cells, { uploadUrl, places, mapAssets } = {}) {
  const assets = validMapAssets(mapAssets);
  const photos = allPhotos(cells);
  const labelOf = (k) => kindLabelDe(k, manifest.kinds);
  const counts = {};
  for (const p of photos) counts[p.kind] = (counts[p.kind] ?? 0) + 1;
  // Reihenfolge: Feuerwehr-Arten wie im Format, dann die übrigen nach Name; Klassen-/id-Namen nur mit isKind()
  const others = Object.keys(counts).filter((k) => !KINDS.includes(k) && isKind(k)).sort((a, b) => labelOf(a).localeCompare(labelOf(b), 'de'));
  const kinds = [...Object.keys(KIND_LABELS_DE).filter((k) => counts[k]), ...others];
  const intro = others.length
    ? 'Fotos, zugeordnet über ihre Position.'
    : 'Fotos von Hydranten, Ansaugpunkten, Zisternen, Defibrillatoren und Feuerwachen.';
  const summary = Object.entries(counts)
    .map(([k, n]) => `${n} × ${esc(labelOf(k))}`)
    .join(', ');
  const z = manifest.zoom;
  const legal = legalLinks(manifest);
  // Popups je Foto nur einmal (das Foto steht in mehreren Ansichten, die id muss eindeutig sein)
  const photoPopups = new Map();
  const item = (p) => {
    const base = `z${z}/${p.cell}/${p.id}`;
    const label = labelOf(p.kind);
    const title = `${label}${p.date ? ` · ${p.date}` : ''}`;
    const alt = `${esc(label)}${p.date ? `, ${esc(p.date)}` : ''}`;
    const map = `https://openfiremap.org/#19/${p.lat}/${p.lon}`;
    const safeId = /^[0-9a-f]{16}$/.test(p.id);
    // Mit Kartendateien steht die Karte im Fotofenster neben dem Foto: unter dem Vorschaubild dann kein eigener
    // „Karte“-Knopf mehr. Ohne Kartendateien (oder ohne Fotofenster) bleibt der Link zur großen Karte.
    const link = `<a href="${esc(map)}">Karte</a>`;
    const mapBeside = Boolean(assets && hasPos(p) && safeId);
    // Großes Foto im Fenster auf der Seite (HTML popover, ohne Skript): die Seite bleibt offen, Schließen oder
    // Escape führt zurück. Das Bild lädt erst beim Öffnen (loading=lazy in einem verborgenen Fenster).
    let thumb = `<a href="${esc(base)}.jpg"><img src="${esc(base)}.thumb.webp" alt="${alt}" loading="lazy"></a>`;
    if (safeId) {
      const id = `ph-${p.id}`;
      if (!photoPopups.has(id)) {
        const img = `<img src="${esc(base)}.jpg" alt="${alt}" loading="lazy">`;
        // Mit Kartendateien steht die Karte gleich neben dem Foto (kein extra Knopf): blauer Punkt = Aufnahmeort,
        // roter Punkt = das Objekt aus OpenStreetMap (assets/map.js holt es beim Öffnen, nicht verschiebbar).
        const side =
          assets && hasPos(p)
            ? (() => {
                const tag = OSM_TAG[p.kind];
                const bbox = tag && assets.objects ? cellBbox(p.cell, z) : null;
                const attrs = `data-points="${esc(JSON.stringify([coord(p)]))}"` + (bbox ? ` data-osm-tag="${esc(tag.join('='))}" data-bbox="${esc(bbox)}"` : '');
                return (
                  `<div class="phside"><div class="lmap phmap" role="region" aria-label="Kartenausschnitt mit dem Aufnahmeort" ${attrs}><p class="lmap-msg">Karte wird geladen …</p></div>` +
                  `<p class="phlegend"><small><span class="dot dot-cam"></span> Aufnahmeort des Fotos${bbox ? ` · <span class="dot dot-obj"></span> ${esc(labelOf(p.kind))} laut OpenStreetMap` : ''}. ` +
                  `Karte verschiebbar. Kacheln von tile.openstreetmap.org${bbox ? ', Objekt aus den Kacheln von pipeline.openfiremap.org (geladen wird nur das Feld um das Foto)' : ''}.</small></p></div>`
                );
              })()
            : '';
        // „Meine Fotos“ kennt bisher nur die Feuerwehr-Arten: für andere keine Links, die dort ins Leere führen
        const managed = KINDS.includes(p.kind);
        const fix = managed ? positionLink(uploadUrl, p) : null;
        const remove = managed ? deleteLink(uploadUrl, p) : null;
        photoPopups.set(
          id,
          `<div popover id="${id}" class="photopop"><p><b>${esc(title)}</b></p>` +
            // Blättern: nur mit Skript sichtbar (assets/map.js), Reihenfolge wie in der gerade gezeigten Liste
            (assets
              ? `<p class="photonav"><button type="button" data-step="-1" aria-label="Vorheriges Foto">‹ Vorheriges</button>` +
                `<span class="photopos" aria-live="polite"></span><button type="button" data-step="1" aria-label="Nächstes Foto">Nächstes ›</button></p>`
              : '') +
            (side ? `<div class="phwrap">${img}${side}</div>` : img) +
            `<p class="mapact"><span>${side ? `<a href="${esc(map)}">Große Karte</a>` : link}${fix ? ` · <a href="${esc(fix)}" target="_blank" rel="noopener"${side ? ' data-move' : ''}>Position korrigieren</a>` : ''}${remove ? ` · <a class="delete-link" href="${esc(remove)}" target="_blank" rel="noopener" title="Öffnet „Meine Fotos“ mit diesem Foto vorausgewählt">Foto löschen</a>` : ''} · <a href="${esc(base)}.jpg" target="_blank" rel="noopener">Original in neuem Tab</a></span> ` +
            `<button type="button" popovertarget="${id}" popovertargetaction="hide">Schließen</button></p></div>\n`
        );
      }
      thumb = `<button type="button" class="thumb" popovertarget="${id}" aria-label="Foto groß anzeigen: ${alt}"><img src="${esc(base)}.thumb.webp" alt="${alt}" loading="lazy"></button>`;
    }
    return `<li class="p k-${p.kind}">${thumb}<span>${esc(title)}${mapBeside ? '' : ` · ${link}`}</span></li>`;
  };
  const { lookup, grouped } = groupingInput(photos, places);
  const views = [
    ['date', 'Nach Datum', groupByDate(grouped)],
    ...(Object.keys(lookup.cells).length ? [['place', 'Nach Ort', groupByPlace(grouped, lookup)]] : []),
    ['object', 'Am selben Objekt', groupBySameObject(grouped, lookup, undefined, manifest.kinds)],
    ['all', 'Alle', null]
  ];
  const switcher =
    // Optionsfelder direkt vor den Ansichten (Geschwister, für den Selektor „:checked ~ Ansicht“)
    `<p class="views-title">Ordnen:</p>\n` +
    views.map(([k, label], i) => `<input class="vr" type="radio" name="view" id="v-${k}"${i === 0 ? ' checked' : ''}><label class="vl" for="v-${k}">${label}</label>`).join('') +
    `\n` +
    // Art-Filter: nur Arten, die es gibt, mit Anzahl; ebenfalls Geschwister der Ansichten
    (kinds.length > 1
      ? `<p class="views-title">Art:</p>\n` +
        [['all', `Alle (${photos.length})`], ...kinds.map((k) => [k, `${labelOf(k)} (${counts[k]})`])]
          .map(([k, label], i) => `<input class="vr" type="radio" name="kind" id="k-${k}"${i === 0 ? ' checked' : ''}><label class="vl" for="k-${k}">${esc(label)}</label>`)
          .join('') +
        `\n`
      : '') +
    views.map(([k, , groups]) => `<section class="view v-${k}">\n${groups ? renderGroups(groups, item, !!assets) : `<ul>\n${photos.map(item).join('\n')}\n</ul>`}\n</section>`).join('\n');
  const viewCss = views.map(([k]) => `#v-${k}:checked~.v-${k}`).join(',');
  // Art-Filter: Fotos anderer Arten ausblenden, Gruppen ohne Foto dieser Art auch, passende Anzahl zeigen
  const kindCss = kinds
    .map(
      (k) =>
        `#k-${k}:checked~.view li.p:not(.k-${k}),#k-${k}:checked~.view details.g:not(:has(li.k-${k})){display:none}\n` +
        `#k-${k}:checked~.view .n-${k}{display:inline}`
    )
    .join('\n');
  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="base-uri 'none'; form-action 'none'; ${assets ? "default-src 'none'; script-src 'self'; img-src 'self' https://tile.openstreetmap.org data:; connect-src https://pipeline.openfiremap.org; style-src 'self' 'unsafe-inline'" : "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'"}">
<meta name="referrer" content="no-referrer">
<title>${esc(manifest.publisher)}: Objektfotos</title>
<style>
body{font:16px/1.5 system-ui,sans-serif;margin:0 auto;max-width:72rem;padding:1rem;color:#1e293b}
h1{font-size:1.5rem;margin:.5rem 0}
dl{display:grid;grid-template-columns:max-content 1fr;gap:.25rem 1rem;margin:1rem 0}
dt{color:#475569}
ul{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:1rem}
li{display:flex;flex-direction:column;gap:.25rem;font-size:.875rem}
.p img{width:100%;height:240px;object-fit:cover;background:#e2e8f0;border-radius:4px;display:block}
a{color:#1d4ed8}
footer{margin:2rem 0 1rem;padding-top:1rem;border-top:1px solid #cbd5e1;font-size:.875rem;color:#475569}
.upload a{display:inline-block;padding:.5rem 1rem;border-radius:6px;background:#b91c1c;color:#fff;text-decoration:none;font-weight:600}
.upload a:hover{background:#991b1b}
.views-title{margin:1.5rem 0 .5rem;font-weight:600}
.vr{position:absolute;opacity:0;pointer-events:none}
.vl{display:inline-block;margin:0 .5rem .5rem 0;padding:.4rem .8rem;border:1px solid #94a3b8;border-radius:6px;cursor:pointer;font-weight:600}
.vr:checked+.vl{background:#b91c1c;border-color:#b91c1c;color:#fff}
.vr:focus-visible+.vl{outline:2px solid #1d4ed8;outline-offset:2px}
.view{display:none}
${viewCss}{display:block}
.n{display:none;color:#475569;margin-left:.5rem}
#k-all:checked~.view .n-all${kinds.length > 1 ? '' : ',.view .n-all'}{display:inline}
${kindCss}
details.g{border:1px solid #cbd5e1;border-radius:6px;margin:.5rem 0;padding:0 .75rem}
details.g details.g{margin-left:.25rem}
details.g summary{cursor:pointer;padding:.5rem 0}
details.g>ul{margin:.25rem 0 .75rem}
.p .mapbtn{margin-left:0;padding:0 .5rem}
.mapbtn{margin-left:.5rem;font:inherit;font-size:.875rem;padding:.1rem .6rem;border:1px solid #94a3b8;border-radius:6px;background:#fff;color:#1d4ed8;cursor:pointer}
.mappop{border:1px solid #94a3b8;border-radius:8px;padding:1rem;max-width:min(520px,calc(100vw - 2rem));box-shadow:0 10px 30px #0004}
.mappop::backdrop{background:#0f172a66}
.lmap{width:480px;max-width:100%;height:320px;border-radius:4px;background:#e2e8f0;display:flex;align-items:center;justify-content:center}
.lmap.ready{display:block}
.lmap-msg{color:#475569}
.mappop p{margin:.5rem 0}
.mapact{display:flex;justify-content:space-between;align-items:center;gap:1rem}
.thumb{display:block;padding:0;border:0;background:none;cursor:zoom-in;border-radius:4px}
.thumb:focus-visible{outline:2px solid #1d4ed8;outline-offset:2px}
.photopop{border:1px solid #94a3b8;border-radius:8px;padding:1rem;max-width:min(1100px,calc(100vw - 2rem));box-shadow:0 10px 30px #0004}
.photopop::backdrop{background:#0f172acc}
.photonav{display:none;justify-content:space-between;align-items:center;gap:1rem}
.js .photonav{display:flex}
.photonav button{font:inherit;padding:.35rem .8rem;border:1px solid #94a3b8;border-radius:6px;background:#fff;cursor:pointer}
.photonav button:disabled{opacity:.4;cursor:default}
.photopos{color:#475569;font-size:.875rem}
.photopop img{display:block;max-width:100%;max-height:calc(100vh - 13rem);touch-action:pan-y pinch-zoom;width:auto;height:auto;margin:0 auto;border-radius:4px}
.photopop p{margin:.5rem 0}
.phwrap{display:flex;gap:1rem;align-items:flex-start}
.phwrap>img{flex:1 1 0;min-width:0}
.phside{flex:0 0 min(420px,42%)}
.xhair{cursor:grab}
.xhair::before,.xhair::after{content:'';position:absolute;background:#2563eb;box-shadow:0 0 0 1.5px #fff}
.xhair::before{left:21px;top:0;width:2px;height:44px}
.xhair::after{top:21px;left:0;height:2px;width:44px}
.xhair span{position:absolute;left:14px;top:14px;width:12px;height:12px;border:2px solid #2563eb;border-radius:50%;box-shadow:0 0 0 1.5px #fff}
.movebar{margin:.5rem 0;padding:.5rem .75rem;border:1px solid #93c5fd;border-radius:6px;background:#eff6ff}
.movebar p{margin:.25rem 0}
.movebar .row{display:flex;gap:.5rem;flex-wrap:wrap}
.movebar button{font:inherit;padding:.35rem .8rem;border:1px solid #94a3b8;border-radius:6px;background:#fff;cursor:pointer}
.movebar button.go{background:#1d4ed8;border-color:#1d4ed8;color:#fff}
.movebar button:disabled{opacity:.45;cursor:default}
.phmap{width:100%;height:min(420px,calc(100vh - 16rem))}
.phlegend{margin:.4rem 0 0}
.dot{display:inline-block;width:.8em;height:.8em;border-radius:50%;border:2px solid #fff;box-shadow:0 0 0 1px #64748b;vertical-align:-.1em}
.dot-cam{background:#2563eb}
.dot-obj{background:#dc2626}
@media (max-width:760px){.phwrap{flex-direction:column}.phside{flex:none;width:100%}}
.mapact button{font:inherit;padding:.35rem .8rem;border:1px solid #94a3b8;border-radius:6px;background:#fff;cursor:pointer}
.mapact .delete-link{color:#b91c1c;font-weight:600}
</style>
</head>
<body>
<h1>${esc(manifest.publisher)}: Objektfotos</h1>
<p>${intro} Gesichter und Kennzeichen sind vor der Veröffentlichung geprüft und gegebenenfalls geschwärzt.</p>
${/^https:\/\//.test(uploadUrl ?? '') ? `<p class="upload"><a href="${esc(uploadUrl)}">Neue Fotos hochladen</a>${deleteLink(uploadUrl) ? ` · <a href="${esc(deleteLink(uploadUrl))}">Fotos verwalten und löschen</a>` : ''}</p>\n` : ''}<dl>
<dt>Fotos</dt><dd>${photos.length}${summary ? ` (${summary})` : ''}</dd>
<dt>Stand</dt><dd>${esc(String(manifest.updated ?? "").replace("T", " ").replace(/:\d\dZ$/, " UTC"))}</dd>
<dt>Lizenz</dt><dd><a href="${/^https:\/\//.test(manifest.licenseUrl ?? '') ? esc(manifest.licenseUrl) : '#'}">${esc(manifest.license)}</a></dd>
<dt>Meldungen</dt><dd>${contactLink(manifest.contact)}${legal ? ` · ${legal}` : ''}</dd>
<dt>Daten</dt><dd><a href="manifest.json">manifest.json</a> · Format <a href="https://github.com/FrnkMrz/open-object-photos">open-object-photos</a></dd>
</dl>
${photos.length ? switcher : '<p>Noch keine Fotos veröffentlicht.</p>'}
${[...photoPopups.values()].join('')}<footer>${esc(manifest.publisher)} · Gehostet bei GitHub Pages${legal ? ` · ${legal}` : ''}</footer>
${assets && photos.length ? `<script src="${esc(assets.script)}" data-leaflet="${esc(assets.leaflet)}"${assets.objects ? ` data-objects="${esc(assets.objects)}"` : ''}></script>\n` : ''}
</body>
</html>
`;
}
