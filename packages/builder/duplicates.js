/**
 * Doppelte Fotos erkennen: dasselbe Foto zweimal eingereicht (z. B. einmal einzeln, einmal in einer Sammlung,
 * dabei anders geschwärzt oder neu kodiert). Die Prüfsumme hilft dann nicht, darum:
 *   - gleiche Art,
 *   - Aufnahmeorte höchstens DUPLICATE_MAX_DISTANCE_M auseinander,
 *   - Bildinhalt fast gleich: Differenz-Hash (16×16 Helligkeitsvergleiche, 256 Bit) unterscheidet sich in
 *     höchstens DUPLICATE_MAX_HASH_BITS Bit. Verschiedene Fotos derselben Stelle liegen weit darüber
 *     (Rollhofen 07.12.2026: Dublette 6 Bit, alle anderen Paare ab 96 Bit).
 * Behalten wird das zuerst eingereichte Foto, die späteren gelten als doppelt.
 */
import sharp from 'sharp';
import { distanceM } from '../core/geo.js';

export const DUPLICATE_MAX_DISTANCE_M = 3;
export const DUPLICATE_MAX_HASH_BITS = 24;

/** Differenz-Hash als Bit-Array (256 Werte 0/1), Bild aufrecht gedreht. */
export async function differenceHash(bytes) {
  const { data } = await sharp(bytes).rotate().grayscale().resize(17, 16, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  const bits = new Uint8Array(256);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) bits[y * 16 + x] = data[y * 17 + x] > data[y * 17 + x + 1] ? 1 : 0;
  return bits;
}

export function hashDistance(a, b) {
  let d = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++;
  return d;
}

/**
 * @param {Array<{rel:string, id:string, kind:string, lat:number, lon:number, hash:Uint8Array, addedAt?:string|null}>} photos
 * @returns {Array<{rel:string, of:string, reason:'same-file'|'same-photo', distanceM:number, hashBits:number}>}
 *   je doppeltem Foto ein Eintrag; `of` ist das behaltene Foto
 */
export function findDuplicatePhotos(photos) {
  // Älteste zuerst (Zeitpunkt des Hinzufügens, sonst Dateiname): die behalten wir
  const order = [...photos].sort((a, b) => (a.addedAt ?? '').localeCompare(b.addedAt ?? '') || a.rel.localeCompare(b.rel));
  const kept = [];
  const out = [];
  for (const p of order) {
    let match = null;
    for (const k of kept) {
      if (k.id === p.id) {
        match = { k, reason: 'same-file', d: 0, bits: 0 };
        break;
      }
      if (k.kind !== p.kind) continue;
      const d = distanceM(k.lat, k.lon, p.lat, p.lon);
      if (d > DUPLICATE_MAX_DISTANCE_M) continue;
      const bits = hashDistance(k.hash, p.hash);
      if (bits <= DUPLICATE_MAX_HASH_BITS) {
        match = { k, reason: 'same-photo', d, bits };
        break;
      }
    }
    if (match) out.push({ rel: p.rel, of: match.k.rel, reason: match.reason, distanceM: Math.round(match.d * 10) / 10, hashBits: match.bits });
    else kept.push(p);
  }
  return out;
}
