import { describe, expect, it } from 'vitest';
import {
  COCO,
  decodePlates,
  decodeYolox,
  decodeYunet,
  iou,
  letterbox,
  mostlyInside,
  nms,
  nsfwProbability,
  tiles,
  toImage,
  touchesCut
} from '../packages/scan/decode.js';
import { applyOverride, DEFAULT_RULES, evaluate } from '../packages/scan/rules.js';
import { MODELS } from '../packages/scan/models.js';

const box = (x1, y1, x2, y2, score = 0.9) => ({ x1, y1, x2, y2, score });

describe('Geometrie', () => {
  it('letterbox: Hochformat oben links bzw. mittig', () => {
    expect(letterbox(900, 1600, 640)).toMatchObject({ nw: 360, nh: 640, left: 0, top: 0, r: 0.4 });
    expect(letterbox(900, 1600, 640, true)).toMatchObject({ nw: 360, nh: 640, left: 140, top: 0 });
  });
  it('toImage rechnet zurück, mit Versatz des Ausschnitts', () => {
    const lb = letterbox(900, 1600, 640, true);
    expect(toImage(box(140, 0, 500, 640), lb, 10, 20)).toMatchObject({ x1: 10, y1: 20, x2: 910, y2: 1620 });
  });
  it('iou und nms', () => {
    expect(iou(box(0, 0, 10, 10), box(5, 0, 15, 10))).toBeCloseTo(1 / 3);
    const kept = nms([box(0, 0, 10, 10, 0.5), box(1, 0, 11, 10, 0.9), box(50, 50, 60, 60, 0.4)], 0.45);
    expect(kept.map((b) => b.score)).toEqual([0.9, 0.4]);
  });
  it('tiles: 2×2 mit Überlappung deckt das Bild ab', () => {
    const t = tiles(1000, 800);
    expect(t).toHaveLength(4);
    expect(Math.max(...t.map((r) => r.left + r.width))).toBe(1000);
    expect(Math.max(...t.map((r) => r.top + r.height))).toBe(800);
    expect(t[0].width).toBeGreaterThan(500);
  });
  it('mostlyInside verwirft Boxen im grauen Rand', () => {
    const lb = letterbox(1600, 900, 640, true); // Inhalt y 140…500
    expect(mostlyInside(box(0, 300, 100, 340), lb)).toBe(true);
    expect(mostlyInside(box(0, 450, 100, 560), lb)).toBe(false);
  });
  it('touchesCut: nur innere Schnittkanten zählen', () => {
    const region = { left: 0, top: 0, width: 500, height: 400 };
    expect(touchesCut(box(10, 300, 100, 399), region, 1000, 800)).toBe(true); // unten innen geschnitten
    expect(touchesCut(box(0, 0, 100, 50), region, 1000, 800)).toBe(false); // Bildrand oben links
    expect(touchesCut(box(10, 10, 100, 50), { left: 0, top: 0, width: 1000, height: 800 }, 1000, 800)).toBe(false);
  });
});

