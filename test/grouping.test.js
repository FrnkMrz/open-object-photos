import { describe, expect, it } from 'vitest';
import { firstPath, groupByDate, groupByPlace, groupBySameObject, locate, placeLabel, placeChoices } from '../packages/redact/grouping.js';

let n = 0;
const photo = (o) => ({ path: `photos/${o.kind ?? 'fire_hydrant'}/p${++n}.jpg`, kind: 'fire_hydrant', state: 'published', sha: `sha${n}`, date: '2026-12-07', ...o });

describe('groupByDate', () => {
  it('Jahr → Monat → Tag, neueste zuerst, ohne Datum am Ende', () => {
    const ps = [photo({ date: '2026-11-30' }), photo({ date: '2026-12-07' }), photo({ date: '2026-12-07' }), photo({ date: '2025-01-02' }), photo({ date: null })];
    const g = groupByDate(ps);
    expect(g.map((x) => [x.id, x.label, x.count])).toEqual([
      ['d:2026', '2026', 3],
      ['d:2025', '2025', 1],
      ['d:none', 'Ohne Datum', 1]
    ]);
    expect(g[0].children.map((x) => x.label)).toEqual(['Dezember 2026', 'November 2026']);
    expect(g[0].children[0].children[0]).toMatchObject({ id: 'd:2026-12-07', label: 'Montag, 7. Dezember 2026', count: 2 });
    expect(firstPath(g)).toEqual(['d:2026', 'd:2026-12', 'd:2026-12-07']);
  });
});

const places = {
  cells: {
    '1/1': { cc: 'de', country: 'Deutschland', municipality: 'Neunkirchen am Sand', locality: 'Rollhofen' },
    '1/2': { cc: 'de', country: 'Deutschland', municipality: 'Neunkirchen am Sand', locality: 'Speikern' },
    '2/2': { cc: 'de', country: 'Deutschland', municipality: 'Lauf an der Pegnitz' },
    '3/3': { cc: 'at', country: 'Österreich', municipality: 'Wien', locality: 'Innere Stadt' }
  },
  files: {}
};
const at = (cell, lat = 49.5, lon = 11.3) => {
  const p = photo({});
  places.files[p.sha] = { cell, lat, lon };
  return p;
};

describe('groupByPlace', () => {
  it('ein Land: Gemeinde → Ortsteil; wartende und unbekannte am Ende', () => {
    const ps = [at('1/1'), at('1/1'), at('1/2'), at('2/2'), photo({ state: 'pending' }), photo({})];
    const g = groupByPlace(ps, places);
    expect(g.map((x) => [x.label, x.count])).toEqual([
      ['Neunkirchen am Sand', 3],
      ['Lauf an der Pegnitz', 1],
      ['Wartet auf Freigabe – Ort folgt nach der Veröffentlichung', 1],
      ['Ort noch nicht ermittelt', 1]
    ]);
    expect(g[1].items).toHaveLength(1);
    expect(g[0].children.map((x) => [x.label, x.count])).toEqual([
      ['Rollhofen', 2],
      ['Speikern', 1]
    ]);
  });
  it('mehrere Länder: Länder-Ebene oben', () => {
    const g = groupByPlace([at('1/1'), at('3/3')], places);
    expect(g.map((x) => x.label)).toEqual(['Deutschland', 'Österreich']);
    expect(g[1].children[0]).toMatchObject({ label: 'Wien', count: 1 });
  });
  it('ohne places.json: alles unbekannt bzw. wartend', () => {
    const g = groupByPlace([photo({}), photo({ state: 'pending' })], null);
    expect(g.map((x) => x.id)).toEqual(['p:pending', 'p:unknown']);
  });
});

describe('groupBySameObject', () => {
  it('verbindet Fotos derselben Art bis 30 m, auch über Zwischenfotos', () => {
    const a = at('1/1', 49.5, 11.3);
    const b = at('1/1', 49.5002, 11.3); // ~22 m
    const c = at('1/1', 49.5004, 11.3); // ~22 m von b, ~44 m von a
    const far = at('1/1', 49.6, 11.3);
    const aed = { ...at('1/1', 49.5, 11.3), kind: 'defibrillator' };
    const g = groupBySameObject([a, b, c, far, aed, photo({ state: 'pending' })], places);
    expect(g[0]).toMatchObject({ label: 'Hydrant · Rollhofen (Neunkirchen am Sand)', count: 3 });
    expect(g[0].items.map((p) => p.sha).sort()).toEqual([a.sha, b.sha, c.sha].sort());
    expect(g.map((x) => x.id).slice(1)).toEqual(['o:single', 'o:pending']);
    expect(g[1].count).toBe(2);
  });
});

describe('locate / placeLabel', () => {
  it('findet den Ort über die Blob-Kennung', () => {
    const p = at('2/2');
    expect(locate(p, places).place.municipality).toBe('Lauf an der Pegnitz');
    expect(locate(photo({}), places)).toBeNull();
    expect(placeLabel({ municipality: 'Nürnberg' })).toBe('Nürnberg');
    expect(placeLabel(null)).toBe('');
  });
});

describe('placeChoices (Auswahl für „Ort ändern“)', () => {
  it('je Gemeinde alle vorhandenen Ortsteile einmal, „ohne Ortsteil“ zuerst', () => {
    const muni = { cc: 'de', municipality: 'Schnaittach' };
    const cells = { '1/1': { ...muni, locality: 'Lohmühle' }, '1/2': { ...muni, locality: 'Hedersdorf' }, '1/3': { ...muni, locality: 'Hedersdorf' }, '1/4': { cc: 'de', municipality: 'Lauf' }, '1/5': { locality: 'x' } };
    const r = placeChoices({ cells });
    expect(r.map((g) => [g.label, g.options.map((o) => o.label)])).toEqual([
      ['Lauf', ['Lauf (ohne Ortsteil)']],
      ['Schnaittach', ['Schnaittach (ohne Ortsteil)', 'Hedersdorf', 'Lohmühle']]
    ]);
    expect(r[1].options[0].place).toEqual(muni);
    expect(r[1].options[1].place).toEqual({ ...muni, locality: 'Hedersdorf' });
    expect(placeChoices(null)).toEqual([]);
  });
  it('hält gleichnamige Gemeinden verschiedener Bundesländer auseinander', () => {
    const by = { cc: 'de', country: 'Deutschland', region: 'Bayern', municipality: 'Neustadt' };
    const he = { ...by, region: 'Hessen' };
    const r = placeChoices({ cells: { '1/1': { ...by, locality: 'Dorf' }, '1/2': { ...he, locality: 'Dorf' } } });
    expect(r.map((g) => g.label)).toEqual(['Neustadt, Bayern, Deutschland', 'Neustadt, Hessen, Deutschland']);
    expect(r.map((g) => g.options.map((o) => o.place))).toEqual([[by, { ...by, locality: 'Dorf' }], [he, { ...he, locality: 'Dorf' }]]);
    expect(new Set(r.flatMap((g) => g.options.map((o) => o.value))).size).toBe(4);
  });
});
