import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPlaces, cellCenter, gitBlobSha, loadOverrides, loadPreviousPlaces, placeFromAddress, PLACES_FORMAT, PLACES_METHOD, reverseGeocode, USER_AGENT } from '../packages/publish/places.js';
import { cellKey, cellOf } from '../packages/core/geo.js';
import { formatOverrides, parseOverrides } from '../packages/core/place-overrides.js';

const json = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
const noSleep = async () => {};

describe('gitBlobSha', () => {
  it('stimmt mit git hash-object überein', () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0, 1, 2, 3, 0xff, 0xd9]);
    const dir = mkdtempSync(path.join(tmpdir(), 'oop-blob-'));
    const f = path.join(dir, 'x.jpg');
    writeFileSync(f, bytes);
    expect(gitBlobSha(bytes)).toBe(execFileSync('git', ['hash-object', f], { encoding: 'utf8' }).trim());
  });
});

describe('placeFromAddress', () => {
  it('Dorf in einer Gemeinde: Gemeinde und Ortsteil', () => {
    expect(placeFromAddress({ village: 'Rollhofen', municipality: 'Neunkirchen am Sand', state: 'Bayern', country: 'Deutschland', country_code: 'DE' })).toEqual({
      cc: 'de',
      country: 'Deutschland',
      region: 'Bayern',
      municipality: 'Neunkirchen am Sand',
      locality: 'Rollhofen'
    });
  });
  it('Stadt mit Stadtteil; Stadt ohne Teil hat keinen Ortsteil', () => {
    expect(placeFromAddress({ city: 'Nürnberg', suburb: 'Gostenhof' })).toEqual({ municipality: 'Nürnberg', locality: 'Gostenhof' });
    expect(placeFromAddress({ town: 'Lauf', country: 'Deutschland' })).toEqual({ country: 'Deutschland', municipality: 'Lauf' });
    expect(placeFromAddress({ hamlet: 'Lohmühle', village: 'Hedersdorf', city: 'Schnaittach' }, 'Schnaittach')).toEqual({ municipality: 'Schnaittach', locality: 'Hedersdorf' });
  });
  it('Gemeinde aus der Verwaltungsgrenze geht vor, Dorf vor Weiler', () => {
    expect(placeFromAddress({ hamlet: 'Wolfshöhe', village: 'Rollhofen' }, 'Neunkirchen am Sand')).toEqual({ municipality: 'Neunkirchen am Sand', locality: 'Rollhofen' });
    // Zelle im Hauptort: kein Ortsteil, weder der Nachbarmarkt noch ein naher Weiler
    expect(placeFromAddress({ town: 'Schnaittach', village: 'Neunkirchen am Sand', hamlet: 'Wolfshöhe' }, 'Neunkirchen am Sand')).toEqual({ municipality: 'Neunkirchen am Sand' });
  });
  it('räumt Steuerzeichen und Unsinn weg', () => {
    expect(placeFromAddress({ city: ' A\u0007b ', country_code: 'xyz', country: 5 })).toEqual({ municipality: 'Ab' });
    expect(placeFromAddress(null)).toEqual({});
  });
});

describe('reverseGeocode', () => {
  it('fragt Gemeinde (zoom=10) und Adresse (zoom=16), mit Pause dazwischen', async () => {
    const urls = [];
    let waited = 0;
    const fetch = async (url) => {
      urls.push(url);
      return url.includes('zoom=10')
        ? json({ category: 'boundary', type: 'administrative', name: 'Neunkirchen am Sand', address: { village: 'Neunkirchen am Sand', state: 'Bayern', country: 'Deutschland', country_code: 'de' } })
        : json({ address: { hamlet: 'Wolfshöhe', village: 'Rollhofen', county: 'Landkreis Nürnberger Land', country: 'Deutschland', country_code: 'de' } });
    };
    const r = await reverseGeocode({ lat: 49.52, lon: 11.31, fetch, wait: async () => waited++ });
    expect(urls.map((u) => /zoom=(\d+)/.exec(u)[1])).toEqual(['10', '16']);
    expect(waited).toBe(1);
    expect(r).toEqual({ cc: 'de', country: 'Deutschland', region: 'Bayern', municipality: 'Neunkirchen am Sand', locality: 'Rollhofen' });
  });
  it('ohne Verwaltungsgrenze gilt die Adresse', async () => {
    const fetch = async (url) => (url.includes('zoom=10') ? json({ category: 'place', type: 'hamlet', name: 'X' }) : json({ address: { city: 'Nürnberg', suburb: 'Schweinau' } }));
    expect(await reverseGeocode({ lat: 49.4, lon: 11.0, fetch })).toEqual({ municipality: 'Nürnberg', locality: 'Schweinau' });
  });
  it('übernimmt aus der Gemeinde-Abfrage keine Ortsteile', async () => {
    const fetch = async (url) =>
      url.includes('zoom=10')
        ? json({ category: 'place', type: 'village', name: 'X', address: { village: 'X', state: 'Bayern', country_code: 'de' } })
        : json({ address: { city: 'Nürnberg', suburb: 'Schweinau' } });
    expect(await reverseGeocode({ lat: 49.4, lon: 11.0, fetch })).toEqual({ cc: 'de', region: 'Bayern', municipality: 'Nürnberg', locality: 'Schweinau' });
  });
});

