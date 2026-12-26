/**
 * Ortsnamen für die Seite „Meine Fotos“ (places.json im öffentlichen Verzeichnis).
 *
 * Für jede Zelle (z18, rund 100 m) mit veröffentlichten Fotos fragt der Job Nominatim (OpenStreetMap) an der
 * Zellmitte, nicht an der Fotoposition, zweimal: Gemeinde-Ebene (zoom=10, liefert die Verwaltungsgrenze der
 * Gemeinde) und Adresse (zoom=16, liefert Dorf bzw. Stadtteil). Die Adresse allein reicht nicht: Nominatim
 * baut sie aus dem nächstgelegenen Ortspunkt, in Bayern fehlt dann oft die Gemeinde (Rollhofen ohne
 * Neunkirchen am Sand) oder ein Nachbarort wird zur Gemeinde (Neunkirchen am Sand „in“ Schnaittach). Ergebnisse bleiben in
 * places.json stehen und werden beim nächsten Lauf übernommen (Cache): Nominatim sieht jede Zelle nur einmal.
 * Höchstens eine Anfrage pro Sekunde und höchstens maxLookups Zellen je Lauf (Nutzungsregeln von Nominatim);
 * der Rest folgt beim nächsten Lauf. Ein Fehler hier bricht das Veröffentlichen nie ab.
 *
 * Von Hand gewählte Orte (orte.json im Quell-Repo, siehe core/place-overrides.js) gehen vor; ihre Zellen stehen in manual
 * und werden nicht als Cache übernommen: Fällt eine Wahl weg, fragt der nächste Lauf wieder Nominatim.
 *
 * files ordnet jedem veröffentlichten Foto über seine Git-Blob-Kennung (gleich im Quell-Repo, weil die
 * veröffentlichte Datei die unveränderte Quelldatei ist) Zelle und Position zu. Die Seite „Meine Fotos“ kennt
 * aus der Dateiliste des Quell-Repos genau diese Kennung und muss so kein Foto laden, um es einzuordnen.
 * Alles darin steht ohnehin schon öffentlich im Verzeichnis (Positionen in den Zell-Dateien).
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { CELL_ZOOM } from '../core/constants.js';
import { OVERRIDES_FILE, parseOverrides } from '../core/place-overrides.js';
import { cellBounds, cellKey, cellOf, parseCellKey } from '../core/geo.js';

export const PLACES_FORMAT = 'open-object-photos-places/1';
export const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/reverse';
// Allgemeine Kennung ohne Personenbezug (Nominatim verlangt eine aussagekräftige)
export const USER_AGENT = 'open-object-photos-publish/1 (+https://github.com/FrnkMrz/open-object-photos)';
const LOOKUP_INTERVAL_MS = 1100;
const LOOKUP_TIMEOUT_MS = 15000;
const MAX_TEXT = 120;
// Abfrageweise; ältere Cache-Einträge (anderes Verfahren) werden neu ermittelt
export const PLACES_METHOD = 2;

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
 * Nominatim → { cc, country, region, municipality, locality } (leere Felder fehlen).
 * municipalityName: Name aus der Gemeinde-Abfrage (zoom=10); fehlt er, gilt wie bisher die Adresse.
 * Ortsteil: Dorf vor Stadtteil vor Weiler (Rollhofen statt des Weilers Wolfshöhe), wenn anders als die Gemeinde.
 * Ohne Gemeinde-Abfrage (Ausweg) ist das Verhalten wie vorher: Stadt/Markt/Dorf aus der Adresse.
 */
export function placeFromAddress(address, municipalityName = '') {
  const a = address && typeof address === 'object' ? address : {};
  const municipality = [municipalityName, a.municipality, a.city, a.town, a.village, a.hamlet].map(text).find(Boolean) ?? '';
  // Nur Dorf, Stadtteil oder Weiler (kein Markt, keine Stadt: das wäre eine Nachbargemeinde). Liegt die Zelle
  // im Hauptort selbst (Dorf = Gemeinde), gibt es keinen Ortsteil, auch wenn ein Weiler näher ist.
  const first = [a.village, a.suburb, a.quarter, a.hamlet].map(text).find(Boolean) ?? '';
  const locality = first !== municipality ? first : '';
  const out = {
    cc: /^[a-z]{2}$/i.test(a.country_code ?? '') ? a.country_code.toLowerCase() : '',
    country: text(a.country),
    region: text(a.state) || text(a.region),
    municipality,
    locality
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v));
}

async function nominatim({ lat, lon, zoom, fetch }) {
  const url = `${NOMINATIM_URL}?format=jsonv2&lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}&zoom=${zoom}&addressdetails=1&layer=address&accept-language=de`;
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
  const data = await res.json();
  if (data?.error) throw new Error(`Nominatim: ${text(data.error)}`);
  return data;
}

/**
 * Ort einer Position: zwei Abfragen (Gemeinde, Adresse), dazwischen wait (Nutzungsregeln); wirft bei Fehlern.
 * Die Gemeinde zählt nur, wenn Nominatim eine Verwaltungsgrenze liefert (sonst ein beliebiger Ortspunkt).
 */
