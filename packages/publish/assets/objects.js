// Holt Objekte (z. B. Hydranten) für die rote Markierung auf der Fotoseite aus den PMTiles-Vektorkacheln der
// OpenFireMap-Pipeline. Diese Datei wird beim Veröffentlichen mit esbuild zu EINER Datei gebündelt (objects.js im
// öffentlichen Verzeichnis), weil der Browser die Pakete pmtiles, @mapbox/vector-tile und pbf nicht einzeln auflösen kann.
//
// Ablauf: Suchfeld (Süd,West,Nord,Ost) → Kacheln, die das Feld berühren → alle Objekte mit dem gesuchten OSM-Merkmal
// (z. B. emergency=fire_hydrant) in diesen Kacheln → Liste von [Breite, Länge] innerhalb des Feldes.
// PMTiles lädt per HTTP-Range-Anfrage nur die paar Kilobyte, die für diese Kacheln nötig sind.
import { PMTiles } from 'pmtiles';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';

/** Adresse der Pipeline (wie Config.pipeline.url in OpenFireMap). */
const PIPELINE_URL = 'https://pipeline.openfiremap.org';
/** Datei mit den DACHLiLu-Kacheln (wie Config.pipeline.pmtilesFile). */
const PMTILES_FILE = 'openfiremap.pmtiles';

let archive = null; // PMTiles-Objekt, wird einmal je Seitenaufruf angelegt

/** Version der Pipeline-Daten aus metadata.json; hängt als ?v=… an der Datei, damit kein alter Zwischenspeicher greift. */
async function version() {
  try {
    const r = await fetch(`${PIPELINE_URL}/metadata.json`, { referrerPolicy: 'no-referrer' });
    const j = r.ok ? await r.json() : null;
    return typeof j?.generated_at === 'string' ? j.generated_at : null;
  } catch {
    return null; // ohne Version weiter: dann gilt der normale Zwischenspeicher
  }
}

async function open() {
  if (!archive) {
    const v = await version();
    const url = `${PIPELINE_URL}/${PMTILES_FILE}${v ? `?v=${encodeURIComponent(v)}` : ''}`;
    archive = new PMTiles(url);
  }
  return archive;
}

/** Kachelnummer (x, y) zu Länge/Breite auf Zoomstufe z (Web-Mercator, wie überall in Karten). */
export function tileOf(lat, lon, z) {
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return [Math.min(Math.max(x, 0), n - 1), Math.min(Math.max(y, 0), n - 1)];
}

/** Ein Punkt für ein Merkmal: Punkt selbst, bei Linien/Flächen der erste Eckpunkt (reicht für eine Markierung). */
function pointOf(geometry) {
  let c = geometry?.coordinates;
  while (Array.isArray(c) && Array.isArray(c[0])) c = c[0];
  return Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) ? [c[1], c[0]] : null; // [Breite, Länge]
}

/**
 * @param {number[]} bbox  [süd, west, nord, ost]
 * @param {[string,string]} tag  z. B. ['emergency','fire_hydrant']
 * @returns {Promise<Array<[number, number]>>} Punkte [Breite, Länge] im Suchfeld
 */
export async function loadObjects(bbox, tag) {
  return (await loadObjectsWithTags(bbox, tag)).map(({ lat, lon }) => [lat, lon]);
}

/**
 * Wie loadObjects, aber mit den OSM-Merkmalen (z. B. fire_hydrant:type), um das passende Kartensymbol zu wählen.
 * @returns {Promise<Array<{ lat: number, lon: number, tags: Record<string, unknown> }>>}
 */
export async function loadObjectsWithTags(bbox, tag) {
  const [south, west, north, east] = bbox;
  const pm = await open();
  const header = await pm.getHeader();
  const z = Number.isFinite(header?.maxZoom) ? header.maxZoom : 14; // feinste Stufe: dort liegen alle Punkte
  const [x0, y0] = tileOf(north, west, z); // oben links
  const [x1, y1] = tileOf(south, east, z); // unten rechts
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > 9) return []; // Schutz: ein Suchfeld ist klein, nie viele Kacheln laden
  const found = [];
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      const tile = await pm.getZxy(z, x, y);
      if (!tile?.data) continue;
      const vt = new VectorTile(new PbfReader(new Uint8Array(tile.data)));
      // Alle Ebenen der Kachel durchsuchen: Wir suchen nach dem OSM-Merkmal, nicht nach dem Ebenennamen.
      for (const layer of Object.values(vt.layers)) {
        for (let i = 0; i < layer.length; i++) {
          const f = layer.feature(i);
          if (f.properties?.[tag[0]] !== tag[1]) continue;
          const p = pointOf(f.toGeoJSON(x, y, z).geometry);
          if (p && p[0] >= south && p[0] <= north && p[1] >= west && p[1] <= east) found.push({ lat: p[0], lon: p[1], tags: f.properties });
        }
      }
    }
  }
  return found;
}
