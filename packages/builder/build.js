/**
 * Builder: freigegebene Fotos → statisches Verzeichnis.
 *
 * Quelle:
 *   <quelle>/publisher.json                Angaben der veröffentlichenden Stelle
 *   <quelle>/photos/<art>/<name>.jpg       Fotos, Art = KINDS, photo oder eigene Art aus publisher.json
 *
 * Ziel (wird vollständig neu geschrieben):
 *   <ziel>/manifest.json
 *   <ziel>/z18/<x>/<y>/index.json
 *   <ziel>/z18/<x>/<y>/<id>.jpg            Original, unverändert (GPS bleibt)
 *   <ziel>/z18/<x>/<y>/<id>.thumb.webp     Vorschau ohne Metadaten
 *
 * Jedes Foto muss die Metadaten-Regeln erfüllen (checkPhotoMetadata). Ein einziger Fehler bricht
 * den ganzen Lauf ab, damit nie ein Teilbestand mit unsauberen Fotos veröffentlicht wird.
 * Doppelte Fotos (duplicates.js) sind kein Fehler: Das zuerst eingereichte wird veröffentlicht, die späteren
 * nicht; das Ergebnis nennt sie (duplicates), damit sie im Quell-Repo gelöscht werden.
 */
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {
  CELL_ZOOM,
  FORMAT,
  GENERAL_KIND,
  isKind,
  KINDS,
  MAX_CUSTOM_KINDS,
  MAX_FETCH_RADIUS_M,
  MAX_KIND_LABEL_LENGTH,
  MAX_LONG_EDGE_PX,
  MIN_LONG_EDGE_PX,
  THUMB_LONG_EDGE_PX
} from '../core/constants.js';
import { cellKey, cellOf } from '../core/geo.js';
import { checkPhotoMetadata } from '../core/jpeg-exif.js';
import { differenceHash, findDuplicatePhotos, imageDataHash } from './duplicates.js';

export class BuildError extends Error {
  constructor(message, problems = []) {
    super(message);
    this.problems = problems;
  }
}

const round = (v, digits) => Math.round(v * 10 ** digits) / 10 ** digits;

/** Optionale Links der veröffentlichenden Stelle (Impressum, Datenschutzerklärung). */
export const LEGAL_URL_FIELDS = Object.freeze(['imprintUrl', 'privacyUrl']);

/**
 * Sichere Web-Adresse für einen Link: nur https, mit Host, ohne Zugangsdaten und Leerzeichen, höchstens 300 Zeichen.
 * Liefert die Adresse oder null.
 */