export async function reverseGeocode({ lat, lon, fetch = globalThis.fetch, wait = async () => {} }) {
  const admin = await nominatim({ lat, lon, zoom: 10, fetch });
  await wait();
  const detail = await nominatim({ lat, lon, zoom: 16, fetch });
  const name = admin?.category === 'boundary' || admin?.type === 'administrative' ? text(admin.name) : '';
  // Aus der Gemeinde-Abfrage nur Land und Bundesland: Dorf/Weiler/Stadtteil dort sind grob (nächster Ortspunkt)
  // und dürften den genauen Ortsteil der Adresse nicht überdecken.
  const coarse = admin?.address ?? {};
  const wide = Object.fromEntries(['country', 'country_code', 'state', 'region'].filter((k) => coarse[k] !== undefined).map((k) => [k, coarse[k]]));
  return placeFromAddress({ ...wide, ...(detail?.address ?? {}) }, name);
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
    if (data.method !== PLACES_METHOD) {
      log('Ortsnamen: vorherige places.json mit älterem Verfahren, frage neu');
      return {};
    }
    const manual = new Set(Array.isArray(data.manual) ? data.manual : []);
    return Object.fromEntries(Object.entries(data.cells).filter(([k, v]) => !manual.has(k) && parseCellKey(k) && v && typeof v === 'object').map(([k, v]) => [k, placeFromCache(v)]));
  } catch (e) {
    log(`Ortsnamen: vorherige places.json nicht gelesen (${e.message}), frage neu`);
    return {};
  }
}

const placeFromCache = (v) =>
  Object.fromEntries(['cc', 'country', 'region', 'municipality', 'locality'].map((k) => [k, text(v[k])]).filter(([, x]) => x));

/** Von Hand gewählte Orte aus dem Quell-Repo; ohne Datei leer, bei kaputter Datei leer mit Warnung. */
export async function loadOverrides({ sourceDir, log = () => {} }) {
  try {
    return parseOverrides(await readFile(path.join(sourceDir, OVERRIDES_FILE), 'utf8'));
  } catch (e) {
    if (e.code !== 'ENOENT') log(`::warning::Von Hand gewählte Orte nicht übernommen (${e.message})`);
    return {};
  }
}

/**
 * Baut places.json.
 * @param {{ published:Array<{rel,kind,lat,lon,bytes}>, previous?:Record<string,object>, overrides?:Record<string,object>, fetch?:typeof fetch,
 *   sleep?:(ms:number)=>Promise<void>, maxLookups?:number, log?:(m:string)=>void, now?:Date }} o
 */
export async function buildPlaces({ published, previous = {}, overrides = {}, fetch = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), maxLookups = 100, log = () => {}, now = new Date() }) {
  const files = {};
  const keys = new Set();
  for (const p of published) {
    const cell = cellKey(cellOf(p.lat, p.lon, CELL_ZOOM));
    keys.add(cell);
    files[gitBlobSha(p.bytes)] = { cell, kind: p.kind, lat: p.lat, lon: p.lon, ...(p.object ? { object: { lat: p.object.lat, lon: p.object.lon } } : {}) };
  }
  const cells = {};
  const todo = [];
  const manual = [];
  for (const k of [...keys].sort()) {
    if (Object.hasOwn(overrides, k)) {
      cells[k] = overrides[k];
      manual.push(k);
    } else if (previous[k] && Object.keys(previous[k]).length) cells[k] = previous[k];
    else todo.push(k);
  }
  let asked = 0;
  let failed = 0;
  for (const k of todo) {
    if (asked >= maxLookups) break;
    if (asked) await sleep(LOOKUP_INTERVAL_MS);
    asked++;
    try {
      const place = await reverseGeocode({ ...cellCenter(k), fetch, wait: () => sleep(LOOKUP_INTERVAL_MS) });
      if (Object.keys(place).length) cells[k] = place;
    } catch (e) {
      failed++;
      log(`Ortsnamen: Zelle ${k} nicht ermittelt (${e.message})`);
      // Bei gesperrtem Zugang oder Überlast nicht weiter anfragen
      if (/HTTP (403|429)/.test(e.message)) break;
    }
  }
  const open = todo.length - (asked - failed);
  log(`Ortsnamen: ${keys.size} Zelle(n), ${keys.size - todo.length - manual.length} aus dem Cache, ${manual.length} von Hand gewählt, ${asked - failed} neu ermittelt${open > 0 ? `, ${open} offen (nächster Lauf)` : ''}`);
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
  return {
    format: PLACES_FORMAT,
    method: PLACES_METHOD,
    updated: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    attribution: 'Ortsnamen: Nominatim, Daten © OpenStreetMap-Mitwirkende (ODbL)',
    cells: sorted(cells),
    ...(manual.length ? { manual } : {}),
    files: sorted(files)
  };
}
