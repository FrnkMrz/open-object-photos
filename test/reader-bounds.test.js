// PhotoReader.photosInBounds(): alle Fotos in einem Rechteck (Grundlage für eine Karte „Objekte ohne Foto“).
import { describe, expect, it } from 'vitest';
import { cellBounds, cellKey, cellOf } from '../packages/core/geo.js';
import { MAX_BOUNDS_CELLS, PhotoReader, TooManyCellsError } from '../packages/reader/index.js';

const DIR = 'https://wehr.example.org/fotos/';
const P = { lat: 49.4539, lon: 11.0775 };
const north = (m) => m / 111195;
const east = (m) => m / (111195 * Math.cos((P.lat * Math.PI) / 180));

const C0 = cellOf(P.lat, P.lon);
const keyAt = (dx, dy) => cellKey({ x: C0.x + dx, y: C0.y + dy });
/** Mittelpunkt einer Zelle relativ zu C0 */
function centerOf(dx, dy) {
  const b = cellBounds({ x: C0.x + dx, y: C0.y + dy });
  return { lat: (b.north + b.south) / 2, lon: (b.east + b.west) / 2 };
}
/** Rechteck [w, s, o, n] genau über den Zellen dx0..dx1 / dy0..dy1 (etwas eingerückt, berührt keine Nachbarn) */
function boundsOver(dx0, dy0, dx1, dy1) {
  const a = cellBounds({ x: C0.x + dx0, y: C0.y + dy0 });
  const b = cellBounds({ x: C0.x + dx1, y: C0.y + dy1 });
  const e = 1e-6;
  return [a.west + e, b.south + e, b.east - e, a.north - e];
}

// Foto-IDs sind 16 Hex-Zeichen: Kurzname (z. B. "h1") als Hex kodiert
const hexId = (name) => Buffer.from(name).toString('hex').padEnd(16, '0');
const nameOf = (id) => Buffer.from(id.replace(/(00)+$/, ''), 'hex').toString();
const photo = (name, kind, at) => ({ id: hexId(name), kind, lat: at.lat, lon: at.lon, w: 10, h: 10 });

/**
 * Verzeichnis aus Zellen { "dx,dy": [fotos] } und fetch-Ersatz dazu. Antworten kommen erst im nächsten Takt,
 * ein Abbruch per signal wirkt sofort. fail: Zellschlüssel, deren Index mit HTTP 500 scheitert.
 */
function directory(cells, { fail = [] } = {}) {
  const manifestCells = {};
  const indexes = {};
  for (const [rel, photos] of Object.entries(cells)) {
    const [dx, dy] = rel.split(',').map(Number);
    const key = keyAt(dx, dy);
    const counts = {};
    for (const p of photos) counts[p.kind] = (counts[p.kind] ?? 0) + 1;
    manifestCells[key] = counts;
    indexes[`${DIR}z18/${key}/index.json`] = { cell: key, photos };
  }
  const manifest = {
    format: 'open-object-photos/1', publisher: 'FF Test', contact: 'x@example.org', license: 'CC0-1.0', zoom: 18,
    bbox: [P.lon - 1, P.lat - 1, P.lon + 1, P.lat + 1], cells: manifestCells
  };
  const urls = [];
  let inFlight = 0;
  const stats = { maxInFlight: 0 };
  const fetch = (url, init) =>
    new Promise((resolve, reject) => {
      urls.push(String(url));
      expect(init.credentials).toBe('omit');
      expect(init.referrerPolicy).toBe('no-referrer');
      inFlight++;
      stats.maxInFlight = Math.max(stats.maxInFlight, inFlight);
      const done = (fn) => {
        inFlight--;
        fn();
      };
      const abort = () => done(() => reject(new DOMException('abgebrochen', 'AbortError')));
      if (init.signal?.aborted) return abort();
      init.signal?.addEventListener('abort', abort, { once: true });
      setTimeout(() => {
        if (init.signal?.aborted) return;
        init.signal?.removeEventListener('abort', abort);
        done(() => {
          if (url === `${DIR}manifest.json`) return resolve({ ok: true, status: 200, json: async () => manifest });
          const key = /z18\/(\d+\/\d+)\//.exec(url)?.[1];
          if (fail.includes(key) || !indexes[url]) return resolve({ ok: false, status: 500, json: async () => ({}) });
          resolve({ ok: true, status: 200, json: async () => indexes[url] });
        });
      }, 0);
    });
  return { fetch, urls, stats };
}

