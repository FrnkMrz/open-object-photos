/**
 * Seite „Meine Fotos“: Fotos nach Datum, Ort oder Objekt gruppieren. Reine Logik ohne DOM (testbar).
 *
 * Ergebnis ist ein Baum aus Gruppen { id, label, count, children?, items? }: Blätter haben items (Fotos),
 * innere Knoten children. id ist stabil (gleiche Gruppe → gleiche id), damit die Seite geöffnete Gruppen behält.
 * Ortsnamen kommen aus places.json des öffentlichen Verzeichnisses (places.js im Veröffentlichen-Job): Fotos
 * werden über ihre Git-Blob-Kennung zugeordnet, ohne sie zu laden. Wartende Fotos sind dort noch nicht drin.
 */
import { distanceM } from '../core/geo.js';
import { kindLabelDe } from './core.js';

export const SAME_OBJECT_M = 30;
const collator = new Intl.Collator('de', { sensitivity: 'base', numeric: true });
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

function leaf(id, label, items) {
  return { id, label, count: items.length, items };
}
function node(id, label, children) {
  return { id, label, count: children.reduce((n, c) => n + c.count, 0), children };
}
function bucket(map, key, make) {
  if (!map.has(key)) map.set(key, make());
  return map.get(key);
}

/** Jahr → Monat → Tag, neueste zuerst; Fotos ohne Datum am Ende. */
export function groupByDate(photos) {
  const years = new Map();
  const undated = [];
  for (const p of photos) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(p.date ?? '');
    if (!m) {
      undated.push(p);
      continue;
    }
    const months = bucket(years, m[1], () => new Map());
    const days = bucket(months, `${m[1]}-${m[2]}`, () => new Map());
    bucket(days, p.date, () => []).push(p);
  }
  const desc = (a, b) => b[0].localeCompare(a[0]);
  const out = [...years].sort(desc).map(([y, months]) =>
    node(
      `d:${y}`,
      y,
      [...months].sort(desc).map(([ym, days]) =>
        node(
          `d:${ym}`,
          `${MONTHS[Number(ym.slice(5)) - 1]} ${y}`,
          [...days].sort(desc).map(([d, items]) => {
            const dt = new Date(`${d}T12:00:00Z`);
            return leaf(`d:${d}`, `${WEEKDAYS[dt.getUTCDay()]}, ${dt.getUTCDate()}. ${MONTHS[dt.getUTCMonth()]} ${y}`, items);
          })
        )
      )
    )
  );
  if (undated.length) out.push(leaf('d:none', 'Ohne Datum', undated));
  return out;
}

/** Ort eines Fotos aus places.json: { cell, lat, lon, place } oder null. lat/lon: das Objekt, wenn bekannt, sonst die Kamera. */
export function locate(photo, places) {
  const f = places?.files?.[photo.sha];
  if (!f || typeof f.cell !== 'string') return null;
  const place = places.cells?.[f.cell];
  const at = Number.isFinite(f.object?.lat) && Number.isFinite(f.object?.lon) ? f.object : f;
  return { cell: f.cell, lat: at.lat, lon: at.lon, place: place && typeof place === 'object' ? place : null };
}

const placeName = (pl) => pl?.municipality || pl?.locality || '';
/** Kurzer Ortsname für Beschriftungen: „Rollhofen (Neunkirchen am Sand)“, „Nürnberg“. */
export function placeLabel(pl) {
  if (!pl) return '';
  if (pl.locality && pl.municipality) return `${pl.locality} (${pl.municipality})`;
  return placeName(pl) || pl.country || '';
}

/**
 * Orte zur Auswahl für „Ort ändern“: alle, die schon vorkommen, dazu je Gemeinde „ohne Ortsteil“.
 * @returns {Array<{ label:string, options:Array<{ value:string, label:string, place:object }> }>}  je Gemeinde eine Gruppe
 */
export function placeChoices(places) {
  const groups = new Map();
  for (const pl of Object.values(places?.cells ?? {})) {
    if (!pl?.municipality) continue; // ohne Gemeinde lässt sich der Ort nicht einordnen
    const { locality = '', ...muni } = pl;
    // Land und Bundesland gehören dazu: Gemeindenamen kommen mehrfach vor
    const g = bucket(groups, `${pl.cc ?? ''}/${pl.region ?? ''}/${pl.municipality}`, () => ({ name: pl.municipality, where: [pl.region, pl.country].filter(Boolean).join(', '), byLocality: new Map([['', muni]]) }));
    if (!g.byLocality.has(locality)) g.byLocality.set(locality, pl);
  }
  // Gleichnamige Gemeinden mit Bundesland und Land beschriften, sonst reicht der Name
  const all = [...groups.values()];
  for (const g of all) g.label = g.where && all.filter((x) => x.name === g.name).length > 1 ? `${g.name}, ${g.where}` : g.name;
  return [...groups]
    .sort(([, a], [, b]) => collator.compare(a.label, b.label))
    .map(([key, g]) => ({
      label: g.label,
      options: [...g.byLocality]
        .sort(([a], [b]) => collator.compare(a, b))
        .map(([loc, place]) => ({ value: `${key}/${loc}`, label: loc || `${g.label} (ohne Ortsteil)`, place }))
    }));
}

