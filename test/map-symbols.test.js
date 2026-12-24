import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { objectSymbol } from '../site/upload/map-symbols.js';

const read = (f) => readFileSync(path.join(import.meta.dirname, '../site', f), 'utf8');

describe('objectSymbol', () => {
  it.each([
    [{ 'fire_hydrant:type': 'underground' }, '>U<'],
    [{ 'fire_hydrant:type': 'underground', 'fire_hydrant:style': 'WSH' }, '>W<'],
    [{ 'fire_hydrant:type': 'pillar' }, '>O<'],
    [{ 'fire_hydrant:type': 'pillar', 'pillar:type': 'dry_barrel' }, '>Ø<'],
    [{ 'fire_hydrant:type': 'pipe' }, '>I<']
  ])('Hydrant %j zeigt %s wie OpenFireMap', (tags, mark) => {
    const s = objectSymbol('fire_hydrant', tags);
    expect(s).toContain(mark);
    expect(s).toContain('#dc2626');
  });
  it('unbekannte Bauart: roter Kreis ohne Buchstaben, OSM-Werte nie im SVG', () => {
    const s = objectSymbol('fire_hydrant', { 'fire_hydrant:type': '<img src=x>' });
    expect(s).not.toContain('<text');
    expect(s).not.toContain('<img');
  });
  it('Wasserstellen blau, AED grün, Wache als rotes Haus', () => {
    expect(objectSymbol('suction_point')).toContain('#2563eb');
    expect(objectSymbol('water_tank')).toContain('#2563eb');
    expect(objectSymbol('water_tank', { man_made: 'reservoir_covered' })).not.toBe(objectSymbol('water_tank'));
    expect(objectSymbol('defibrillator')).toContain('#15803d');
    expect(objectSymbol('fire_station')).toContain('M10 40 L50 5');
    expect(objectSymbol(null)).toBe('');
  });
});

describe('Bearbeiten-Seite: Karte', () => {
  it('nutzt das Fadenkreuz aus „Meine Fotos“ (ein gemeinsamer Stil in upload.css)', () => {
    expect(read('upload/upload.js')).toContain("className: 'move-cross'");
    expect(read('upload/upload.css')).toContain('.move-cross::before');
    expect(read('manage/index.html')).toContain('../upload/upload.css');
  });
  it('Umbruch für schmale Bildschirme gilt für die Klasse, die im HTML steht', () => {
    expect(read('upload/index.html')).toContain('class="photo-map-layout"');
    expect(read('upload/upload.css')).toMatch(/max-width: 48rem\) \{\s*\.photo-map-layout \{/);
    expect(read('upload/upload.css')).not.toContain('position-map-layout');
  });
});