describe('cellCenter', () => {
  it('liegt in der Zelle', () => {
    const key = cellKey(cellOf(49.5, 11.3));
    const c = cellCenter(key);
    expect(cellKey(cellOf(c.lat, c.lon))).toBe(key);
  });
});

describe('buildPlaces', () => {
  const photo = (lat, lon, b = 1) => ({ rel: `photos/fire_hydrant/x${b}.jpg`, kind: 'fire_hydrant', lat, lon, bytes: new Uint8Array([b]) });

  it('fragt nur Zellen ohne Cache, eine pro Zelle, mit eigener Kennung', async () => {
    const calls = [];
    const fetch = async (url, init) => {
      calls.push({ url, ua: init.headers['User-Agent'] });
      return json({ address: { village: 'Dorf', municipality: 'Gemeinde', country: 'Deutschland', country_code: 'de' } });
    };
    const a = photo(49.5, 11.3, 1);
    const b = photo(49.50001, 11.30001, 2); // gleiche Zelle
    const c = photo(48.1, 11.5, 3);
    const cachedKey = cellKey(cellOf(c.lat, c.lon));
    const r = await buildPlaces({ published: [a, b, c], previous: { [cachedKey]: { municipality: 'München' } }, fetch, sleep: noSleep });
    expect(calls).toHaveLength(2);
    expect(calls[0].ua).toBe(USER_AGENT);
    expect(calls[0].url).toMatch(/^https:\/\/nominatim\.openstreetmap\.org\/reverse\?format=jsonv2&lat=/);
    expect(r.format).toBe(PLACES_FORMAT);
    expect(r.cells[cachedKey]).toEqual({ municipality: 'München' });
    expect(r.cells[cellKey(cellOf(a.lat, a.lon))]).toMatchObject({ municipality: 'Gemeinde', locality: 'Dorf' });
    expect(r.files[gitBlobSha(a.bytes)]).toEqual({ cell: cellKey(cellOf(a.lat, a.lon)), kind: 'fire_hydrant', lat: a.lat, lon: a.lon });
    expect(Object.keys(r.files)).toHaveLength(3);
  });

  it('wartet zwischen Anfragen, hält das Limit ein und bricht bei 429 ab', async () => {
    const waits = [];
    let n = 0;
    const published = [photo(49, 11, 1), photo(50, 11, 2), photo(51, 11, 3), photo(52, 11, 4)];
    const r1 = await buildPlaces({ published, fetch: async () => (n++, json({ address: { city: 'X' } })), sleep: async (ms) => waits.push(ms), maxLookups: 2 });
    expect(n).toBe(4); // 2 Zellen × 2 Abfragen
    expect(waits).toEqual([1100, 1100, 1100]);
    expect(Object.keys(r1.cells)).toHaveLength(2);

    n = 0;
    const r2 = await buildPlaces({ published, fetch: async () => (n++, json({}, 429)), sleep: noSleep });
    expect(n).toBe(1);
    expect(r2.cells).toEqual({});
    expect(Object.keys(r2.files)).toHaveLength(4);
  });

  it('übersteht Netzfehler einzelner Zellen', async () => {
    let n = 0;
    const fetch = async () => {
      if (n++ === 0) throw new Error('offline');
      return json({ address: { town: 'Y' } });
    };
    const r = await buildPlaces({ published: [photo(49, 11, 1), photo(50, 11, 2)], fetch, sleep: noSleep });
    expect(Object.values(r.cells)).toEqual([{ municipality: 'Y' }]);
  });
});

