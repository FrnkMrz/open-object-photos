import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { buildMiniMaps, MAP_H, MAP_W, miniMapName, tilesFor, USER_AGENT, worldPx } from '../packages/publish/minimap.js';
import { renderIndexPage } from '../packages/publish/index-page.js';

const tilePng = await sharp({ create: { width: 256, height: 256, channels: 3, background: '#88aa88' } }).png().toBuffer();
const ok = (buf) => ({ ok: true, status: 200, arrayBuffer: async () => buf });
const group = (id, pts) => ({ id, label: 'Hydrant · X', pos: { lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length, lon: pts.reduce((s, p) => s + p.lon, 0) / pts.length }, items: pts });

describe('Kartenbilder', () => {
  it('Weltpixel und Kacheln decken das Bild ab', () => {
    const c = { lat: 49.5416, lon: 11.3366 };
    const tiles = tilesFor(c);
    expect(tiles.length).toBeGreaterThanOrEqual(4);
    expect(tiles.length).toBeLessThanOrEqual(6);
    const p = worldPx(c.lat, c.lon, 18);
    expect(Math.floor(p.x / 256)).toBe(139327);
    for (const t of tiles) {
      expect(t.left).toBeLessThan(MAP_W);
      expect(t.top).toBeLessThan(MAP_H);
    }
  });
  it('Name hängt nur von den Punkten ab', () => {
    const a = miniMapName({ lat: 1, lon: 2 }, [{ lat: 1, lon: 2 }, { lat: 1.00001, lon: 2 }]);
    expect(a).toMatch(/^maps\/[0-9a-f]{16}\.webp$/);
    expect(miniMapName({ lat: 1, lon: 2 }, [{ lat: 1.00001, lon: 2 }, { lat: 1, lon: 2 }])).toBe(a);
    expect(miniMapName({ lat: 1, lon: 2 }, [{ lat: 1, lon: 2 }])).not.toBe(a);
  });
  it('zeichnet neue Bilder mit eigener Kennung, übernimmt vorhandene, hält das Limit', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'oop-map-'));
    const calls = [];
    const g1 = group('o:a', [{ lat: 49.5416, lon: 11.3366 }, { lat: 49.54162, lon: 11.3366 }]);
    const g2 = group('o:b', [{ lat: 49.5, lon: 11.3 }, { lat: 49.50002, lon: 11.3 }]);
    const g3 = group('o:c', [{ lat: 49.6, lon: 11.3 }, { lat: 49.60002, lon: 11.3 }]);
    const fetch = async (url, init) => {
      calls.push({ url, ua: init?.headers?.['User-Agent'] });
      if (url.startsWith('https://pages.example/')) return url.endsWith(miniMapName(g2.pos, g2.items)) ? ok(Buffer.from('alt')) : { ok: false, status: 404 };
      return ok(tilePng);
    };
    const r = await buildMiniMaps({ groups: [g1, g2, g3, { id: 'o:single', items: [] }], outDir: dir, previousBase: 'https://pages.example/', fetch, maxNew: 1 });
    expect(Object.keys(r).sort()).toEqual(['o:a', 'o:b']);
    expect(readFileSync(path.join(dir, r['o:b']), 'utf8')).toBe('alt');
    const meta = await sharp(path.join(dir, r['o:a'])).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', MAP_W, MAP_H]);
    const tileCalls = calls.filter((c) => c.url.startsWith('https://tile.openstreetmap.org/18/'));
    expect(tileCalls.length).toBe(tilesFor(g1.pos).length);
    expect(tileCalls.every((c) => c.ua === USER_AGENT)).toBe(true);
  });
  it('bricht bei 429 ab und liefert, was da ist', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'oop-map-'));
    let n = 0;
    const fetch = async () => (n++, { ok: false, status: 429 });
    const r = await buildMiniMaps({ groups: [group('o:a', [{ lat: 49.5, lon: 11.3 }]), group('o:b', [{ lat: 49.6, lon: 11.3 }])], outDir: dir, fetch });
    expect(r).toEqual({});
    expect(n).toBe(1);
  });
});

describe('Popup auf der Seite', () => {
  const manifest = { publisher: 'FF', contact: 'a@b.de', license: 'CC0-1.0', zoom: 18, updated: '2026-12-07T17:10:00Z' };
  const cells = [{ cell: '1/2', photos: [{ id: 'aa', kind: 'fire_hydrant', lat: 49.5, lon: 11.3, date: '2026-12-05' }, { id: 'ab', kind: 'fire_hydrant', lat: 49.50005, lon: 11.3, date: '2026-12-06' }] }];
  it('mit Kartenbild: Knopf öffnet Popup ohne Skript, darin Link zur großen Karte', () => {
    const html = renderIndexPage(manifest, cells, { miniMaps: { 'o:fire_hydrant:aa': 'maps/0123456789abcdef.webp' } });
    expect(html).not.toMatch(/<script/);
    expect(html).toContain('<button type="button" class="mapbtn" popovertarget="map-1">Karte</button>');
    expect(html).toContain('<div popover id="map-1" class="mappop">');
    expect(html).toContain('<img src="maps/0123456789abcdef.webp"');
    expect(html).toContain('<a href="https://openfiremap.org/#19/49.50003/11.30000">Große Karte öffnen</a>');
    expect(html).toContain('popovertargetaction="hide"');
  });
  it('ohne Bild (oder mit unsauberem Pfad): nur der Link', () => {
    for (const miniMaps of [undefined, { 'o:fire_hydrant:aa': 'https://evil.example/x.webp' }]) {
      const html = renderIndexPage(manifest, cells, { miniMaps });
      expect(html).not.toContain('popover');
      expect(html).toContain('<a href="https://openfiremap.org/#19/49.50003/11.30000">Karte</a>');
    }
  });

  it('Foto-Link „Karte“: Popup je Foto, nur einmal im Dokument trotz mehrerer Ansichten', () => {
    const id = '0123456789abcdef';
    const html = renderIndexPage(manifest, [{ cell: '1/2', photos: [{ id, kind: 'fire_hydrant', lat: 49.5, lon: 11.3, date: '2026-12-05' }] }], { miniMaps: { [`photo:${id}`]: 'maps/fedcba9876543210.webp' } });
    expect(html).toContain(`<button type="button" class="mapbtn" popovertarget="pm-${id}">Karte</button>`);
    expect(html.split(`<div popover id="pm-${id}"`).length - 1).toBe(1);
    expect(html.split(`popovertarget="pm-${id}">Karte`).length - 1).toBeGreaterThan(1);
    expect(html).toContain('Blauer Punkt: Aufnahmeort des Fotos');
    expect(html).not.toContain('<a href="https://openfiremap.org/#19/49.5/11.3">Karte</a>');
  });
});
