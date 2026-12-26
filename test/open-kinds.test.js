/** Freie Arten und Objektposition: vom Quellordner über den Builder bis zum Reader. */
import Ajv2020 from 'ajv/dist/2020.js';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildDirectory, listPhotos, validatePublisher } from '../packages/builder/build.js';
import { GENERAL_KIND, isKind, KINDS, MAX_OBJECT_DISTANCE_M } from '../packages/core/constants.js';
import { cellKey, cellOf } from '../packages/core/geo.js';
import { buildExifSegment, checkPhotoMetadata, readJpegMetadata, rewriteJpeg, TAG } from '../packages/core/jpeg-exif.js';
import { readCells, renderIndexPage } from '../packages/publish/index-page.js';
import { buildPlaces } from '../packages/publish/places.js';
import { parseCellIndex, parseManifest, PhotoReader } from '../packages/reader/index.js';
import { finalizeJpeg } from '../packages/redact/core.js';
import { scanSource } from '../packages/scan/run.js';
import { gpsJpeg, plainJpeg } from './helpers.js';

const BASE = 'https://verein.example.org/fotos/';
const P = { lat: 49.4539, lon: 11.0775 };
const north = (m) => m / 111195;
const bounds = [P.lon - 0.02, P.lat - 0.02, P.lon + 0.02, P.lat + 0.02];
const PUBLISHER = {
  publisher: 'Wanderverein Test',
  contact: 'fotos@verein.example.org',
  license: 'CC0-1.0',
  kinds: { bench: { label: 'Sitzbank' }, viewpoint: { label: 'Aussichtspunkt', radiusM: 80 } }
};
const ajv = new Ajv2020({ allErrors: true, strict: false });
const schema = async (name) => ajv.compile({ ...JSON.parse(await readFile(new URL(`../schema/${name}`, import.meta.url), 'utf8')), $id: undefined });

let dir;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'oop-kinds-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function source(photos, publisher = PUBLISHER) {
  const src = path.join(dir, 'src');
  await mkdir(path.join(src, 'photos'), { recursive: true });
  await writeFile(path.join(src, 'publisher.json'), JSON.stringify(publisher));
  let r = 0;
  for (const [rel, info] of Object.entries(photos)) {
    await mkdir(path.dirname(path.join(src, 'photos', rel)), { recursive: true });
    await writeFile(path.join(src, 'photos', rel), await gpsJpeg(info, [800, 600], { r: (r += 20), g: 0, b: 0 }));
  }
  return src;
}

async function published(photos, publisher) {
  const out = path.join(dir, 'out');
  const built = await buildDirectory({ sourceDir: await source(photos, publisher), outDir: out });
  const urls = [];
  const fetch = async (url) => {
    urls.push(url);
    return { ok: true, json: async () => JSON.parse(await readFile(path.join(out, url.slice(BASE.length)), 'utf8')) };
  };
  const reader = new PhotoReader({ publishers: [{ name: 'Test', url: BASE }], fetch });
  await reader.loadManifestsFor(bounds);
  expect(reader.errors).toEqual([]);
  return { ...built, out, reader, urls };
}