describe('loadPreviousPlaces', () => {
  it('liest die letzte places.json aus dem öffentlichen Repo', async () => {
    let seen;
    const fetch = async (url) => {
      seen = url;
      return json({ format: PLACES_FORMAT, method: PLACES_METHOD, cells: { '1/2': { municipality: 'A', evil: '<x>' }, bad: { municipality: 'B' } } });
    };
    expect(await loadPreviousPlaces({ publicRepo: 'ff-x/fotos', fetch })).toEqual({ '1/2': { municipality: 'A' } });
    expect(seen).toBe('https://raw.githubusercontent.com/ff-x/fotos/main/places.json');
  });
  it('leerer Cache bei 404, Fehler, fremdem Format oder ohne Repo', async () => {
    expect(await loadPreviousPlaces({ publicRepo: 'a/b', fetch: async () => json({}, 404) })).toEqual({});
    expect(await loadPreviousPlaces({ publicRepo: 'a/b', fetch: async () => json({}, 500) })).toEqual({});
    expect(await loadPreviousPlaces({ publicRepo: 'a/b', fetch: async () => json({ format: 'x', cells: {} }) })).toEqual({});
    // älteres Verfahren (ohne method): neu fragen
    expect(await loadPreviousPlaces({ publicRepo: 'a/b', fetch: async () => json({ format: PLACES_FORMAT, cells: { '1/2': { municipality: 'A' } } }) })).toEqual({});
    expect(await loadPreviousPlaces({ publicRepo: undefined, fetch: async () => json({}) })).toEqual({});
  });
});

describe('Von Hand gewählte Orte (orte.json)', () => {
  const HEDERSDORF = { cc: 'de', country: 'Deutschland', municipality: 'Schnaittach', locality: 'Hedersdorf' };

  it('gehen vor Cache und Nominatim und stehen in manual', async () => {
    const photo = { rel: 'x', kind: 'fire_hydrant', lat: 49.557352, lon: 11.340036, bytes: new Uint8Array([1]) };
    const key = cellKey(cellOf(photo.lat, photo.lon, 18));
    const fetch = async () => {
      throw new Error('darf nicht fragen');
    };
    const r = await buildPlaces({ published: [photo], previous: { [key]: { municipality: 'Schnaittach', locality: 'Lohmühle' } }, overrides: { [key]: HEDERSDORF, '1/1': HEDERSDORF }, fetch, sleep: noSleep });
    expect(r.cells).toEqual({ [key]: HEDERSDORF });
    expect(r.manual).toEqual([key]);
  });
  it('werden nicht als Cache übernommen: fällt die Wahl weg, gilt wieder Nominatim', async () => {
    const data = { format: PLACES_FORMAT, method: PLACES_METHOD, cells: { '1/2': { municipality: 'A' }, '3/4': HEDERSDORF }, manual: ['3/4'] };
    expect(await loadPreviousPlaces({ publicRepo: 'ff-x/fotos', fetch: async () => json(data) })).toEqual({ '1/2': { municipality: 'A' } });
  });
  it('lesen und schreiben, ungültige Einträge fallen weg', () => {
    const cells = { '3/4': HEDERSDORF, '1/2': { municipality: 'A' } };
    expect(parseOverrides(formatOverrides(cells))).toEqual(cells);
    expect(parseOverrides(formatOverrides({}))).toEqual({});
    expect(parseOverrides(formatOverrides({ x: HEDERSDORF, '1/2': { locality: 'ohne Gemeinde' }, '5/6': { municipality: ' B\n', evil: 'x' } }))).toEqual({ '5/6': { municipality: 'B' } });
    expect(() => parseOverrides('{')).toThrow(/JSON/);
    expect(() => parseOverrides('{"format":"x","cells":{}}')).toThrow(/Format/);
  });
  it('fehlende Datei ist in Ordnung, eine kaputte bricht das Veröffentlichen nicht ab', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'oop-orte-'));
    const lines = [];
    const o = { sourceDir: dir, log: (m) => lines.push(m) };
    expect(await loadOverrides(o)).toEqual({});
    expect(lines).toEqual([]);
    writeFileSync(path.join(dir, 'orte.json'), formatOverrides({ '3/4': HEDERSDORF }));
    expect(await loadOverrides(o)).toEqual({ '3/4': HEDERSDORF });
    writeFileSync(path.join(dir, 'orte.json'), 'kaputt');
    expect(await loadOverrides(o)).toEqual({});
    expect(lines[0]).toMatch(/^::warning::/);
  });
});
