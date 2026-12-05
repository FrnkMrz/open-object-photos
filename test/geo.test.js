import { describe, expect, it } from 'vitest';
import { bearingDeg, cellBounds, cellKey, cellOf, cellsInRadius, distanceM, parseCellKey } from '../packages/core/geo.js';

describe('geo', () => {
  it('berechnet Zellen der Stufe 18 wie Slippy-Map-Kacheln', () => {
    // Nürnberg Hauptmarkt
    const c = cellOf(49.4539, 11.0775);
    expect(c).toEqual({ x: 139138, y: 89519 });
    const b = cellBounds(c);
    expect(b.west).toBeLessThanOrEqual(11.0775);
    expect(b.east).toBeGreaterThan(11.0775);
    expect(b.south).toBeLessThanOrEqual(49.4539);
    expect(b.north).toBeGreaterThan(49.4539);
  });

  it('Zellen sind in Mitteleuropa etwa 100 m groß', () => {
    const b = cellBounds(cellOf(49.45, 11.08));
    const w = distanceM(b.south, b.west, b.south, b.east);
    const h = distanceM(b.south, b.west, b.north, b.west);
    expect(w).toBeGreaterThan(90);
    expect(w).toBeLessThan(110);
    expect(h).toBeGreaterThan(90);
    expect(h).toBeLessThan(110);
  });

  it('Zellschlüssel hin und zurück', () => {
    expect(parseCellKey(cellKey({ x: 1, y: 22 }))).toEqual({ x: 1, y: 22 });
    expect(parseCellKey('1/2/3')).toBeNull();
    expect(parseCellKey('../x')).toBeNull();
  });

  it('Abstand und Richtung', () => {
    expect(distanceM(49, 11, 49.001, 11)).toBeCloseTo(111.2, 0);
    expect(bearingDeg(49, 11, 49.001, 11)).toBeCloseTo(0, 1);
    expect(bearingDeg(49, 11, 49, 11.001)).toBeCloseTo(90, 0);
  });

  it('100-m-Kreis berührt nur wenige Zellen, die eigene zuerst', () => {
    const lat = 49.4539;
    const lon = 11.0775;
    const cells = cellsInRadius(lat, lon, 100);
    expect(cells[0]).toEqual(cellOf(lat, lon));
    expect(cells.length).toBeGreaterThanOrEqual(4);
    expect(cells.length).toBeLessThanOrEqual(12);
    // jede Zelle liegt wirklich in Reichweite
    for (const c of cells) {
      const b = cellBounds(c);
      const cLat = Math.max(b.south, Math.min(b.north, lat));
      const cLon = Math.max(b.west, Math.min(b.east, lon));
      expect(distanceM(lat, lon, cLat, cLon)).toBeLessThanOrEqual(100);
    }
  });

  it('kleiner Radius mitten in einer Zelle → eine Zelle', () => {
    const b = cellBounds(cellOf(49.4539, 11.0775));
    const lat = (b.north + b.south) / 2;
    const lon = (b.east + b.west) / 2;
    expect(cellsInRadius(lat, lon, 10)).toHaveLength(1);
  });
});