describe('Freie Arten', () => {
  it('Namen: klein, ohne Sonderzeichen, reservierte Wörter gesperrt', () => {
    for (const k of [...KINDS, GENERAL_KIND, 'bench', 'tree_2']) expect(isKind(k), k).toBe(true);
    for (const k of ['', 'Bench', 'sitz-bank', '../x', '2tree', '_x', '__proto__', 'constructor', 'all', 'a'.repeat(41), null, 5]) expect(isKind(k), String(k)).toBe(false);
  });

  it('eigene und allgemeine Art: schema-gültiges Verzeichnis, Arten stehen im Manifest', async () => {
    const { manifest, out } = await published({ 'bench/a.jpg': P, 'photo/b.jpg': P, 'fire_hydrant/c.jpg': P });
    const check = await schema('manifest.schema.json');
    expect(check(manifest), JSON.stringify(check.errors)).toBe(true);
    expect(manifest.kinds).toEqual(PUBLISHER.kinds);
    const key = Object.keys(manifest.cells)[0];
    expect(manifest.cells[key]).toEqual({ bench: 1, photo: 1, fire_hydrant: 1 });
    const cell = await schema('cell-index.schema.json');
    expect(cell(JSON.parse(await readFile(path.join(out, 'z18', key, 'index.json'), 'utf8'))), JSON.stringify(cell.errors)).toBe(true);
  });

  it('nicht festgelegte Art bleibt ein Fehler (Tippfehler im Ordnernamen)', async () => {
    const src = await source({ 'bnech/a.jpg': P });
    await expect(buildDirectory({ sourceDir: src, outDir: path.join(dir, 'out') })).rejects.toMatchObject({ problems: [expect.stringMatching(/photos\/bnech: unbekannte Art/)] });
  });

  it('ohne eigene Arten bleibt das Manifest wie bisher (kein Feld kinds)', async () => {
    const { kinds, ...plain } = PUBLISHER;
    const { manifest } = await published({ 'fire_hydrant/a.jpg': P }, plain);
    expect(manifest).not.toHaveProperty('kinds');
  });

  it('publisher.json: meldet falsche Angaben, Prüfung und Schema sind sich einig', async () => {
    const check = await schema('publisher.schema.json');
    const bad = [
      [],
      { Bench: { label: 'x' } },
      { all: { label: 'x' } },
      { fire_hydrant: { label: 'Umbenannt' } },
      { photo: { label: 'Umbenannt' } },
      { bench: {} },
      { bench: 'Sitzbank' },
      { bench: { label: '  ' } },
      { bench: { label: 'x'.repeat(61) } },
      { bench: { label: 'x', radiusM: 0 } },
      { bench: { label: 'x', radiusM: 151 } },
      { bench: { label: 'x', farbe: 'rot' } },
      Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`art_${i}`, { label: 'x' }]))
    ];
    for (const kinds of bad) {
      expect(validatePublisher({ ...PUBLISHER, kinds }).length, JSON.stringify(kinds)).toBeGreaterThan(0);
      expect(check({ ...PUBLISHER, kinds }), JSON.stringify(kinds)).toBe(false);
    }
    expect(validatePublisher(PUBLISHER)).toEqual([]);
    expect(check(PUBLISHER)).toBe(true);
  });

  it('die Inhaltsprüfung sieht auch Fotos eigener Arten', async () => {
    const src = await source({ 'bench/a.jpg': P, 'photo/b.jpg': P });
    expect((await listPhotos(src)).problems).toEqual([]);
    const { results } = await scanSource({ sourceDir: src, scan: async () => ({ blocked: true, findings: [] }), fingerprint: 'test' });
    expect(results.map((r) => [r.file, r.blocked])).toEqual([['photos/bench/a.jpg', true], ['photos/photo/b.jpg', true]]);
  });

  it('Reader: ohne Angabe nur Feuerwehr-Arten, andere nur auf Wunsch', async () => {
    const { reader } = await published({ 'bench/a.jpg': P, 'photo/b.jpg': P, 'fire_hydrant/c.jpg': P });
    const kinds = async (q) => (await reader.photosNear({ ...P, ...q })).map((p) => p.kind).sort();
    expect(await kinds({})).toEqual(['fire_hydrant']);
    expect(await kinds({ kind: 'bench' })).toEqual(['bench']);
    expect(await kinds({ kinds: ['bench', 'photo'] })).toEqual(['bench', 'photo']);
    expect(await kinds({ kinds: 'all' })).toEqual(['bench', 'fire_hydrant', 'photo']);
    expect((await reader.photosInBounds(bounds)).photos.map((p) => p.kind)).toEqual(['fire_hydrant']);
    expect((await reader.photosInBounds(bounds, { kinds: 'all' })).photos).toHaveLength(3);
    expect((await reader.photosNear({ ...P, kind: 'bench' }))[0].kindLabel).toBe('Sitzbank');
    expect((await reader.photosNear({ ...P, kind: 'fire_hydrant' }))[0].kindLabel).toBeNull();
    expect(reader.availableKinds()).toEqual(
      expect.arrayContaining([{ kind: 'bench', label: 'Sitzbank', radiusM: null }, { kind: 'photo', label: null, radiusM: null }])
    );
    await expect(reader.photosNear({ ...P, kind: 'bench', kinds: 'all' })).rejects.toThrow('Nur kind oder kinds');
    await expect(reader.photosNear({ ...P, kinds: 'bench' })).rejects.toThrow('Liste');
  });

  it('Reader: ruft keine Zelle ab, in der nur andere Arten liegen', async () => {
    const { reader, urls } = await published({ 'bench/a.jpg': P });
    expect(reader.hasPhotosNear(P)).toBe(false);
    expect(reader.hasPhotosNear({ ...P, kind: 'Un gültig' })).toBe(false); // wie bisher kein Fehler
    expect(reader.hasPhotosNear({ ...P, kind: 'bench' })).toBe(true);
    expect(await reader.photosNear(P)).toEqual([]);
    expect(urls).toEqual([`${BASE}manifest.json`]);
  });

  it('Suchradius des Herausgebers gilt, bis die App selbst einen nennt', async () => {
    const { reader } = await published({ 'viewpoint/a.jpg': { lat: P.lat + north(60), lon: P.lon }, 'bench/b.jpg': { lat: P.lat + north(60), lon: P.lon } });
    expect(await reader.photosNear({ ...P, kind: 'viewpoint' })).toHaveLength(1);
    expect(await reader.photosNear({ ...P, kind: 'bench' })).toHaveLength(0);
    expect(await reader.photosNear({ ...P, kind: 'viewpoint', radiusM: 30 })).toHaveLength(0);
    expect(await reader.photosNear({ ...P, kind: 'bench', radiusM: 80 })).toHaveLength(1);
  });

  it('Reader übergeht ungültige Angaben zu Arten im Manifest', () => {
    const m = parseManifest({
      format: 'open-object-photos/1', zoom: 18, publisher: 'x', contact: 'x', license: 'x', bbox: [0, 0, 1, 1], updated: 'x',
      kinds: { bench: { label: 'Bank', radiusM: 9999 }, fire_hydrant: { label: 'Falsch' }, 'x y': { label: 'x' }, tree: null },
      cells: { '1/2': { bench: 1, constructor: 1, 'x y': 1 } }
    });
    expect({ ...m.kinds }).toEqual({ bench: { label: 'Bank', radiusM: null } });
    expect(m.cells.get('1/2')).toEqual({ bench: 1 });
  });

  it('Startseite: Anzeigename maskiert, Filter vorhanden, keine Links auf „Meine Fotos“ für eigene Arten', () => {
    const photo = (id, kind) => ({ id: id.repeat(16), kind, lat: P.lat, lon: P.lon });
    const manifest = { ...PUBLISHER, zoom: 18, updated: '2026-12-26T10:00:00Z', kinds: { bench: { label: 'Bank <b>' } } };
    const page = (photos) => renderIndexPage(manifest, [{ cell: '1/2', photos }], { uploadUrl: 'https://frnkmrz.github.io/open-object-photos/upload/?repo=a/b' });
    const html = page([photo('a', 'bench'), photo('b', 'photo')]);
    expect(html).toContain('1 × Bank &lt;b&gt;');
    expect(html).not.toContain('Bank <b>');
    expect(html).toContain('id="k-bench"');
    expect(html).toContain('Fotos, zugeordnet über ihre Position.');
    // „Meine Fotos“ kennt jetzt alle Arten
    expect(html).toContain('move=bench.');
    expect(html).toContain('delete=bench.');
    const fire = page([photo('a', 'fire_hydrant')]);
    expect(fire).toContain('Position korrigieren');
    expect(fire).toContain('Fotos von Hydranten');
  });
});

