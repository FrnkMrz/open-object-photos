// Neue Position aus dem Link der Fotoseite (&to=…) und Suchfeld für die roten Objektpunkte im Dialog.
import { describe, expect, it } from 'vitest';
import { boxAround, MAX_MOVE_TARGET_M, OSM_TAGS, parseMoveTarget } from '../packages/redact/core.js';

const from = { lat: 49.555897, lon: 11.344 };

describe('parseMoveTarget', () => {
  it('übernimmt eine nahe Position', () => {
    expect(parseMoveTarget('49.5559312,11.3441205', from)).toEqual({ lat: 49.5559312, lon: 11.3441205 });
  });
  it('lehnt fehlende, kaputte und ungültige Werte ab', () => {
    for (const t of [null, '', 'abc', '49.5,', '49.5;11.3', '1e1,11', '91,11', '49.5559,11.344,1', ' 49.5559,11.344']) {
      expect(parseMoveTarget(t, from)).toBeNull();
    }
  });
  it(`lehnt mehr als ${MAX_MOVE_TARGET_M} m Verschiebung ab`, () => {
    expect(parseMoveTarget('49.5659,11.344', from)).toBeNull(); // ca. 1,1 km
  });
  it('braucht einen gültigen bisherigen Punkt', () => {
    expect(parseMoveTarget('49.5559,11.344', { lat: NaN, lon: 11 })).toBeNull();
  });
});

describe('boxAround', () => {
  it('liegt um den Punkt und ist klein', () => {
    const [s, w, n, e] = boxAround(from.lat, from.lon);
    expect(s).toBeLessThan(from.lat);
    expect(n).toBeGreaterThan(from.lat);
    expect(w).toBeLessThan(from.lon);
    expect(e).toBeGreaterThan(from.lon);
    expect(n - s).toBeLessThan(0.002);
    expect(e - w).toBeLessThan(0.004);
  });
});

describe('OSM_TAGS', () => {
  it('kennt die Hydranten', () => {
    expect(OSM_TAGS.fire_hydrant).toEqual(['emergency', 'fire_hydrant']);
  });
});
