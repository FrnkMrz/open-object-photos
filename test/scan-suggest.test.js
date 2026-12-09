import { describe, expect, it } from 'vitest';
import { countText, coverage, hintBoxes, remainingBlocks, suggestRects } from '../packages/scan/suggest.js';
import { runScan } from '../packages/scan/pipeline.js';

const plate = { type: 'plate', level: 'block', score: 0.9, box: { x: 100, y: 50, w: 40, h: 10 } };
const smallFace = { type: 'face', level: 'hint', score: 0.6, box: { x: 10, y: 10, w: 8, h: 8 } };
const nsfw = { type: 'nsfw', level: 'block', score: 0.8 };

describe('Schwärz-Vorschläge', () => {
  it('rechnet sperrende Befunde in Originalkoordinaten um, mit Rand, auf das Bild begrenzt', () => {
    // geprüft auf halber Größe: scale 0.5
    const [r] = suggestRects([plate, smallFace, nsfw], 0.5, 1000, 1000);
    expect(r).toMatchObject({ auto: true, type: 'plate' });
    expect(r.x).toBeCloseTo(200 - 8);
    expect(r.y).toBeCloseTo(100 - 2);
    expect(r.w).toBeCloseTo(80 + 16);
    expect(r.h).toBeCloseTo(20 + 4);
    const edge = suggestRects([{ ...plate, box: { x: 0, y: 0, w: 40, h: 10 } }], 1, 30, 30)[0];
    expect(edge).toMatchObject({ x: 0, y: 0, w: 30, h: 11 });
  });

  it('Hinweise werden nur umrandet, anzüglich hat keine Box', () => {
    expect(suggestRects([smallFace], 1, 100, 100)).toEqual([]);
    expect(hintBoxes([smallFace, nsfw], 0.5)).toEqual([{ x: 20, y: 20, w: 16, h: 16, type: 'face' }]);
  });
});

describe('Vor dem Übernehmen', () => {
  const result = { findings: [plate, smallFace] };

  it('Vorschlag gesetzt: nichts offen', () => {
    const rects = suggestRects(result.findings, 0.5, 1000, 1000);
    expect(remainingBlocks(result, rects, 0.5)).toEqual({ nsfw: false, open: [] });
  });

  it('Vorschlag entfernt: Kennzeichen offen, Hinweise zählen nie', () => {
    expect(remainingBlocks(result, [], 0.5).open).toEqual([plate]);
  });

  it('von Hand geschwärzt, auch aus zwei Flächen: zählt als geschwärzt', () => {
    const halves = [
      { x: 195, y: 95, w: 45, h: 30 },
      { x: 238, y: 95, w: 50, h: 30 }
    ];
    expect(remainingBlocks(result, halves, 0.5).open).toEqual([]);
    expect(remainingBlocks(result, halves.slice(0, 1), 0.5).open).toEqual([plate]);
  });

  it('anzüglich lässt sich nicht wegschwärzen', () => {
    const full = [{ x: 0, y: 0, w: 5000, h: 5000 }];
    expect(remainingBlocks({ findings: [nsfw] }, full, 1)).toEqual({ nsfw: true, open: [] });
  });

  it('coverage zählt Überlappungen nicht doppelt', () => {
    const box = { x: 0, y: 0, w: 10, h: 10 };
    expect(coverage(box, [{ x: 0, y: 0, w: 5, h: 10 }, { x: 0, y: 0, w: 5, h: 10 }])).toBeCloseTo(0.5, 1);
  });

  it('countText', () => {
    expect(countText([{ type: 'plate' }, { type: 'person' }, { type: 'person' }])).toBe('1 Kennzeichen, 2 Personen');
  });
});

describe('Ablauf pipeline.js', () => {
  it('ruft jedes Modell wie im Check auf: anzüglich 1×, Gesicht/Kennzeichen 5× (ganz + 4 Ausschnitte), Objekte 1×', async () => {
    const calls = [];
    const crop = async (r, nw, nh) => new Uint8Array(nw * nh * 3).fill(128);
    const empty = (n) => ({ data: new Float32Array(n) });
    const infer = async (kind, data, size) => {
      calls.push([kind, data.length, size]);
      if (kind === 'nsfw') return { first: { data: new Float32Array([5, -5]) } };
      if (kind === 'face') {
        const out = {};
        for (const s of [8, 16, 32]) {
          const n = (size / s) ** 2;
          Object.assign(out, { [`cls_${s}`]: empty(n), [`obj_${s}`]: empty(n), [`bbox_${s}`]: empty(n * 4) });
        }
        return out;
      }
      if (kind === 'plate') return { first: { data: new Float32Array([0, 300, 300, 340, 312, 0, 0.9]) } };
      return { first: empty(8400 * 85) };
    };
    const r = await runScan({ width: 800, height: 600, crop, infer });
    const count = (k) => calls.filter((c) => c[0] === k).length;
    expect([count('nsfw'), count('face'), count('plate'), count('objects')]).toEqual([1, 5, 5, 1]);
    expect(calls.find((c) => c[0] === 'nsfw')).toEqual(['nsfw', 3 * 224 * 224, 224]);
    expect(r.nsfw).toBeLessThan(0.01);
    expect(r.blocked).toBe(true); // Kennzeichen 90 %
    expect(r.findings.every((f) => f.type === 'plate')).toBe(true);
  });
});
