// Test-Hilfen: synthetische JPEGs (keine echten Fotos).
import sharp from 'sharp';
import { buildExifSegment, rewriteJpeg } from '../packages/core/jpeg-exif.js';

export async function plainJpeg(width = 800, height = 600, color = { r: 200, g: 40, b: 40 }) {
  const buf = await sharp({ create: { width, height, channels: 3, background: color } }).jpeg({ quality: 80 }).toBuffer();
  return new Uint8Array(buf);
}

export async function gpsJpeg(info, size = [800, 600], color) {
  return rewriteJpeg(await plainJpeg(size[0], size[1], color), buildExifSegment(info));
}

/** Fügt hinter SOI ein Segment ein (Marker + Inhalt). */
export function insertSegment(jpeg, marker, payload) {
  const len = payload.length + 2;
  const seg = Uint8Array.from([0xff, marker, len >> 8, len & 0xff, ...payload]);
  const out = new Uint8Array(jpeg.length + seg.length);
  out.set(jpeg.subarray(0, 2), 0);
  out.set(seg, 2);
  out.set(jpeg.subarray(2), 2 + seg.length);
  return out;
}

export const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
