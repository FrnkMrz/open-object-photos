/**
 * Doppelte Fotos erkennen: dasselbe Foto zweimal eingereicht (z. B. einmal einzeln, einmal in einer Sammlung,
 * dabei anders geschwärzt oder neu kodiert). Die Prüfsumme hilft dann nicht. Doppelt ist ein Foto nur, wenn ALLES passt:
 *   - gleiche Art,
 *   - exakt dieselben Aufnahmedaten aus dem Original: Position (6 Nachkommastellen, ≈ 0,1 m), Blickrichtung,
 *     Genauigkeit und Datum. Diese Werte übernimmt die Bearbeiten-Seite unverändert aus dem Original; ein zweites,
 *     eigenes Foto derselben Stelle hat praktisch nie bis auf 0,1 m dieselbe Position und dieselbe Blickrichtung,
 *   - und der Bildinhalt ist fast gleich: Differenz-Hash (16×16 Helligkeitsvergleiche, 256 Bit) unterscheidet sich
 *     in höchstens DUPLICATE_MAX_HASH_BITS Bit (Schwärzflächen oder neues Kodieren ändern ein paar Bit).
 * Nähe allein oder ein ähnliches Motiv reicht nie. Rollhofen 07.12.2026: die Dublette 6 Bit, alle anderen Paare ab 96 Bit.
 * Behalten wird das zuerst eingereichte Foto, die späteren gelten als doppelt.
 *
 * Verschobene Kopien (Positionskorrektur, Rollhofen 11.12.2026: zwei offene Korrekturen desselben Fotos hinterließen
 * zwei Dateien): gleiche Art und byteweise gleiche Bilddaten (imageDataHash), nur der EXIF-Block (Position) ist anders.
 * Hier gilt umgekehrt das zuletzt hinzugefügte Foto (die letzte Korrektur), die älteren Positionen sind doppelt.
 */
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { parseJpeg } from '../core/jpeg-exif.js';

export const DUPLICATE_MAX_HASH_BITS = 16;

/** Gleiche Aufnahmedaten aus dem Original (fehlende Werte zählen nur als gleich, wenn sie bei beiden fehlen). */
export function sameCapture(a, b) {
  return a.lat === b.lat && a.lon === b.lon && (a.bearing ?? null) === (b.bearing ?? null) && (a.accuracy ?? null) === (b.accuracy ?? null) && (a.date ?? null) === (b.date ?? null);
}

/**
 * Prüfsumme der eigentlichen Bilddaten: alles ab dem ersten Segment, das kein APP-/Kommentar-Segment ist (Tabellen,
 * Bildkopf, Bilddaten). Eine Positionskorrektur schreibt nur den EXIF-Block neu, diese Bytes bleiben gleich; zwei
 * verschiedene Aufnahmen haben nie byteweise dieselben Bilddaten.
 */
export function imageDataHash(bytes) {
  const first = parseJpeg(bytes).segments.find((seg) => seg.kind === 'other');
  return createHash('sha256').update(bytes.subarray(first ? first.offset : 0)).digest('hex');
}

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
 * @param {Array<{rel:string, id:string, kind:string, lat:number, lon:number, bearing?:number, accuracy?:number, date?:string, hash:Uint8Array, imageData?:string, addedAt?:string|null}>} photos
 * @returns {Array<{rel:string, of:string, reason:'same-file'|'same-photo'|'moved', hashBits:number}>}
 *   je doppeltem Foto ein Eintrag; `of` ist das behaltene Foto
 */
export function findDuplicatePhotos(photos) {
  const out = [];
  // 1. Verschobene Kopien: neueste zuerst (zuletzt hinzugefügt = letzte Korrektur), die behalten wir
  const newest = [...photos].sort((a, b) => (b.addedAt ?? '').localeCompare(a.addedAt ?? '') || b.rel.localeCompare(a.rel));
  const current = [];
  for (const p of newest) {
    const k = p.imageData && current.find((c) => c.id !== p.id && c.kind === p.kind && c.imageData === p.imageData);
    if (k) out.push({ rel: p.rel, of: k.rel, reason: 'moved', hashBits: 0 });
    else current.push(p);
  }
  // 2. Sonst älteste zuerst (Zeitpunkt des Hinzufügens, sonst Dateiname): die behalten wir
  const order = current.sort((a, b) => (a.addedAt ?? '').localeCompare(b.addedAt ?? '') || a.rel.localeCompare(b.rel));
  const kept = [];
  for (const p of order) {
    let match = null;
    for (const k of kept) {
      if (k.id === p.id) {
        match = { k, reason: 'same-file', bits: 0 };
        break;
      }
      if (k.kind !== p.kind || !sameCapture(k, p)) continue;
      const bits = hashDistance(k.hash, p.hash);
      if (bits <= DUPLICATE_MAX_HASH_BITS) {
        match = { k, reason: 'same-photo', bits };
        break;
      }
    }
    if (match) out.push({ rel: p.rel, of: match.k.rel, reason: match.reason, hashBits: match.bits });
    else kept.push(p);
  }
  return out;
}
