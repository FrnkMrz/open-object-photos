import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPlaces, cellCenter, gitBlobSha, loadPreviousPlaces, placeFromAddress, PLACES_FORMAT, USER_AGENT } from '../packages/publish/places.js';
import { cellKey, cellOf } from '../packages/core/geo.js';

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
  });
  it('räumt Steuerzeichen und Unsinn weg', () => {
    expect(placeFromAddress({ city: ' A\u0007b ', country_code: 'xyz', country: 5 })).toEqual({ municipality: 'Ab' });
    expect(placeFromAddress(null)).toEqual({});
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
    expect(calls).toHaveLength(1);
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
    expect(n).toBe(2);
    expect(waits).toEqual([1100]);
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
      return json({ format: PLACES_FORMAT, cells: { '1/2': { municipality: 'A', evil: '<x>' }, bad: { municipality: 'B' } } });
    };
    expect(await loadPreviousPlaces({ publicRepo: 'ff-x/fotos', fetch })).toEqual({ '1/2': { municipality: 'A' } });
    expect(seen).toBe('https://raw.githubusercontent.com/ff-x/fotos/main/places.json');
  });
  it('leerer Cache bei 404, Fehler, fremdem Format oder ohne Repo', async () => {
    expect(await loadPreviousPlaces({ publicRepo: 'a/b', fetch: async () => json({}, 404) })).toEqual({});
    expect(await loadPreviousPlaces({ publicRepo: 'a/b', fetch: async () => json({}, 500) })).toEqual({});
    expect(await loadPreviousPlaces({ publicRepo: 'a/b', fetch: async () => json({ format: 'x', cells: {} }) })).toEqual({});
    expect(await loadPreviousPlaces({ publicRepo: undefined, fetch: async () => json({}) })).toEqual({});
  });
});
