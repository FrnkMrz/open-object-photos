import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildDirectory } from '../packages/builder/build.js';
import { cellKey, cellOf } from '../packages/core/geo.js';
import { compassLabelDe, MAX_PHOTOS_SHOWN, parseCellIndex, parseManifest, PhotoReader } from '../packages/reader/index.js';
import { gpsJpeg } from './helpers.js';

const BASE = 'https://wehr.example.org/fotos/';
const P = { lat: 49.4539, lon: 11.0775 }; // Suchpunkt
// Versatz in Grad für ~Meter
const north = (m) => m / 111195;
const east = (m) => m / (111195 * Math.cos((P.lat * Math.PI) / 180));

let dir;
let out;
let manifest;

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'oop-reader-'));
  const src = path.join(dir, 'src');
  const photos = {
    'fire_hydrant/h12.jpg': await gpsJpeg({ lat: P.lat + north(12), lon: P.lon }, [800, 600], { r: 1, g: 0, b: 0 }),
    'fire_hydrant/h3.jpg': await gpsJpeg({ lat: P.lat, lon: P.lon + east(3) }, [800, 600], { r: 2, g: 0, b: 0 }),
    'fire_hydrant/h70.jpg': await gpsJpeg({ lat: P.lat - north(70), lon: P.lon }, [800, 600], { r: 3, g: 0, b: 0 }),
    'defibrillator/a5.jpg': await gpsJpeg({ lat: P.lat, lon: P.lon - east(5) }, [800, 600], { r: 4, g: 0, b: 0 }),
    'fire_hydrant/weit.jpg': await gpsJpeg({ lat: P.lat + north(900), lon: P.lon }, [800, 600], { r: 5, g: 0, b: 0 })
  };
  for (const [rel, bytes] of Object.entries(photos)) {
    await mkdir(path.dirname(path.join(src, 'photos', rel)), { recursive: true });
    await writeFile(path.join(src, 'photos', rel), bytes);
  }
  await writeFile(path.join(src, 'publisher.json'), JSON.stringify({ publisher: 'FF Test', contact: 'test@example.org', license: 'CC0-1.0' }));
  out = path.join(dir, 'out');
  ({ manifest } = await buildDirectory({ sourceDir: src, outDir: out }));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** fetch-Ersatz: liefert Dateien aus dem gebauten Verzeichnis und merkt sich alle URLs. */
function diskFetch(extra = {}) {
  const urls = [];
  const fn = async (url, init) => {
    urls.push(String(url));
    expect(init.credentials).toBe('omit');
    expect(init.referrerPolicy).toBe('no-referrer');
    if (extra[url]) return { ok: true, status: 200, json: async () => extra[url] };
    if (!String(url).startsWith(BASE)) return { ok: false, status: 404, json: async () => ({}) };
    try {
      const text = await readFile(path.join(out, String(url).slice(BASE.length)), 'utf8');
      return { ok: true, status: 200, json: async () => JSON.parse(text) };
    } catch {
      return { ok: false, status: 404, json: async () => ({}) };
    }
  };
  fn.urls = urls;
  return fn;
}

const bounds = [P.lon - 0.01, P.lat - 0.01, P.lon + 0.01, P.lat + 0.01];