export function safeHttpsUrl(value) {
  if (typeof value !== 'string' || value.length > 300 || /[\s\u0000-\u001f\u007f<>"'`]/.test(value)) return null;
  let u;
  try {
    u = new URL(value);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || !u.hostname || u.username || u.password) return null;
  return value;
}

/** Arten ohne Eintrag in publisher.json: die Feuerwehr-Arten und die allgemeine Art. */
const BUILTIN_KINDS = Object.freeze([...KINDS, GENERAL_KIND]);

/** Prüft die eigenen Arten: { "<art>": { "label": "Sitzbank", "radiusM"?: 30 } } */
function validateCustomKinds(kinds) {
  if (kinds === undefined) return [];
  if (!kinds || typeof kinds !== 'object' || Array.isArray(kinds)) return ['publisher.json: "kinds" muss ein Objekt sein'];
  const problems = [];
  const entries = Object.entries(kinds);
  if (entries.length > MAX_CUSTOM_KINDS) problems.push(`publisher.json: höchstens ${MAX_CUSTOM_KINDS} eigene Arten`);
  for (const [k, def] of entries) {
    const at = `publisher.json: Art "${k}"`;
    if (!isKind(k)) problems.push(`${at}: ungültiger Name (Kleinbuchstaben, Ziffern, _, höchstens 40 Zeichen; "all" ist reserviert)`);
    if (BUILTIN_KINDS.includes(k)) problems.push(`${at}: ist schon eingebaut und lässt sich nicht neu festlegen`);
    if (!def || typeof def !== 'object' || Array.isArray(def)) {
      problems.push(`${at}: Angaben fehlen (mindestens "label")`);
      continue;
    }
    if (typeof def.label !== 'string' || !def.label.trim() || def.label.length > MAX_KIND_LABEL_LENGTH) {
      problems.push(`${at}: "label" fehlt oder ist länger als ${MAX_KIND_LABEL_LENGTH} Zeichen`);
    }
    if (def.radiusM !== undefined && !(Number.isFinite(def.radiusM) && def.radiusM >= 1 && def.radiusM <= MAX_FETCH_RADIUS_M)) {
      problems.push(`${at}: "radiusM" muss zwischen 1 und ${MAX_FETCH_RADIUS_M} liegen`);
    }
    for (const f of Object.keys(def)) if (f !== 'label' && f !== 'radiusM') problems.push(`${at}: unbekanntes Feld "${f}"`);
  }
  return problems;
}

/** Alle Arten, die ein Herausgeber verwenden darf: eingebaute und seine eigenen. */
export function allowedKinds(publisher) {
  const custom = publisher?.kinds;
  const own = custom && typeof custom === 'object' && !Array.isArray(custom) ? Object.keys(custom).filter(isKind) : [];
  return [...new Set([...BUILTIN_KINDS, ...own])];
}

/** Erlaubte Arten eines Quellordners; ohne lesbare publisher.json nur die eingebauten (den Fehler meldet buildDirectory). */
async function allowedKindsOf(sourceDir) {
  try {
    return allowedKinds(JSON.parse(await readFile(path.join(sourceDir, 'publisher.json'), 'utf8')));
  } catch {
    return allowedKinds(null);
  }
}

/** Prüft publisher.json (ohne Schema-Bibliothek, damit der Builder schlank bleibt). */
export function validatePublisher(p) {
  const problems = [];
  const str = (k, min, max) => {
    if (typeof p?.[k] !== 'string' || p[k].trim().length < min || p[k].length > max) problems.push(`publisher.json: "${k}" fehlt oder ist ungültig`);
  };
  str('publisher', 2, 120);
  str('contact', 3, 200);
  str('license', 2, 60);
  if (p?.licenseUrl !== undefined && !/^https:\/\//.test(p.licenseUrl)) problems.push('publisher.json: "licenseUrl" muss mit https:// beginnen');
  if (p?.test !== undefined && typeof p.test !== 'boolean') problems.push('publisher.json: "test" muss true/false sein');
  for (const k of LEGAL_URL_FIELDS) {
    if (p?.[k] !== undefined && !safeHttpsUrl(p[k])) problems.push(`publisher.json: "${k}" muss eine vollständige https://-Adresse sein`);
  }
  problems.push(...validateCustomKinds(p?.kinds));
  const known = new Set(['publisher', 'contact', 'license', 'licenseUrl', 'test', 'kinds', ...LEGAL_URL_FIELDS]);
  for (const k of Object.keys(p || {})) if (!known.has(k)) problems.push(`publisher.json: unbekanntes Feld "${k}"`);
  return problems;
}

/**
 * Prüft ein einzelnes Foto und liefert den Verzeichniseintrag.
 * @param {Uint8Array} bytes
 * @param {string} kind
 * @param {readonly string[]} [kinds]  erlaubte Arten (allowedKinds), sonst nur die eingebauten
 */
export function inspectPhoto(bytes, kind, kinds = BUILTIN_KINDS) {
  const { ok, errors, meta } = checkPhotoMetadata(bytes);
  const problems = [...errors];
  if (!kinds.includes(kind)) problems.push(`Unbekannte Art "${kind}"`);
  if (meta) {
    const { width, height } = meta.jpeg;
    const longEdge = Math.max(width, height);
    if (longEdge < MIN_LONG_EDGE_PX) problems.push(`Bild zu klein (${width}×${height}, mindestens ${MIN_LONG_EDGE_PX} px)`);
    if (longEdge > MAX_LONG_EDGE_PX) problems.push(`Bild zu groß (${width}×${height}, höchstens ${MAX_LONG_EDGE_PX} px)`);
  }
  if (!ok || problems.length) return { problems };

  // Ausrichtung 5–8: Bild ist um 90° gedreht gespeichert, angezeigt werden Breite und Höhe vertauscht.
  const swap = meta.orientation >= 5 && meta.orientation <= 8;
  const id = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  const entry = {
    id,
    kind,
    lat: round(meta.lat, 6),
    lon: round(meta.lon, 6),
    ...(meta.object ? { object: { lat: round(meta.object.lat, 6), lon: round(meta.object.lon, 6) } } : {}),
    ...(Number.isFinite(meta.accuracyM) ? { accuracy: round(meta.accuracyM, 1) } : {}),
    ...(Number.isFinite(meta.bearingDeg) ? { bearing: round(meta.bearingDeg % 360, 1) } : {}),
    ...(meta.date ? { date: meta.date } : {}),
    w: swap ? meta.jpeg.height : meta.jpeg.width,
    h: swap ? meta.jpeg.width : meta.jpeg.height
  };
  return { problems: [], entry };
}

/**
 * Schutz vor versehentlichem Löschen: Das Ziel darf nicht die Quelle enthalten oder in ihr liegen,
 * und ein vorhandener Ordner muss leer sein oder ein früheres Ergebnis (manifest.json) enthalten.
 */
async function assertSafeOutDir(sourceDir, outDir) {
  const src = path.resolve(sourceDir);
  const out = path.resolve(outDir);
  const inside = (a, b) => a === b || a.startsWith(b + path.sep);
  if (inside(src, out) || inside(out, src)) throw new BuildError(`Zielordner ${outDir} überschneidet sich mit der Quelle`);
  let names;
  try {
    names = await readdir(out);
  } catch {
    return; // existiert noch nicht
  }
  const visible = names.filter((n) => !n.startsWith('.'));
  if (visible.length && !visible.includes('manifest.json')) {
    throw new BuildError(`Zielordner ${outDir} ist nicht leer und enthält kein früheres Verzeichnis (manifest.json); nichts gelöscht`);
  }
}

/**
 * Alle Fotos eines Quellordners. Die eigenen Arten liest die Funktion selbst aus publisher.json, damit Builder,
 * Inhaltsprüfung und Freigabe-Prüfung immer dieselben Fotos sehen: Was hier fehlt, würde sonst ungeprüft bleiben.
 */
export async function listPhotos(sourceDir) {
  const kinds = await allowedKindsOf(sourceDir);
  const photosDir = path.join(sourceDir, 'photos');
  const found = [];
  const problems = [];
  let kindsDirs;
  try {
    kindsDirs = await readdir(photosDir, { withFileTypes: true });
  } catch {
    throw new BuildError(`Ordner fehlt: ${photosDir}`);
  }
  for (const d of kindsDirs) {
    if (d.name.startsWith('.')) continue;
    if (!d.isDirectory()) {
      problems.push(`photos/${d.name}: Dateien gehören in einen Unterordner je Art (${kinds.join(', ')})`);
      continue;
    }
    if (!kinds.includes(d.name)) {
      problems.push(`photos/${d.name}: unbekannte Art (erlaubt: ${kinds.join(', ')}; eigene Arten in publisher.json unter "kinds" festlegen)`);
      continue;
    }
    for (const f of await readdir(path.join(photosDir, d.name), { withFileTypes: true })) {
      if (f.name.startsWith('.')) continue;
      const rel = `photos/${d.name}/${f.name}`;
      if (!f.isFile() || !/\.jpe?g$/i.test(f.name)) {
        problems.push(`${rel}: nur JPEG-Dateien erlaubt`);
        continue;
      }
      found.push({ rel, kind: d.name, file: path.join(photosDir, d.name, f.name) });
    }
  }
  found.sort((a, b) => a.rel.localeCompare(b.rel));
  return { found, problems };
}

const sortedKeys = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));

/**
 * Baut das Verzeichnis.
 * allowEmpty: Ohne Fotos ein leeres Verzeichnis schreiben (Manifest ohne Zellen und ohne bbox), damit das
 * Löschen des letzten Fotos auch veröffentlicht wird. Sonst ist „keine Fotos“ ein Fehler.
 * addedAt: Zeitpunkt des Hinzufügens je Datei (rel → ISO-Zeit, z. B. aus Git); bestimmt bei Dubletten,
 * welches Foto bleibt (das ältere). Ohne Angabe entscheidet der Dateiname.
 * exclude: Dateien (photos/…), die nicht veröffentlicht werden (z. B. gesperrt oder ohne Freigabe). Sie werden
 * gar nicht gelesen; da das Ziel neu geschrieben wird, verschwinden sie auch aus einer früheren Veröffentlichung.
 * @param {{ sourceDir:string, outDir:string, now?:Date, log?:(msg:string)=>void, allowEmpty?:boolean, addedAt?:Record<string,string>,
 * skipInvalid: Fotos mit eigenem Problem (z. B. zu klein, kein GPS) auslassen statt abzubrechen; sie stehen in
 *   `invalid`. Probleme ohne Foto-Bezug (publisher.json, Ordner) brechen weiter ab.
 *   exclude?:Set<string>, skipInvalid?:boolean }} options
 * @returns {Promise<{ manifest:object, photoCount:number, cellCount:number, duplicates:ReturnType<typeof findDuplicatePhotos>,
 *   published:Array<{ rel:string, kind:string, lat:number, lon:number, bytes:Uint8Array }> }>}
 */
export async function buildDirectory({ sourceDir, outDir, now = new Date(), log = () => {}, allowEmpty = false, addedAt = {}, exclude = new Set(), skipInvalid = false }) {
  let publisher;
  try {
    publisher = JSON.parse(await readFile(path.join(sourceDir, 'publisher.json'), 'utf8'));
  } catch (e) {
    throw new BuildError(`publisher.json fehlt oder ist kein gültiges JSON (${e.message})`);
  }
  const problems = validatePublisher(publisher);

  const { found, problems: listProblems } = await listPhotos(sourceDir);
  problems.push(...listProblems);

  const kinds = allowedKinds(publisher);
  const checked = [];
  const invalid = [];
  for (const p of found) {
    if (exclude.has(p.rel)) continue;
    const bytes = new Uint8Array(await readFile(p.file));
    const result = inspectPhoto(bytes, p.kind, kinds);
    if (result.problems.length) {
      if (skipInvalid) invalid.push({ rel: p.rel, problems: result.problems });
      else problems.push(...result.problems.map((msg) => `${p.rel}: ${msg}`));
      continue;
    }
    checked.push({ ...result.entry, rel: p.rel, file: p.file, bytes, hash: await differenceHash(bytes), imageData: imageDataHash(bytes), addedAt: addedAt[p.rel] ?? null });
  }

  if (problems.length) throw new BuildError(`${problems.length} Problem(e), nichts veröffentlicht`, problems);

  // Doppelte Fotos: nur das zuerst eingereichte veröffentlichen
  const duplicates = findDuplicatePhotos(checked);
  const skip = new Set(duplicates.map((d) => d.rel));
  for (const d of duplicates) {
    log(`doppelt, nicht veröffentlicht: ${d.rel} (${d.reason === 'same-file' ? 'gleiche Datei' : 'gleiches Foto'} wie ${d.of})`);
  }
  const kept = checked.filter((e) => !skip.has(e.rel));
  // Für places.json: Quellpfad, Bytes und Position jedes veröffentlichten Fotos (Bytes = veröffentlichte Datei)
  const published = kept.map((e) => ({ rel: e.rel, kind: e.kind, lat: e.lat, lon: e.lon, ...(e.object ? { object: e.object } : {}), bytes: e.bytes }));
  const entries = kept.map(({ rel, hash, imageData: _i, addedAt: _a, ...e }) => e);
  if (!entries.length && !allowEmpty) throw new BuildError('Keine Fotos gefunden');

  // Ziel vollständig neu schreiben: gelöschte Fotos verschwinden.
  await assertSafeOutDir(sourceDir, outDir);
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });

  // Ein Foto liegt immer in der Zelle der Kamera (so finden es auch ältere Reader, und die Ortsnamen passen). Liegt das
  // Objekt in einer anderen Zelle, verweist objectCells im Manifest von dort auf die Zelle der Kamera.
  const cells = new Map();
  const objectCells = {};
  for (const e of entries) {
    const key = cellKey(cellOf(e.lat, e.lon, CELL_ZOOM));
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(e);
    if (!e.object) continue;
    const at = cellKey(cellOf(e.object.lat, e.object.lon, CELL_ZOOM));
    if (at === key) continue;
    const counts = ((objectCells[at] ??= {})[key] ??= {});
    counts[e.kind] = (counts[e.kind] || 0) + 1;
  }

  const manifestCells = {};
  for (const [key, list] of [...cells].sort(([a], [b]) => a.localeCompare(b))) {
    const dir = path.join(outDir, `z${CELL_ZOOM}`, ...key.split('/'));
    await mkdir(dir, { recursive: true });
    list.sort((a, b) => a.id.localeCompare(b.id));
    const counts = {};
    for (const e of list) {
      counts[e.kind] = (counts[e.kind] || 0) + 1;
      await writeFile(path.join(dir, `${e.id}.jpg`), e.bytes);
      await sharp(e.bytes)
        .rotate()
        .resize(THUMB_LONG_EDGE_PX, THUMB_LONG_EDGE_PX, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 72 })
        .toFile(path.join(dir, `${e.id}.thumb.webp`));
    }
    const index = { cell: key, photos: list.map(({ file, bytes, ...rest }) => rest) };
    await writeFile(path.join(dir, 'index.json'), JSON.stringify(index) + '\n');
    manifestCells[key] = counts;
    log(`z${CELL_ZOOM}/${key}: ${list.length} Foto(s)`);
  }

  const points = entries.flatMap((e) => (e.object ? [e, e.object] : [e]));
  const lats = points.map((p) => p.lat);
  const lons = points.map((p) => p.lon);
  const manifest = {
    format: FORMAT,
    publisher: publisher.publisher.trim(),
    contact: publisher.contact.trim(),
    license: publisher.license.trim(),
    ...(publisher.licenseUrl ? { licenseUrl: publisher.licenseUrl } : {}),
    ...Object.fromEntries(LEGAL_URL_FIELDS.filter((k) => publisher[k]).map((k) => [k, publisher[k]])),
    ...(publisher.test ? { test: true } : {}),
    ...(publisher.kinds // auch leer: zeigt, dass der Herausgeber andere Arten und Objektpositionen zulässt
      ? { kinds: Object.fromEntries(Object.entries(publisher.kinds).map(([k, d]) => [k, { label: d.label.trim(), ...(d.radiusM ? { radiusM: d.radiusM } : {}) }])) }
      : {}),
    zoom: CELL_ZOOM,
    ...(entries.length ? { bbox: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)] } : {}),
    updated: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    cells: manifestCells,
    ...(Object.keys(objectCells).length ? { objectCells: sortedKeys(objectCells) } : {})
  };
  await writeFile(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

  return { manifest, photoCount: entries.length, cellCount: cells.size, duplicates, published, invalid };
}