describe('Objektposition', () => {
  const object = P;
  const camera = { lat: P.lat + north(400), lon: P.lon }; // 400 m nördlich, andere Zelle

  it('EXIF: hin und zurück, auch auf der Süd- und Westhalbkugel', async () => {
    for (const o of [P, { lat: -33.8568, lon: -70.6483 }]) {
      const bytes = await gpsJpeg({ lat: o.lat + 0.001, lon: o.lon, object: o });
      const { ok, errors, meta } = checkPhotoMetadata(bytes);
      expect(errors).toEqual([]);
      expect(ok).toBe(true);
      expect(meta.object.lat).toBeCloseTo(o.lat, 6);
      expect(meta.object.lon).toBeCloseTo(o.lon, 6);
    }
    expect(readJpegMetadata(await gpsJpeg(P)).object).toBeNull();
  });

  it('lehnt unvollständige, ungültige und zu weit entfernte Objektpositionen ab', async () => {
    const far = { lat: P.lat + north(MAX_OBJECT_DISTANCE_M + 100), lon: P.lon };
    for (const o of [far, { lat: 0, lon: 0 }, { lat: 91, lon: 0 }, {}]) expect(() => buildExifSegment({ ...P, object: o })).toThrow(/Objektposition/);
    // Feld GPSDestLongitudeRef unkenntlich machen: Tag-Nummer auf ein anderes erlaubtes Feld ändern
    const seg = buildExifSegment({ ...P, object: P });
    const i = seg.findIndex((b, n) => b === 0 && seg[n + 1] === TAG.GPS_DEST_LON_REF && seg[n + 2] === 0 && seg[n + 3] === 2);
    seg[i + 1] = TAG.GPS_DATE_STAMP;
    expect(checkPhotoMetadata(rewriteJpeg(await plainJpeg(), seg)).errors.join()).toMatch(/Objektposition unvollständig/);
  });

  const at = cellKey(cellOf(object.lat, object.lon));
  const key = cellKey(cellOf(camera.lat, camera.lon));

  it('das Objekt ist der Bezugspunkt der Suche, das Foto liegt bei der Kamera', async () => {
    const { manifest, reader, out } = await published({ 'viewpoint/a.jpg': { ...camera, object } });
    expect(manifest.cells).toEqual({ [key]: { viewpoint: 1 } });
    expect(manifest.objectCells).toEqual({ [at]: { [key]: { viewpoint: 1 } } });
    const okManifest = await schema('manifest.schema.json');
    expect(okManifest(manifest), JSON.stringify(okManifest.errors)).toBe(true);
    expect(manifest.bbox[3]).toBeCloseTo(camera.lat, 5); // Gebiet umfasst beide Punkte
    const check = await schema('cell-index.schema.json');
    const index = JSON.parse(await readFile(path.join(out, 'z18', key, 'index.json'), 'utf8'));
    expect(check(index), JSON.stringify(check.errors)).toBe(true);

    const [hit] = await reader.photosNear({ ...object, kind: 'viewpoint' });
    expect(reader.hasPhotosNear({ ...object, kind: 'viewpoint' })).toBe(true);
    expect(hit.imageUrl).toContain(`/z18/${key}/`);
    expect(hit.distanceM).toBeLessThan(1);
    expect(hit.object.lat).toBeCloseTo(object.lat, 5);
    expect(hit.lat).toBeCloseTo(camera.lat, 5);
    expect(hit.cameraDistanceM).toBeCloseTo(400, -1);
    expect(hit.cameraDirectionDeg % 360).toBe(0); // Kamera steht nördlich
    expect(await reader.photosNear({ ...camera, kind: 'viewpoint' })).toEqual([]);
  });

  it('ältere Reader finden Feuerwehr-Fotos weiter an der Kamera (Codex zu #79)', async () => {
    const { manifest, out } = await published({ 'fire_station/a.jpg': { ...camera, object } });
    expect(manifest.cells[key]).toEqual({ fire_station: 1 });
    const { photos } = JSON.parse(await readFile(path.join(out, 'z18', key, 'index.json'), 'utf8'));
    expect(photos).toHaveLength(1);
    expect(photos[0].lat).toBeCloseTo(camera.lat, 5);
    expect(manifest.cells[at]).toBeUndefined(); // nicht zusätzlich dort, sonst zeigen sie es doppelt
  });

  it('photosInBounds findet das Foto am Objekt, je einmal, und meldet beide Zellen bei Ausfall', async () => {
    const { reader } = await published({ 'viewpoint/a.jpg': { ...camera, object } });
    const box = (p) => [p.lon - 1e-5, p.lat - 1e-5, p.lon + 1e-5, p.lat + 1e-5];
    const wide = [object.lon - 1e-5, object.lat, object.lon + 1e-5, camera.lat];
    for (const b of [box(object), box(camera), wide]) expect((await reader.photosInBounds(b, { kinds: 'all' })).photos).toHaveLength(1);
    const broken = await published({ 'viewpoint/a.jpg': { ...camera, object } });
    const real = broken.reader.fetchImpl;
    broken.reader.fetchImpl = async (url, o) => (String(url).endsWith('index.json') ? { ok: false, status: 500 } : real(url, o));
    const r = await broken.reader.photosInBounds(box(object), { kinds: 'all' });
    expect(r.failedCells).toEqual([at, key].sort());
  });

  it('Ortsname auf der Startseite bleibt, auch wenn Objekt und Kamera in verschiedenen Zellen liegen (Codex zu #79)', async () => {
    const { manifest, out, published: list } = await published({ 'viewpoint/a.jpg': { ...camera, object } });
    const places = await buildPlaces({ published: list, previous: { [key]: { cc: 'de', municipality: 'Musterdorf' } }, fetch: async () => { throw new Error('keine Abfrage nötig'); } });
    expect(renderIndexPage(manifest, await readCells(out, manifest), { places })).toContain('Musterdorf');
  });

  it('unbrauchbare objectCells werden übergangen', () => {
    const base = { format: 'open-object-photos/1', publisher: 'A', contact: 'b@c', license: 'CC0-1.0', zoom: 18, bbox: [1, 1, 2, 2], updated: '2026-12-26T00:00:00Z', cells: { '1/2': { photo: 1 } } };
    for (const bad of [null, 5, 'x', [], { x: 1 }, { '3/4': null }, { '3/4': { '9/9': { photo: 1 } } }, { '1/2': { '1/2': { photo: 1 } } }]) {
      expect(parseManifest({ ...base, objectCells: bad }).objectCells.size).toBe(0);
    }
    expect(parseManifest({ ...base, objectCells: { '3/4': { '1/2': { photo: 1 } } } }).objectCells.get('3/4').size).toBe(1);
  });

  it('ohne Objektposition zählt wie bisher die Kamera', async () => {
    const { reader } = await published({ 'fire_hydrant/a.jpg': { lat: P.lat + north(8), lon: P.lon } });
    const [hit] = await reader.photosNear({ ...P, kind: 'fire_hydrant' });
    expect(hit).toMatchObject({ object: null, cameraDistanceM: null, cameraDirectionDeg: null });
    expect(hit.distanceM).toBeCloseTo(8, 0);
  });

  it('unbrauchbare Objektposition im Index: Foto bleibt, gemessen ab der Kamera', () => {
    const entry = { id: '0123456789abcdef', kind: 'photo', lat: 1, lon: 1, w: 1, h: 1, object: { lat: 'x' } };
    expect(parseCellIndex({ cell: '1/2', photos: [entry] }, '1/2')[0].object).toBeUndefined();
  });

  it('eine Objektposition kommt nur auf ausdrücklichen Wunsch ins Foto', async () => {
    const original = await gpsJpeg({ ...camera, object });
    expect(readJpegMetadata(finalizeJpeg(original, camera)).object).toBeNull();
    expect(readJpegMetadata(finalizeJpeg(original, { ...camera, object })).object.lat).toBeCloseTo(object.lat, 6);
  });
});
