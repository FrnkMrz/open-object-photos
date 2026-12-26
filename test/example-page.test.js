// Beispielverzeichnis der Seite site/example: gebaut wie bei der Veröffentlichung, gelesen wie auf der Seite.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildDirectory } from '../packages/builder/build.js';
import { PhotoReader } from '../packages/reader/index.js';

const BASE = 'https://verein.example/fotos/';
const BOUNDS = [11.09, 49.463, 11.097, 49.468];
let dir;
let reader;

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'oop-walk-'));
  await buildDirectory({ sourceDir: path.resolve(import.meta.dirname, '../examples/walk-source'), outDir: dir });
  reader = new PhotoReader({
    publishers: [{ name: 'Wanderverein', url: BASE, test: true }],
    includeTest: true,
    fetch: async (url) => new Response(await readFile(path.join(dir, String(url).slice(BASE.length))))
  });
  await reader.loadManifestsFor(BOUNDS);
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe('Beispielseite', () => {
  it('kommt ohne Feuerwehr-Arten aus und bringt die Anzeigenamen mit', () => {
    expect(Object.fromEntries(reader.availableKinds().map((k) => [k.kind, k.label]))).toEqual({
      bench: 'Sitzbank', guidepost: 'Wegweiser', photo: null, tower: 'Turm', tree: 'Baum', viewpoint: 'Aussichtspunkt'
    });
  });

  it('liefert für den Kartenausschnitt alle Fotos', async () => {
    const { photos, failedCells, failedPublishers } = await reader.photosInBounds(BOUNDS, { kinds: 'all' });
    expect(photos).toHaveLength(8);
    expect([failedCells, failedPublishers]).toEqual([[], []]);
  });

  it('findet beide Turmbilder am Turm, mit dem Weg zur Kamera', async () => {
    const { photos } = await reader.photosInBounds(BOUNDS, { kinds: ['tower'] });
    const hits = await reader.photosNear({ ...photos[0].object, kinds: ['tower'] });
    expect(hits.map((p) => Math.round(p.cameraDistanceM)).sort((a, b) => a - b)).toEqual([120, 125]);
    expect(hits.every((p) => p.distanceM < 1)).toBe(true);
  });

  it('nennt das Verzeichnis, das der Seitenbau anlegt', async () => {
    const page = await readFile(new URL('../site/example/example.js', import.meta.url), 'utf8');
    const build = await readFile(new URL('../scripts/build-site.mjs', import.meta.url), 'utf8');
    expect(page).toContain("'../examples/walk/'");
    expect(build).toContain("'examples/walk')");
  });
});