describe('Modellausgaben lesen', () => {
  it('YuNet: Wert = Wurzel(cls·obj), Box aus Rasterzelle', () => {
    const n8 = 80 * 80;
    const out = {};
    for (const s of [8, 16, 32]) {
      const n = (640 / s) ** 2;
      out[`cls_${s}`] = { data: new Float32Array(n) };
      out[`obj_${s}`] = { data: new Float32Array(n) };
      out[`bbox_${s}`] = { data: new Float32Array(n * 4) };
    }
    const i = 2 * 80 + 3; // Zeile 2, Spalte 3
    out.cls_8.data[i] = 0.81;
    out.obj_8.data[i] = 1;
    out.bbox_8.data.set([0.5, 0.5, Math.log(4), Math.log(5)], i * 4);
    const [b] = decodeYunet(out, { minScore: 0.5 });
    expect(b.score).toBeCloseTo(0.9);
    expect(b.x1).toBeCloseTo((3.5 - 2) * 8);
    expect(b.y2).toBeCloseTo((2.5 + 2.5) * 8);
    expect(n8).toBe(6400);
  });
  it('YOLOX: Person und Auto, Wert = obj·Klasse', () => {
    const data = new Float32Array(8400 * 85);
    const put = (i, k, obj, cls) => {
      data.set([0.5, 0.5, Math.log(2), Math.log(3), obj], i * 85);
      data[i * 85 + 5 + k] = cls;
    };
    put(81, COCO.person, 0.9, 0.9); // Schrittweite 8, Zeile 1, Spalte 1
    put(100, COCO.car, 0.8, 0.5); // 0.4
    put(200, 16, 0.9, 0.9); // Hund: nicht gefragt
    const r = decodeYolox(data, { minScore: 0.3 });
    expect(r.map((b) => b.cls).sort()).toEqual([COCO.person, COCO.car]);
    const p = r.find((b) => b.cls === COCO.person);
    expect(p.score).toBeCloseTo(0.81);
    expect(p.x1).toBeCloseTo((1.5 - 1) * 8);
    expect(p.y2).toBeCloseTo((1.5 + 1.5) * 8);
  });
  it('Kennzeichen: end2end-Zeilen', () => {
    const r = decodePlates([0, 10, 20, 110, 50, 0, 0.8, 0, 1, 1, 2, 2, 0, 0.1], { minScore: 0.3 });
    expect(r).toEqual([{ x1: 10, y1: 20, x2: 110, y2: 50, score: expect.closeTo(0.8, 5) }]);
  });
  it('nsfwProbability ist Softmax', () => {
    expect(nsfwProbability([0, 0])).toBeCloseTo(0.5);
    expect(nsfwProbability([5, -5])).toBeLessThan(0.001);
  });
});

describe('Regeln', () => {
  const size = { width: 900, height: 1600 };
  const none = { nsfw: 0, faces: [], persons: [], plates: [] };

  it('kleine Gesichter (Hydrantenkappe) sind nur Hinweis, große sperren', () => {
    const r1 = evaluate({ ...none, faces: [box(0, 0, 27, 33, 0.76)] }, size);
    expect(r1.blocked).toBe(false);
    expect(r1.findings[0]).toMatchObject({ type: 'face', level: 'hint' });
    expect(evaluate({ ...none, faces: [box(0, 0, 50, 60, 0.76)] }, size).blocked).toBe(true);
  });
  it('Personen sperren erst ab Mindestgröße', () => {
    expect(evaluate({ ...none, persons: [box(0, 0, 40, 100, 0.9)] }, size).blocked).toBe(false);
    expect(evaluate({ ...none, persons: [box(0, 0, 200, 600, 0.9)] }, size).blocked).toBe(true);
  });
  it('Kennzeichen und anzüglich sperren', () => {
    expect(evaluate({ ...none, plates: [box(0, 0, 100, 30, 0.8)] }, size).blocked).toBe(true);
    expect(evaluate({ ...none, nsfw: 0.9 }, size).blocked).toBe(true);
    expect(evaluate(none, size)).toEqual({ findings: [], blocked: false });
  });
  it('Fehlalarm-Freigabe hebt Sperren auf, nur nicht bei anzüglichen Bildern', () => {
    const plate = evaluate({ ...none, plates: [box(0, 0, 100, 30, 0.8)] }, size);
    expect(applyOverride(plate).blocked).toBe(false);
    expect(applyOverride(plate).findings[0]).toMatchObject({ level: 'hint', overridden: true });
    const nsfw = evaluate({ ...none, nsfw: 0.9, plates: [box(0, 0, 100, 30, 0.8)] }, size);
    expect(applyOverride(nsfw).blocked).toBe(true);
  });
  it('Schwellen sind sinnvoll geordnet', () => {
    for (const k of ['nsfw', 'face', 'person', 'plate']) expect(DEFAULT_RULES[k].hint).toBeLessThan(DEFAULT_RULES[k].block);
  });
});

describe('Modelle', () => {
  it('feste Version: https, Prüfsumme, Lizenz', () => {
    for (const m of Object.values(MODELS)) {
      expect(m.url).toMatch(/^https:\/\//);
      expect(m.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(m.license).toBeTruthy();
      expect(m.url).not.toMatch(/\/(main|master)\//); // immer auf festen Stand gepinnt
    }
  });
});
