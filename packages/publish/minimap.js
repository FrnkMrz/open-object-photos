/**
 * Kleine Kartenbilder für die öffentliche Fotoseite (je Foto und je Gruppe „Am selben Objekt“).
 *
 * Der Veröffentlichen-Job zeichnet je Gruppe ein Bild (WebP) aus OpenStreetMap-Kacheln mit den Aufnahmeorten als
 * Punkte und legt es unter maps/ ins öffentliche Verzeichnis. Die Seite zeigt es in einem Popup, ohne Skript und
 * ohne fremde Hosts beim Ansehen. Der Name des Bildes hängt nur von den Punkten ab: Ist ein gleich benanntes Bild
 * schon veröffentlicht, wird es übernommen (keine neuen Kachelabrufe). Kacheln nur mit eigener Kennung, nacheinander,
 * höchstens maxNew neue Bilder je Lauf (Nutzungsregeln der OSM-Kachelserver). Fehler brechen das Veröffentlichen
 * nie ab: die Gruppe zeigt dann nur den Link zur großen Karte.
 */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

export const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const USER_AGENT = 'open-object-photos-publish/1 (+https://github.com/FrnkMrz/open-object-photos)';
export const MAP_W = 480;
export const MAP_H = 320;
export const MAP_ZOOM = 18;
const TILE = 256;
const TIMEOUT_MS = 15000;
// Version des Aussehens: ändert sich die Zeichnung, entstehen neue Namen (alte Bilder werden nicht weiterverwendet)
const STYLE = 1;

/** Weltpixel (Web-Mercator) einer Position auf Zoomstufe z. */
export function worldPx(lat, lon, z) {
  const n = TILE * 2 ** z;
  const s = Math.sin((Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180);
  return { x: ((lon + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
}

/** Dateiname des Bildes: nur aus Mitte und Punkten (gerundet), damit unveränderte Gruppen ihr Bild behalten. */
export function miniMapName(center, points) {
  const key = JSON.stringify([STYLE, MAP_ZOOM, MAP_W, MAP_H, [center.lat, center.lon].map((v) => v.toFixed(6)), points.map((p) => [p.lat.toFixed(6), p.lon.toFixed(6)]).sort()]);
  return `maps/${createHash('sha256').update(key).digest('hex').slice(0, 16)}.webp`;
}

/** Kacheln, die das Bild um center abdeckt: [{ x, y, left, top }] (left/top: Lage im Bild). */
export function tilesFor(center, z = MAP_ZOOM, w = MAP_W, h = MAP_H) {
  const c = worldPx(center.lat, center.lon, z);
  const x0 = c.x - w / 2;
  const y0 = c.y - h / 2;
  const max = 2 ** z - 1;
  const out = [];
  for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y0 + h - 1) / TILE); ty++) {
    for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + w - 1) / TILE); tx++) {
      if (ty < 0 || ty > max) continue;
      out.push({ x: ((tx % (max + 1)) + max + 1) % (max + 1), y: ty, left: Math.round(tx * TILE - x0), top: Math.round(ty * TILE - y0) });
    }
  }
  return out;
}

/** Punkte, Rahmen und Quellenangabe als SVG über der Karte. */
function overlaySvg(center, points, z = MAP_ZOOM) {
  const c = worldPx(center.lat, center.lon, z);
  const dots = points
    .map((p) => {
      const q = worldPx(p.lat, p.lon, z);
      const x = (q.x - c.x + MAP_W / 2).toFixed(1);
      const y = (q.y - c.y + MAP_H / 2).toFixed(1);
      return `<circle cx="${x}" cy="${y}" r="7" fill="#2563eb" stroke="#fff" stroke-width="3"/>`;
    })
    .join('');
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${MAP_W}" height="${MAP_H}">${dots}` +
      `<rect x="${MAP_W - 196}" y="${MAP_H - 18}" width="196" height="18" fill="#fff" fill-opacity="0.8"/>` +
      `<text x="${MAP_W - 6}" y="${MAP_H - 5}" text-anchor="end" font-family="sans-serif" font-size="11" fill="#1e293b">© OpenStreetMap-Mitwirkende</text></svg>`
  );
}

/**
 * Zeichnet ein Kartenbild (WebP-Bytes). tileCache (Map url → Bytes) spart Abrufe, wenn nahe Fotos dieselben
 * Kacheln brauchen (innerhalb eines Laufs).
 */
export async function renderMiniMap({ center, points, fetch = globalThis.fetch, tileCache = new Map() }) {
  const layers = [];
  for (const t of tilesFor(center)) {
    const url = TILE_URL.replace('{z}', MAP_ZOOM).replace('{x}', t.x).replace('{y}', t.y);
    if (!tileCache.has(url)) {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`Kachel HTTP ${res.status}`);
      tileCache.set(url, Buffer.from(await res.arrayBuffer()));
    }
    layers.push({ input: tileCache.get(url), left: t.left, top: t.top });
  }
  // Kacheln ragen über den Rand: erst auf eine größere Fläche legen, dann ausschneiden
  const pad = TILE;
  const base = await sharp({ create: { width: MAP_W + 2 * pad, height: MAP_H + 2 * pad, channels: 3, background: '#e2e8f0' } })
    .composite(layers.map((l) => ({ ...l, left: l.left + pad, top: l.top + pad })))
    .png()
    .toBuffer();
  return sharp(base)
    .extract({ left: pad, top: pad, width: MAP_W, height: MAP_H })
    .composite([{ input: overlaySvg(center, points), left: 0, top: 0 }])
    .webp({ quality: 80 })
    .toBuffer();
}

/**
 * Kartenbilder für Gruppen mit Position (g.pos) und Fotos (g.items mit lat/lon).
 * previousBase: Adresse des bisher veröffentlichten Verzeichnisses (endet auf /), um vorhandene Bilder zu übernehmen.
 * @returns {Promise<Record<string,string>>} Gruppen-id → Pfad des Bildes (relativ zum Verzeichnis)
 */
export async function buildMiniMaps({ groups, outDir, previousBase, fetch = globalThis.fetch, maxNew = 80, log = () => {} }) {
  const out = {};
  const tileCache = new Map();
  let reused = 0;
  let made = 0;
  let failed = 0;
  for (const g of groups) {
    if (!g.pos || !g.items?.length) continue;
    const points = g.items.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
    const name = miniMapName(g.pos, points);
    try {
      let bytes = null;
      if (previousBase) {
        const res = await fetch(previousBase + name, { signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => null);
        if (res?.ok) bytes = Buffer.from(await res.arrayBuffer());
      }
      if (bytes) reused++;
      else {
        if (made >= maxNew) continue;
        bytes = await renderMiniMap({ center: g.pos, points, fetch, tileCache });
        made++;
      }
      await mkdir(path.join(outDir, 'maps'), { recursive: true });
      await writeFile(path.join(outDir, name), bytes);
      out[g.id] = name;
    } catch (e) {
      failed++;
      log(`Kartenbild für „${g.label}“ nicht erstellt (${e.message})`);
      if (/HTTP (403|429)/.test(e.message)) break;
    }
  }
  log(`Kartenbilder: ${reused} übernommen, ${made} neu (${tileCache.size} Kacheln geladen)${failed ? `, ${failed} fehlgeschlagen` : ''}`);
  return out;
}
