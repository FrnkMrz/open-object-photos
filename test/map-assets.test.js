import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { writeMapAssets } from '../packages/publish/map-assets.js';

describe('writeMapAssets', () => {
  let dir;
  afterEach(() => rm(dir, { recursive: true, force: true }));
  it('kopiert Kartenskript und Leaflet mit Lizenz, Skript mit Inhaltsversion', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'oop-map-'));
    const r = await writeMapAssets(dir);
    expect(r.leaflet).toMatch(/^vendor\/leaflet-\d+\.\d+\.\d+\/$/);
    expect(r.script).toMatch(/^map\.js\?v=[0-9a-f]{12}$/);
    for (const f of ['leaflet.js', 'leaflet.css', 'LICENSE']) expect((await stat(path.join(dir, r.leaflet, f))).size).toBeGreaterThan(100);
    expect(await readFile(path.join(dir, 'map.js'), 'utf8')).toContain('tile.openstreetmap.org');
    // Leser für die roten Objektpunkte: eine gebündelte Datei, exportiert loadObjects, keine losen Paket-Importe mehr
    expect(r.objects).toMatch(/^objects\.js\?v=[0-9a-f]{12}$/);
    const objects = await readFile(path.join(dir, 'objects.js'), 'utf8');
    expect(objects).toContain('loadObjects');
    expect(objects).not.toMatch(/from\s*["']pmtiles["']/);
  });
});