async function readerFor(dir, bounds) {
  const reader = new PhotoReader({ publishers: [{ name: 'FF Test', url: DIR }], fetch: dir.fetch });
  await reader.loadManifestsFor(bounds);
  return reader;
}
const ids = (r) => r.photos.map((p) => nameOf(p.id));
const cellUrls = (dir) => dir.urls.filter((u) => u.endsWith('index.json'));

describe('PhotoReader.photosInBounds', () => {
  it('liefert die Fotos aller berührten Zellen, nur gesuchte Arten, Zellen außerhalb werden nicht abgerufen', async () => {
    const dir = directory({
      '0,0': [photo('h1', 'fire_hydrant', centerOf(0, 0)), photo('a1', 'defibrillator', centerOf(0, 0))],
      '1,0': [photo('h2', 'fire_hydrant', centerOf(1, 0))],
      '0,1': [photo('w1', 'water_tank', centerOf(0, 1))],
      '5,5': [photo('h9', 'fire_hydrant', centerOf(5, 5))]
    });
    const bounds = boundsOver(0, 0, 1, 1);
    const reader = await readerFor(dir, bounds);

    const all = await reader.photosInBounds(bounds);
    expect(ids(all)).toEqual(['a1', 'h1', 'h2', 'w1']);
    expect(all.cells).toEqual([keyAt(0, 0), keyAt(0, 1), keyAt(1, 0)].sort());
    expect(all.failedCells).toEqual([]);
    expect(all.photos[0]).toMatchObject({ kind: 'defibrillator', publisher: 'FF Test', license: 'CC0-1.0' });
    expect(all.photos[0].thumbUrl).toBe(`${DIR}z18/${keyAt(0, 0)}/${hexId('a1')}.thumb.webp`);
    expect(all.photos[0]).not.toHaveProperty('distanceM');
    expect(cellUrls(dir).some((u) => u.includes(keyAt(5, 5)))).toBe(false);

    // Nur Hydranten: die Zelle mit der Zisterne wird gar nicht erst abgerufen
    const dir2 = directory({ '0,0': [photo('h1', 'fire_hydrant', centerOf(0, 0))], '0,1': [photo('w1', 'water_tank', centerOf(0, 1))] });
    const reader2 = await readerFor(dir2, bounds);
    const hyd = await reader2.photosInBounds(bounds, { kinds: ['fire_hydrant'] });
    expect(ids(hyd)).toEqual(['h1']);
    expect(cellUrls(dir2)).toEqual([`${DIR}z18/${keyAt(0, 0)}/index.json`]);
  });

  it('überträgt das Rechteck nie, nur feste Zellen', async () => {
    const dir = directory({ '0,0': [photo('h1', 'fire_hydrant', centerOf(0, 0))] });
    const bounds = boundsOver(0, 0, 0, 0);
    const reader = await readerFor(dir, bounds);
    await reader.photosInBounds(bounds);
    for (const u of dir.urls) {
      expect(u).not.toMatch(/49\.45|11\.07|bbox|west|lat|lon/);
      expect(u).toMatch(/manifest\.json$|z18\/\d+\/\d+\/index\.json$/);
    }
  });

  it('meldet fehlgeschlagene Zellen, die anderen kommen trotzdem; beim nächsten Mal wird erneut versucht', async () => {
    const dir = directory(
      { '0,0': [photo('h1', 'fire_hydrant', centerOf(0, 0))], '1,0': [photo('h2', 'fire_hydrant', centerOf(1, 0))] },
      { fail: [keyAt(1, 0)] }
    );
    const bounds = boundsOver(0, 0, 1, 0);
    const reader = await readerFor(dir, bounds);
    const r = await reader.photosInBounds(bounds);
    expect(ids(r)).toEqual(['h1']);
    expect(r.failedCells).toEqual([keyAt(1, 0)]);
    expect(reader.errors).toHaveLength(1);

    const before = cellUrls(dir).length;
    const again = await reader.photosInBounds(bounds);
    expect(again.failedCells).toEqual([keyAt(1, 0)]);
    // nur die kaputte Zelle wird neu abgefragt, die gute kommt aus dem Zwischenspeicher
    expect(cellUrls(dir).slice(before)).toEqual([`${DIR}z18/${keyAt(1, 0)}/index.json`]);
  });

  it('teilt den Zwischenspeicher mit photosNear', async () => {
    const at = { lat: P.lat + north(1), lon: P.lon + east(1) };
    const dir = directory({ '0,0': [photo('h1', 'fire_hydrant', centerOf(0, 0))] });
    const bounds = boundsOver(0, 0, 0, 0);
    const reader = await readerFor(dir, bounds);
    await reader.photosInBounds(bounds);
    const n = dir.urls.length;
    await reader.photosNear({ ...at, kind: 'fire_hydrant', radiusM: 150, fetchRadiusM: 0 });
    expect(dir.urls.length).toBe(n);
  });

  it('zu viele Zellen: TooManyCellsError, ohne einen einzigen Zellabruf', async () => {
    const cells = {};
    for (let dx = 0; dx < 4; dx++) for (let dy = 0; dy < 3; dy++) cells[`${dx},${dy}`] = [photo(`h${dx}${dy}`, 'fire_hydrant', centerOf(dx, dy))];
    const dir = directory(cells);
    const bounds = boundsOver(0, 0, 3, 2);
    const reader = await readerFor(dir, bounds);
    const err = await reader.photosInBounds(bounds, { maxCells: 11 }).catch((e) => e);
    expect(err).toBeInstanceOf(TooManyCellsError);
    expect(err).toMatchObject({ name: 'TooManyCellsError', cells: 12, max: 11 });
    expect(cellUrls(dir)).toEqual([]);
    expect(MAX_BOUNDS_CELLS).toBe(400);
  });

  it('ruft höchstens 6 Zellen gleichzeitig ab', async () => {
    const cells = {};
    for (let dx = 0; dx < 5; dx++) for (let dy = 0; dy < 4; dy++) cells[`${dx},${dy}`] = [photo(`h${dx}${dy}`, 'fire_hydrant', centerOf(dx, dy))];
    const dir = directory(cells);
    const bounds = boundsOver(0, 0, 4, 3);
    const reader = await readerFor(dir, bounds);
    dir.stats.maxInFlight = 0;
    const r = await reader.photosInBounds(bounds);
    expect(r.photos).toHaveLength(20);
    expect(dir.stats.maxInFlight).toBe(6);
  });

  it('Abbruch: wirft AbortError statt Zellen als fehlgeschlagen zu melden', async () => {
    const dir = directory({ '0,0': [photo('h1', 'fire_hydrant', centerOf(0, 0))], '1,0': [photo('h2', 'fire_hydrant', centerOf(1, 0))] });
    const bounds = boundsOver(0, 0, 1, 0);
    const reader = await readerFor(dir, bounds);
    const ctrl = new AbortController();
    const pending = reader.photosInBounds(bounds, { signal: ctrl.signal });
    ctrl.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    // danach geht es normal weiter (nichts Kaputtes im Zwischenspeicher)
    expect(ids(await reader.photosInBounds(bounds))).toEqual(['h1', 'h2']);
  });

  it('bricht eine andere Abfrage dieselbe Zelle ab, lädt photosInBounds sie selbst', async () => {
    const dir = directory({ '0,0': [photo('h1', 'fire_hydrant', centerOf(0, 0))] });
    const bounds = boundsOver(0, 0, 0, 0);
    const reader = await readerFor(dir, bounds);
    const ctrl = new AbortController();
    const near = reader.photosNear({ ...centerOf(0, 0), kind: 'fire_hydrant', fetchRadiusM: 0, signal: ctrl.signal });
    const inBounds = reader.photosInBounds(bounds);
    ctrl.abort();
    await near;
    const r = await inBounds;
    expect(ids(r)).toEqual(['h1']);
    expect(r.failedCells).toEqual([]);
  });

  it('Abbruch wirkt auch, wenn eine andere Abfrage die Zelle lädt; die andere bekommt ihr Ergebnis', async () => {
    const dir = directory({ '0,0': [photo('h1', 'fire_hydrant', centerOf(0, 0))] });
    const bounds = boundsOver(0, 0, 0, 0);
    const reader = await readerFor(dir, bounds);
    const other = reader.photosInBounds(bounds); // startet den Abruf, ohne signal
    const ctrl = new AbortController();
    const mine = reader.photosInBounds(bounds, { signal: ctrl.signal }); // wartet auf denselben Abruf
    ctrl.abort();
    await expect(mine).rejects.toMatchObject({ name: 'AbortError' });
    expect(ids(await other)).toEqual(['h1']);
    expect(cellUrls(dir)).toHaveLength(1);
  });

  it('photosNear: ein abgebrochener Tipp nimmt dem nächsten das Ergebnis nicht weg', async () => {
    const dir = directory({ '0,0': [photo('h1', 'fire_hydrant', centerOf(0, 0))] });
    const reader = await readerFor(dir, boundsOver(0, 0, 0, 0));
    const q = { ...centerOf(0, 0), kind: 'fire_hydrant', fetchRadiusM: 0 };
    const ctrls = [1, 2, 3].map(() => new AbortController());
    const taps = ctrls.map((c) => reader.photosNear({ ...q, signal: c.signal }));
    ctrls[0].abort();
    ctrls[1].abort();
    expect((await taps[2]).map((p) => nameOf(p.id))).toEqual(['h1']);
    expect(await taps[0]).toEqual([]);
    expect(reader.errors).toEqual([]);
  });

  it('schon abgebrochen: kein Zellabruf und keine unbehandelte Ablehnung', async () => {
    const dir = directory({ '0,0': [photo('h1', 'fire_hydrant', centerOf(0, 0))] });
    const reader = await readerFor(dir, boundsOver(0, 0, 0, 0));
    const unhandled = [];
    const note = (error) => unhandled.push(error);
    process.on('unhandledRejection', note);
    try {
      const q = { ...centerOf(0, 0), kind: 'fire_hydrant', fetchRadiusM: 0 };
      expect(await reader.photosNear({ ...q, signal: AbortSignal.abort() })).toEqual([]);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(unhandled).toEqual([]);
      expect(cellUrls(dir)).toEqual([]);
      expect(await reader.photosNear(q)).toHaveLength(1);
    } finally {
      process.off('unhandledRejection', note);
    }
  });

  it('loadManifestsFor: bricht eine andere Abfrage das Manifest ab, wird es selbst geladen', async () => {
    const dir = directory({ '0,0': [photo('h1', 'fire_hydrant', centerOf(0, 0))] });
    const bounds = boundsOver(0, 0, 0, 0);
    const reader = new PhotoReader({ publishers: [{ name: 'FF Test', url: DIR }], fetch: dir.fetch });
    const ctrl = new AbortController();
    const first = reader.loadManifestsFor(bounds, ctrl.signal);
    const second = reader.loadManifestsFor(bounds, new AbortController().signal);
    ctrl.abort();
    await Promise.all([first, second]);
    const r = await reader.photosInBounds(bounds);
    expect(ids(r)).toEqual(['h1']);
    expect(r.failedPublishers).toEqual([]);
  });

  it('loadManifestsFor: ein Fehler bleibt gemerkt, erst retryFailed versucht es erneut', async () => {
    const dir = directory({ '0,0': [photo('h1', 'fire_hydrant', centerOf(0, 0))] });
    const bounds = boundsOver(0, 0, 0, 0);
    let calls = 0;
    const fetch = (url, init) => (++calls === 1 ? Promise.reject(new TypeError('offline')) : dir.fetch(url, init));
    const reader = new PhotoReader({ publishers: [{ name: 'FF Test', url: DIR }], fetch });
    await reader.loadManifestsFor(bounds);
    await reader.loadManifestsFor(bounds);
    expect(calls).toBe(1);
    expect((await reader.photosInBounds(bounds)).failedPublishers).toHaveLength(1);

    await reader.loadManifestsFor(bounds, undefined, { retryFailed: true });
    expect(calls).toBe(2);
    const r = await reader.photosInBounds(bounds);
    expect(ids(r)).toEqual(['h1']);
    expect(r.failedPublishers).toEqual([]);
    await reader.loadManifestsFor(bounds, undefined, { retryFailed: true }); // geladen: kein weiterer Abruf
    expect(dir.urls.filter((u) => u.endsWith('manifest.json'))).toHaveLength(1);
  });

  it('prüft Eingaben', async () => {
    const dir = directory({});
    const reader = await readerFor(dir, boundsOver(0, 0, 0, 0));
    await expect(reader.photosInBounds([1, 2, 0, 3])).rejects.toThrow('Ungültiges Rechteck');
    await expect(reader.photosInBounds([0, 0, 1, 1], { kinds: ['Bank!'] })).rejects.toThrow('Unbekannte Art');
    expect(await reader.photosInBounds([0, 0, 1, 1])).toEqual({ photos: [], cells: [], failedCells: [], failedPublishers: [] });
  });

  it('nennt Verzeichnisse im Rechteck, deren Manifest fehlt; gewollt übergangene Testverzeichnisse nicht', async () => {
    const dir = directory({ '0,0': [photo('h1', 'fire_hydrant', centerOf(0, 0))] });
    const bounds = boundsOver(0, 0, 0, 0);
    const kaputt = 'https://kaputt.example.org/';
    const testDir = 'https://test.example.org/';
    const fern = 'https://fern.example.org/';
    const fetch = (url, init) => {
      if (url === `${kaputt}manifest.json`) return Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
      if (url === `${testDir}manifest.json`) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ format: 'open-object-photos/1', publisher: 'T', contact: 'x@example.org', license: 'CC0-1.0', zoom: 18, test: true, cells: {} })
        });
      }
      return dir.fetch(url, init);
    };
    const reader = new PhotoReader({
      publishers: [
        { name: 'FF Test', url: DIR },
        { name: 'Kaputt', url: kaputt, bbox: bounds },
        { name: 'Test', url: testDir },
        { name: 'Fern', url: fern, bbox: [0, 0, 1, 1] }
      ],
      fetch
    });
    await reader.loadManifestsFor(bounds);
    const r = await reader.photosInBounds(bounds);
    expect(ids(r)).toEqual(['h1']);
    expect(r.failedPublishers).toEqual([{ url: kaputt, name: 'Kaputt', bbox: bounds }]);

    // Ohne loadManifestsFor ist noch kein Manifest da: alle Verzeichnisse im Rechteck gelten als fehlend
    const fresh = new PhotoReader({ publishers: [{ name: 'FF Test', url: DIR }], fetch: dir.fetch });
    expect((await fresh.photosInBounds(bounds)).failedPublishers.map((p) => p.name)).toEqual(['FF Test']);
  });
});