/**
 * Land → Gemeinde → Ortsteil, jeweils meiste Fotos zuerst. Gibt es nur ein Land, entfällt die Länder-Ebene. Hat eine Gemeinde nur einen
 * Ortsteil (oder keinen), stehen die Fotos direkt unter ihr. Fotos ohne bekannten Ort am Ende.
 */
export function groupByPlace(photos, places) {
  const countries = new Map();
  const pending = [];
  const unknown = [];
  for (const p of photos) {
    const loc = locate(p, places);
    if (!loc?.place || !placeName(loc.place)) {
      (p.state === 'pending' ? pending : unknown).push(p);
      continue;
    }
    const pl = loc.place;
    const c = bucket(countries, pl.cc || pl.country || '?', () => ({ label: pl.country || (pl.cc ?? '').toUpperCase() || 'Land unbekannt', munis: new Map() }));
    const muni = bucket(c.munis, placeName(pl), () => new Map());
    bucket(muni, pl.municipality && pl.locality ? pl.locality : '', () => []).push(p);
  }
  // Meiste Fotos zuerst (der eigene Ort steht oben und ist aufgeklappt), bei Gleichstand alphabetisch
  const byLabel = (a, b) => b.count - a.count || collator.compare(a.label, b.label);
  const countryNodes = [...countries].map(([cc, c]) => {
    const munis = [...c.munis].map(([name, locs]) => {
      const id = `p:${cc}/${name}`;
      if (locs.size === 1) return leaf(id, name, [...locs.values()][0]);
      const children = [...locs].map(([loc, items]) => leaf(`${id}/${loc}`, loc || `${name} (ohne Ortsteil)`, items));
      return node(id, name, children.sort(byLabel));
    });
    return node(`p:${cc}`, c.label, munis.sort(byLabel));
  });
  const out = countryNodes.length === 1 ? countryNodes[0].children : countryNodes.sort(byLabel);
  if (pending.length) out.push(leaf('p:pending', 'Wartet auf Freigabe – Ort folgt nach der Veröffentlichung', pending));
  if (unknown.length) out.push(leaf('p:unknown', 'Ort noch nicht ermittelt', unknown));
  return out;
}

/**
 * Fotos derselben Art, die höchstens SAME_OBJECT_M auseinander liegen (auch über Zwischenfotos verbunden),
 * vermutlich vom selben Objekt. Gruppen mit mehreren Fotos zuerst (nach Ort), dann Einzelfotos.
 */
export function groupBySameObject(photos, places, maxM = SAME_OBJECT_M, kinds = undefined) {
  const located = [];
  const pending = [];
  const unknown = [];
  for (const p of photos) {
    const loc = locate(p, places);
    if (loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lon)) located.push({ p, loc });
    else (p.state === 'pending' ? pending : unknown).push(p);
  }
  // Zusammenhangskomponenten (Union-Find), nur innerhalb einer Art
  const parent = located.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < located.length; i++) {
    for (let j = i + 1; j < located.length; j++) {
      const a = located[i];
      const b = located[j];
      if (a.p.kind !== b.p.kind) continue;
      if (distanceM(a.loc.lat, a.loc.lon, b.loc.lat, b.loc.lon) <= maxM) parent[find(i)] = find(j);
    }
  }
  const comps = new Map();
  located.forEach((x, i) => bucket(comps, find(i), () => []).push(x));
  const groups = [];
  const singles = [];
  for (const list of comps.values()) {
    if (list.length < 2) {
      singles.push(list[0].p);
      continue;
    }
    const first = list[0];
    const where = placeLabel(first.loc.place);
    // id aus Art und dem kleinsten Blob der Gruppe: bleibt beim Neuzeichnen gleich
    const key = list.map((x) => x.p.sha).sort()[0];
    const g = leaf(`o:${first.p.kind}:${key}`, `${kindLabelDe(first.p.kind, kinds)}${where ? ` · ${where}` : ''}`, list.map((x) => x.p));
    // Mittelpunkt der Gruppe (für einen Kartenlink: Gruppen am selben Ort heißen sonst gleich)
    g.pos = { lat: list.reduce((s, x) => s + x.loc.lat, 0) / list.length, lon: list.reduce((s, x) => s + x.loc.lon, 0) / list.length };
    groups.push(g);
  }
  groups.sort((a, b) => b.count - a.count || collator.compare(a.label, b.label));
  const out = groups;
  if (singles.length) out.push(leaf('o:single', 'Einzelne Fotos (kein zweites Foto in der Nähe)', singles));
  if (pending.length) out.push(leaf('o:pending', 'Wartet auf Freigabe – Position folgt nach der Veröffentlichung', pending));
  if (unknown.length) out.push(leaf('o:unknown', 'Position noch nicht ermittelt', unknown));
  return out;
}

/** Erster Pfad durch den Baum (zum Aufklappen beim ersten Anzeigen): ids von oben bis zum ersten Blatt. */
export function firstPath(groups) {
  const ids = [];
  let g = groups[0];
  while (g) {
    ids.push(g.id);
    g = g.children?.[0];
  }
  return ids;
}
