import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createScanCache, SCAN_VERSION, scanFingerprint, scanKey } from '../packages/scan/cache.js';
import { scanSource } from '../packages/scan/run.js';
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

describe('Scan-Cache', () => {
  let dir;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'oop-scan-'));
    await mkdir(path.join(dir, 'src/photos/fire_hydrant'), { recursive: true });
    await writeFile(path.join(dir, 'src/photos/fire_hydrant/a.jpg'), Uint8Array.from([0xff, 0xd8, 1, 2, 3]));
    await writeFile(path.join(dir, 'src/photos/fire_hydrant/b.jpg'), Uint8Array.from([0xff, 0xd8, 4, 5, 6]));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const plate = { type: 'plate', level: 'block', score: 0.8, text: 'Kennzeichen (80 %)' };
  /** Falscher Scanner: zählt Aufrufe; Foto mit Byte 4 hat ein Kennzeichen. */
  const fakeScan = () => {
    const fn = async (bytes) => {
      fn.calls++;
      const findings = bytes.includes(4) ? [plate] : [];
      return { findings, blocked: findings.length > 0 };
    };
    fn.calls = 0;
    return fn;
  };
  const go = (scan, extra = {}) => scanSource({ sourceDir: path.join(dir, 'src'), cachePath: path.join(dir, 'scan-cache.json'), scan, ...extra });

  it('Treffer: unveränderte Fotos werden nicht erneut geprüft, Ergebnis bleibt gleich', async () => {
    const first = fakeScan();
    const r1 = await go(first);
    expect(first.calls).toBe(2);
    expect(r1.stats).toEqual({ scanned: 2, cached: 0 });

    const second = fakeScan();
    const r2 = await go(second);
    expect(second.calls).toBe(0);
    expect(r2.stats).toEqual({ scanned: 0, cached: 2 });
    expect(r2.blocked.map((b) => b.file)).toEqual(['photos/fire_hydrant/b.jpg']);
    expect(r2.results.map(({ cached, ...x }) => x)).toEqual(r1.results.map(({ cached, ...x }) => x));
  });

  it('geänderte Datei wird neu geprüft, gelöschte fällt aus dem Cache', async () => {
    await go(fakeScan());
    await writeFile(path.join(dir, 'src/photos/fire_hydrant/b.jpg'), Uint8Array.from([0xff, 0xd8, 9, 9, 9])); // geschwärzt
    await rm(path.join(dir, 'src/photos/fire_hydrant/a.jpg'));
    const s = fakeScan();
    const r = await go(s);
    expect(s.calls).toBe(1);
    expect(r.stats).toEqual({ scanned: 1, cached: 0 });
    expect(r.blocked).toEqual([]);
    const saved = JSON.parse(await readFile(path.join(dir, 'scan-cache.json'), 'utf8'));
    expect(Object.keys(saved.entries)).toHaveLength(1);
  });

  it('neue Modell- oder Regelversion macht alle Einträge ungültig', async () => {
    await go(fakeScan());
    const models = { ...MODELS, plate: { ...MODELS.plate, sha256: '0'.repeat(64) } };
    const rules = { ...DEFAULT_RULES, plate: { block: 0.6, hint: 0.3 } };
    for (const fingerprint of [scanFingerprint(models), scanFingerprint(MODELS, rules), scanFingerprint(MODELS, DEFAULT_RULES, SCAN_VERSION + 1)]) {
      expect(fingerprint).not.toBe(scanFingerprint());
      const s = fakeScan();
      await go(s, { fingerprint, cachePath: path.join(dir, `c-${fingerprint.slice(0, 6)}.json`) });
      expect(s.calls).toBe(2);
    }
    const s = fakeScan();
    await go(s, { fingerprint: scanFingerprint(models) }); // gemeinsame Datei, anderer Fingerabdruck
    expect(s.calls).toBe(2);
  });

  it('Fehlalarm-Freigabe wird nicht gespeichert, sondern je Lauf angewendet', async () => {
    const overrides = new Set(['photos/fire_hydrant/b.jpg']);
    const r1 = await go(fakeScan(), { overrides });
    expect(r1.blocked).toEqual([]);
    const r2 = await go(fakeScan());
    expect(r2.blocked.map((b) => b.file)).toEqual(['photos/fire_hydrant/b.jpg']);
  });

  it('kaputter oder manipulierter Cache: Einträge verworfen, blocked aus Befunden abgeleitet', async () => {
    await writeFile(path.join(dir, 'scan-cache.json'), '{kaputt');
    const s = fakeScan();
    await go(s);
    expect(s.calls).toBe(2);

    const saved = JSON.parse(await readFile(path.join(dir, 'scan-cache.json'), 'utf8'));
    for (const v of Object.values(saved.entries)) v.blocked = false; // Sperre „wegschummeln“
    expect(createScanCache(saved).size).toBe(2);
    await writeFile(path.join(dir, 'scan-cache.json'), JSON.stringify(saved));
    const r = await go(fakeScan());
    expect(r.blocked.map((b) => b.file)).toEqual(['photos/fire_hydrant/b.jpg']);

    expect(createScanCache({ format: 1, entries: { x: { findings: [] } } }).size).toBe(0);
    expect(createScanCache({ format: 99, entries: {} }).size).toBe(0);
  });

  it('Schlüssel hängt am Inhalt, nicht am Dateinamen', () => {
    const fp = scanFingerprint();
    expect(scanKey(Uint8Array.from([1, 2]), fp)).toBe(scanKey(Uint8Array.from([1, 2]), fp));
    expect(scanKey(Uint8Array.from([1, 2]), fp)).not.toBe(scanKey(Uint8Array.from([1, 3]), fp));
  });
});