describe('PhotoReader', () => {
  it('findet Fotos im Umkreis, nächstes zuerst, nur passende Art', async () => {
    const fetch = diskFetch();
    const reader = new PhotoReader({ publishers: [{ name: 'FF Test', url: BASE, bbox: manifest.bbox }], fetch });
    await reader.loadManifestsFor(bounds);
    expect(reader.hasPhotosNear({ ...P, kind: 'fire_hydrant' })).toBe(true);

    const hits = await reader.photosNear({ ...P, kind: 'fire_hydrant', radiusM: 30 });
    expect(hits.map((h) => Math.round(h.distanceM))).toEqual([3, 12]);
    expect(hits[0].directionDeg).toBeCloseTo(90, -1);
    expect(compassLabelDe(hits[1].directionDeg)).toBe('nördlich');
    expect(hits[0].publisher).toBe('FF Test');
    expect(hits[0].thumbUrl).toMatch(/^https:\/\/wehr\.example\.org\/fotos\/z18\/\d+\/\d+\/[0-9a-f]{16}\.thumb\.webp$/);

    const aed = await reader.photosNear({ ...P, kind: 'defibrillator' });
    expect(aed).toHaveLength(1);

    const wide = await reader.photosNear({ ...P, kind: 'fire_hydrant', radiusM: 100 });
    expect(wide.map((h) => Math.round(h.distanceM))).toEqual([3, 12, 70]);
  });

  it('überträgt nie die Position und fragt nur Zellen mit Fotos ab', async () => {
    const fetch = diskFetch();
    const reader = new PhotoReader({ publishers: [{ name: 'FF Test', url: BASE, bbox: manifest.bbox }], fetch });
    await reader.loadManifestsFor(bounds);
    await reader.photosNear({ ...P, kind: 'fire_hydrant' });
    for (const u of fetch.urls) {
      expect(u).not.toMatch(/49\.45|11\.07|lat|lon/);
      expect(u).toMatch(/manifest\.json$|z18\/\d+\/\d+\/index\.json$/);
    }
    const requestedCells = fetch.urls.filter((u) => u.endsWith('index.json')).map((u) => u.match(/z18\/(\d+\/\d+)\//)[1]);
    for (const c of requestedCells) expect(Object.keys(manifest.cells)).toContain(c);
    // die 900 m entfernte Zelle wird nie abgefragt
    expect(requestedCells).not.toContain(cellKey(cellOf(P.lat + north(900), P.lon)));
  });

  it('filtert bei sourceRepo nur das zugeordnete Fotoverzeichnis', async () => {
    const registryUrl = 'https://registry.example.org/publishers.json';
    const registry = {
      format: 'open-object-photos-registry/1',
      publishers: [
        { name: 'Ziel', url: BASE, bbox: manifest.bbox, sourceRepo: 'owner/photos' },
        { name: 'Andere Wehr', url: 'https://other.example.org/fotos/', bbox: manifest.bbox, sourceRepo: 'other/fotos' }
      ]
    };
    const fetch = diskFetch({ [registryUrl]: registry });
    const reader = new PhotoReader({ registryUrl, sourceRepo: 'OWNER/PHOTOS', fetch });
    await reader.loadManifestsFor(bounds);
    expect(fetch.urls).toEqual([registryUrl, new URL('manifest.json', BASE).href]);
    expect(reader.publishers.map((publisher) => publisher.sourceRepo)).toEqual(['owner/photos', 'other/fotos']);
  });

  it('Zellen werden je Sitzung nur einmal geladen', async () => {
    const fetch = diskFetch();
    const reader = new PhotoReader({ publishers: [{ name: 'FF Test', url: BASE, bbox: manifest.bbox }], fetch });
    await reader.loadManifestsFor(bounds);
    await reader.photosNear({ ...P });
    const n = fetch.urls.length;
    await reader.photosNear({ ...P });
    expect(fetch.urls.length).toBe(n);
  });

  it('nichts in der Nähe → leere Liste ohne Zellabruf', async () => {
    const fetch = diskFetch();
    const reader = new PhotoReader({ publishers: [{ name: 'FF Test', url: BASE, bbox: manifest.bbox }], fetch });
    await reader.loadManifestsFor(bounds);
    const far = { lat: P.lat - north(500), lon: P.lon + east(500) };
    expect(reader.hasPhotosNear(far)).toBe(false);
    expect(await reader.photosNear(far)).toEqual([]);
    expect(fetch.urls.filter((u) => u.endsWith('index.json'))).toHaveLength(0);
  });

  it('Registry: Testverzeichnisse nur auf Wunsch, Verzeichnisse außerhalb des Ausschnitts gar nicht', async () => {
    const registryUrl = 'https://registry.example.org/publishers.json';
    const registry = {
      format: 'open-object-photos-registry/1',
      publishers: [
        { name: 'FF Test', url: BASE, bbox: manifest.bbox, test: true },
        { name: 'Weit weg', url: 'https://anderswo.example.org/', bbox: [6, 51, 6.1, 51.1] }
      ]
    };
    const fetch = diskFetch({ [registryUrl]: registry });
    const normal = new PhotoReader({ registryUrl, fetch });
    await normal.loadManifestsFor(bounds);
    expect(normal.hasPhotosNear(P)).toBe(false);
    expect(fetch.urls).toEqual([registryUrl]);

    const withTest = new PhotoReader({ registryUrl, fetch: diskFetch({ [registryUrl]: registry }), includeTest: true });
    await withTest.loadManifestsFor(bounds);
    expect(withTest.hasPhotosNear(P)).toBe(true);
  });

  it('Registry: Gebiet freiwillig (ohne bbox immer laden), ungültiges Gebiet verwirft den Eintrag', async () => {
    const registryUrl = 'https://registry.example.org/publishers.json';
    const registry = {
      format: 'open-object-photos-registry/1',
      publishers: [
        { name: 'FF Test ohne Gebiet', url: BASE },
        { name: 'Kaputt', url: 'https://kaputt.example.org/', bbox: [1, 2, 3] }
      ]
    };
    const fetch = diskFetch({ [registryUrl]: registry });
    const reader = new PhotoReader({ registryUrl, fetch });
    await reader.loadManifestsFor([0, 0, 1, 1]); // weit weg: Manifest trotzdem geladen
    expect(fetch.urls).toEqual([registryUrl, `${BASE}manifest.json`]);
    expect(reader.hasPhotosNear(P)).toBe(true);
    expect(reader.publishers.map((p) => p.name)).toEqual(['FF Test ohne Gebiet']);
  });

  it('mehrere Verzeichnisse am selben Objekt: zusammen, neueste zuerst, begrenzt', async () => {
    const key = cellKey(cellOf(P.lat, P.lon));
    const dirA = 'https://a.example.org/';
    const dirB = 'https://b.example.org/';
    const man = (publisher) => ({
      format: 'open-object-photos/1', publisher, contact: 'x@example.org', license: 'CC0-1.0', zoom: 18,
      bbox: [P.lon, P.lat, P.lon, P.lat], cells: { [key]: { fire_hydrant: 2 } }
    });
    const photo = (id, date, m) => ({ id: id.padEnd(16, '0'), kind: 'fire_hydrant', lat: P.lat + north(m), lon: P.lon, date, w: 10, h: 10 });
    const fetch = diskFetch({
      [`${dirA}manifest.json`]: man('FF A'),
      [`${dirB}manifest.json`]: man('FF B'),
      [`${dirA}z18/${key}/index.json`]: { cell: key, photos: [photo('a1', '2024-05-01', 1), photo('a2', '2026-11-01', 8)] },
      [`${dirB}z18/${key}/index.json`]: { cell: key, photos: [photo('b1', '2026-11-01', 2), photo('b2', null, 0)] }
    });
    const reader = new PhotoReader({ publishers: [{ name: 'A', url: dirA, bbox: bounds }, { name: 'B', url: dirB }], fetch });
    await reader.loadManifestsFor(bounds);
    const near = await reader.photosNear({ ...P, kind: 'fire_hydrant', fetchRadiusM: 0 });
    expect(near.map((p) => p.id.slice(0, 2))).toEqual(['b2', 'a1', 'b1', 'a2']);
    const newest = await reader.photosNear({ ...P, kind: 'fire_hydrant', order: 'newest', limit: 3, fetchRadiusM: 0 });
    expect(newest.map((p) => `${p.id.slice(0, 2)} ${p.publisher}`)).toEqual(['b1 FF B', 'a2 FF A', 'a1 FF A']);
    expect(MAX_PHOTOS_SHOWN).toBe(6);
  });

  it('Zisterne (water_tank): nur Fotos dieser Art, Hydranten daneben zählen nicht', async () => {
    const key = cellKey(cellOf(P.lat, P.lon));
    const dir = 'https://z.example.org/';
    const fetch = diskFetch({
      [`${dir}manifest.json`]: {
        format: 'open-object-photos/1', publisher: 'FF Z', contact: 'x@example.org', license: 'CC0-1.0', zoom: 18,
        bbox: [P.lon, P.lat, P.lon, P.lat], cells: { [key]: { water_tank: 1, fire_hydrant: 1 } }
      },
      [`${dir}z18/${key}/index.json`]: {
        cell: key,
        photos: [
          { id: 'c1'.padEnd(16, '0'), kind: 'water_tank', lat: P.lat, lon: P.lon, date: '2026-12-07', w: 10, h: 10 },
          { id: 'd1'.padEnd(16, '0'), kind: 'fire_hydrant', lat: P.lat, lon: P.lon, date: '2026-12-07', w: 10, h: 10 }
        ]
      }
    });
    const reader = new PhotoReader({ publishers: [{ name: 'Z', url: dir }], fetch });
    await reader.loadManifestsFor(bounds);
    expect(reader.hasPhotosNear({ ...P, kind: 'water_tank' })).toBe(true);
    const hits = await reader.photosNear({ ...P, kind: 'water_tank', fetchRadiusM: 0 });
    expect(hits.map((p) => p.id.slice(0, 2))).toEqual(['c1']);
  });

  it('ein defektes Verzeichnis stört die anderen nicht', async () => {
    const fetch = diskFetch();
    const reader = new PhotoReader({
      publishers: [
        { name: 'Kaputt', url: 'https://kaputt.example.org/', bbox: manifest.bbox },
        { name: 'FF Test', url: BASE, bbox: manifest.bbox }
      ],
      fetch
    });
    await reader.loadManifestsFor(bounds);
    expect(await reader.photosNear({ ...P, kind: 'fire_hydrant' })).toHaveLength(2);
    expect(reader.errors).toHaveLength(1);
  });

  it('verwirft manipulierte Einträge', () => {
    expect(() => parseManifest({ format: 'x' })).toThrow();
    const photos = parseCellIndex(
      {
        cell: '1/2',
        photos: [
          { id: '../../etc/passwd', kind: 'fire_hydrant', lat: 1, lon: 1, w: 1, h: 1 },
          { id: '0123456789abcdef', kind: 'unbekannt', lat: 1, lon: 1, w: 1, h: 1 },
          { id: '0123456789abcdef', kind: 'fire_hydrant', lat: 200, lon: 1, w: 1, h: 1 },
          { id: '0123456789abcdef', kind: 'fire_hydrant', lat: 1, lon: 1, w: 1, h: 1 }
        ]
      },
      '1/2'
    );
    expect(photos).toHaveLength(1);
    expect(() => parseCellIndex({ cell: '9/9', photos: [] }, '1/2')).toThrow();
  });

  it('leeres Verzeichnis (ohne bbox) ist gültig, fehlende bbox bei Zellen nicht', () => {
    const base = { format: 'open-object-photos/1', publisher: 'FF', contact: 'x@y.z', license: 'CC0-1.0', zoom: 18, updated: '2027-01-01T00:00:00Z' };
    expect(parseManifest({ ...base, cells: {} })).toMatchObject({ bbox: null, cells: new Map() });
    expect(() => parseManifest({ ...base, cells: { '1/2': { fire_hydrant: 1 } } })).toThrow(/bbox/);
  });
});
