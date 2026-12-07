import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodeHeic } from '../packages/redact/heic-decode.js';
import { extractSourceInfo } from '../packages/redact/core.js';

// Kleines HEIC (640×480) mit GPS, erzeugt mit macOS sips aus examples/test-source/photos/fire_hydrant/hydrant-a.jpg
const bytes = new Uint8Array(readFileSync(new URL('./fixtures/hydrant-gps.heic', import.meta.url)));
const load = () => import('libheif-js/libheif-wasm/libheif-bundle.mjs').then((m) => m.default());

// Node hat weder ImageData noch createImageBitmap: schlanke Stellvertreter, das Bitmap ist hier einfach die ImageData
const saved = {};
beforeAll(() => {
  saved.ImageData = globalThis.ImageData;
  saved.createImageBitmap = globalThis.createImageBitmap;
  globalThis.ImageData = class {
    constructor(width, height) {
      Object.assign(this, { width, height, data: new Uint8ClampedArray(width * height * 4) });
    }
  };
  globalThis.createImageBitmap = async (data) => data;
});
afterAll(() => Object.assign(globalThis, saved));

describe('decodeHeic', () => {
  it('dekodiert ein HEIC-Foto in voller Größe', async () => {
    const bmp = await decodeHeic(bytes, { load });
    expect([bmp.width, bmp.height]).toEqual([640, 480]);
    // Pixel wirklich gefüllt (Testfoto ist überwiegend rot) und deckend
    const [r, g, b, a] = bmp.data;
    expect(r).toBeGreaterThan(150);
    expect(g + b).toBeLessThan(120);
    expect(a).toBe(255);
  });

  it('Position steht weiter in den Bytes (unabhängig vom Dekodieren)', () => {
    const s = extractSourceInfo(bytes);
    expect(s.hasGps).toBe(true);
    expect(s.lat).toBeCloseTo(49.45395, 5);
    expect(s.lon).toBeCloseTo(11.07755, 5);
  });

  it('kaputte Datei: Fehler statt Hängen', async () => {
    await expect(decodeHeic(new Uint8Array([0, 1, 2, 3]), { load })).rejects.toThrow();
  });
});
