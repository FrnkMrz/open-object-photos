import { objectPositionProblem } from '../core/jpeg-exif.js';
import { renderCleanJpeg } from './browser.js';
import { CHECKLIST_DE, suggestFileName, validateBeforeSave } from './core.js';

/** Prepare one reviewed photo without choosing a host, repository or transport.
 * info.lat/lon is the camera; info.object ({ lat, lon }, optional) is the photographed object.
 * kinds: allowed kinds; default are the built-in fire service kinds.
 * The caller owns the bitmap and must close it after use. Coordinates are explicit.
 */
export async function preparePhoto({ bitmap, kind, kinds, info, checklist, rects = [] }) {
  const { width, height } = bitmap || {};
  if (![width, height].every(n => Number.isInteger(n) && n > 0)) throw new TypeError('Bild fehlt.');
  const { lat, lon, object, accuracyM, bearingDeg, date } = info || {};
  const decisions = Object.fromEntries(CHECKLIST_DE.map(({ id }) => [id, checklist?.[id] === true]));
  const errors = validateBeforeSave({ kind, kinds, lat, lon, width, height, checklist: decisions });
  if (errors.length) throw new Error(errors.join(' '));
  if (object != null) {
    const problem = objectPositionProblem({ lat, lon }, object);
    if (problem) throw new TypeError(`${problem}.`);
  }
  if (date != null && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date)) throw new TypeError('Ungültiges Aufnahmedatum.');
  if (!Array.isArray(rects) || rects.some(r => !r || ![r.x, r.y, r.w, r.h].every(Number.isFinite) ||
      r.x < 0 || r.y < 0 || r.w <= 0 || r.h <= 0 || r.x + r.w > width || r.y + r.h > height)) {
    throw new TypeError('Schwärzung liegt außerhalb des Bildes.');
  }
  const { bytes } = await renderCleanJpeg(bitmap, rects, { lat, lon, object, accuracyM, bearingDeg, date });
  return { kind, name: suggestFileName(kind, date, bytes), bytes };
}
