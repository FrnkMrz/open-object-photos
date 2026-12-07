/**
 * Ortsnamen für die Seite „Meine Fotos“ (places.json im öffentlichen Verzeichnis).
 *
 * Für jede Zelle (z18, rund 100 m) mit veröffentlichten Fotos fragt der Job einmal Nominatim (OpenStreetMap)
 * nach Land, Gemeinde und Ortsteil, an der Zellmitte, nicht an der Fotoposition. Ergebnisse bleiben in
 * places.json stehen und werden beim nächsten Lauf übernommen (Cache): Nominatim sieht jede Zelle nur einmal.
 * Höchstens eine Anfrage pro Sekunde und höchstens maxLookups je Lauf (Nutzungsregeln von Nominatim);
 * der Rest folgt beim nächsten Lauf. Ein Fehler hier bricht das Veröffentlichen nie ab.
 *
 * files ordnet jedem veröffentlichten Foto über seine Git-Blob-Kennung (gleich im Quell-Repo, weil die
 * veröffentlichte Datei die unveränderte Quelldatei ist) Zelle und Position zu. Die Seite „Meine Fotos“ kennt
 * aus der Dateiliste des Quell-Repos genau diese Kennung und muss so kein Foto laden, um es einzuordnen.
 * Alles darin steht ohnehin schon öffentlich im Verzeichnis (Positionen in den Zell-Dateien).
 */
import { createHash } from 'node:crypto';
import { CELL_ZOOM } from '../core/constants.js';
import { cellBounds, cellKey, cellOf, parseCellKey } from '../core/geo.js';

export const PLACES_FORMAT = 'open-object-photos-places/1';
export const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/reverse';
// Allgemeine Kennung ohne Personenbezug (Nominatim verlangt eine aussagekräftige)
export const USER_AGENT = 'open-object-photos-publish/1 (+https://github.com/FrnkMrz/open-object-photos)';
const LOOKUP_INTERVAL_MS = 1100;
const LOOKUP_TIMEOUT_MS = 15000;
const MAX_TEXT = 120;

/** Git-Blob-Kennung einer Datei (wie `git hash-object`). */
export function gitBlobSha(bytes) {
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}

/** Mittelpunkt einer Zelle "x/y". */
export function cellCenter(key) {
  const b = cellBounds(parseCellKey(key), CELL_ZOOM);
  return { lat: (b.north + b.south) / 2, lon: (b.west + b.east) / 2 };
}

const text = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_TEXT) : '');

/**
 * Nominatim-Adresse → { cc, country, region, municipality, locality } (leere Felder fehlen).
 * Gemeinde: municipality, sonst Stadt/Markt/Dorf. Ortsteil: Dorf/Weiler/Stadtteil, wenn anders als die Gemeinde.
 */
export function placeFromAddress(address) {
  const a = address && typeof address === 'object' ? address : {};
  const municipality = [a.municipality, a.city, a.town, a.village, a.hamlet].map(text).find(Boolean) ?? '';
  const locality = [a.village, a.hamlet, a.suburb, a.quarter, a.neighbourhood, a.town, a.city].map(text).find((v) => v && v !== municipality) ?? '';
  const out = {
    cc: /^[a-z]{2}$/i.test(a.country_code ?? '') ? a.country_code.toLowerCase() : '',
    country: text(a.country),
    region: text(a.state) || text(a.region),
    municipality,
    locality
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v));
}

/** Eine Abfrage an Nominatim; wirft bei Fehlern. */
export async function reverseGeocode({ lat, lon, fetch = globalThis.fetch }) {
  const url = `${NOMINATIM_URL}?format=jsonv2&lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}&zoom=16&addressdetails=1&layer=address&accept-language=de`;
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
  const data = await res.json();
  if (data?.error) throw new Error(`Nominatim: ${text(data.error)}`);
  return placeFromAddress(data?.address);
}

/** Vorherige places.json (Cache); bei jedem Problem ein leerer Cache. */
export async function loadPreviousPlaces({ publicRepo, fetch = globalThis.fetch, log = () => {} }) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(publicRepo ?? '')) return {};
  try {
    const res = await fetch(`https://raw.githubusercontent.com/${publicRepo}/main/places.json`, { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) });
    if (res.status === 404) return {};
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data?.format !== PLACES_FORMAT || !data.cells || typeof data.cells !== 'object') return {};
    return Object.fromEntries(Object.entries(data.cells).filter(([k, v]) => parseCellKey(k) && v && typeof v === 'object').map(([k, v]) => [k, placeFromCache(v)]));
  } catch (e) {
    log(`Ortsnamen: vorherige places.json nicht gelesen (${e.message}), frage neu`);
    return {};
  }
}

const placeFromCache = (v) =>
  Object.fromEntries(['cc', 'country', 'region', 'municipality', 'locality'].map((k) => [k, text(v[k])]).filter(([, x]) => x));

/**
 * Baut places.json.
 * @param {{ published:Array<{rel,kind,lat,lon,bytes}>, previous?:Record<string,object>, fetch?:typeof fetch,
 *   sleep?:(ms:number)=>Promise<void>, maxLookups?:number, log?:(m:string)=>void, now?:Date }} o
 */
export async function buildPlaces({ published, previous = {}, fetch = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), maxLookups = 150, log = () => {}, now = new Date() }) {
  const files = {};
  const keys = new Set();
  for (const p of published) {
    const cell = cellKey(cellOf(p.lat, p.lon, CELL_ZOOM));
    keys.add(cell);
    files[gitBlobSha(p.bytes)] = { cell, kind: p.kind, lat: p.lat, lon: p.lon };
  }
  const cells = {};
  const todo = [];
  for (const k of [...keys].sort()) {
    if (previous[k] && Object.keys(previous[k]).length) cells[k] = previous[k];
    else todo.push(k);
  }
  let asked = 0;
  let failed = 0;
  for (const k of todo) {
    if (asked >= maxLookups) break;
    if (asked) await sleep(LOOKUP_INTERVAL_MS);
    asked++;
    try {
      const place = await reverseGeocode({ ...cellCenter(k), fetch });
      if (Object.keys(place).length) cells[k] = place;
    } catch (e) {
      failed++;
      log(`Ortsnamen: Zelle ${k} nicht ermittelt (${e.message})`);
      // Bei gesperrtem Zugang oder Überlast nicht weiter anfragen
      if (/HTTP (403|429)/.test(e.message)) break;
    }
  }
  const open = todo.length - (asked - failed);
  log(`Ortsnamen: ${keys.size} Zelle(n), ${keys.size - todo.length} aus dem Cache, ${asked - failed} neu ermittelt${open > 0 ? `, ${open} offen (nächster Lauf)` : ''}`);
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
  return {
    format: PLACES_FORMAT,
    updated: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    attribution: 'Ortsnamen: Nominatim, Daten © OpenStreetMap-Mitwirkende (ODbL)',
    cells: sorted(cells),
    files: sorted(files)
  };
}
