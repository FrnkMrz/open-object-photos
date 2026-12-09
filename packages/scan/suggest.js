/**
 * Prüfung im Browser (Plan 4.6.2, Stufe 2): Befunde in Schwärz-Vorschläge umrechnen und vor dem Übernehmen
 * nachsehen, ob jeder sperrende Befund geschwärzt ist. Rein, ohne DOM (testbar).
 *
 * Koordinaten: Befunde (findings[].box = {x,y,w,h}) beziehen sich auf das geprüfte Bild, das auf die Größe des
 * veröffentlichten Fotos verkleinert ist (wie im Pull-Request-Check). scale = geprüft / Original; Rechtecke der
 * Seite sind in Originalkoordinaten.
 */

/** Diese Befunde lassen sich wegschwärzen. „anzüglich“ nicht: so ein Foto wird gar nicht übernommen. */
export const REDACTABLE = Object.freeze(['face', 'person', 'plate']);

/** Rand um einen Vorschlag (Anteil der Boxgröße je Seite): Modelle schneiden Kennzeichen und Gesichter oft knapp. */
export const SUGGEST_PAD = 0.1;

/** Ab diesem Anteil gilt ein Befund als geschwärzt. */
export const MIN_COVER = 0.9;

/** Box eines Befunds in Originalkoordinaten. */
export function toOriginal(box, scale) {
  return { x: box.x / scale, y: box.y / scale, w: box.w / scale, h: box.h / scale };
}

/**
 * Schwärz-Vorschläge: jeder sperrende Befund (Gesicht, Person, Kennzeichen) mit etwas Rand, auf das Bild begrenzt.
 * @returns {Array<{x:number,y:number,w:number,h:number,auto:true,type:string}>}
 */
export function suggestRects(findings, scale, imgW, imgH, pad = SUGGEST_PAD) {
  const out = [];
  for (const f of findings ?? []) {
    if (f.level !== 'block' || !REDACTABLE.includes(f.type) || !f.box) continue;
    const b = toOriginal(f.box, scale);
    const x1 = Math.max(0, b.x - b.w * pad);
    const y1 = Math.max(0, b.y - b.h * pad);
    const x2 = Math.min(imgW, b.x + b.w * (1 + pad));
    const y2 = Math.min(imgH, b.y + b.h * (1 + pad));
    if (x2 - x1 < 1 || y2 - y1 < 1) continue;
    out.push({ x: x1, y: y1, w: x2 - x1, h: y2 - y1, auto: true, type: f.type });
  }
  return out;
}

/** Hinweise (kein Sperrgrund) als Boxen in Originalkoordinaten, zum Umranden. */
export function hintBoxes(findings, scale) {
  return (findings ?? []).filter((f) => f.level === 'hint' && f.box).map((f) => ({ ...toOriginal(f.box, scale), type: f.type }));
}

/**
 * Anteil der Box, den die Rechtecke zusammen abdecken (Stichproben auf einem Raster; überlappende Rechtecke
 * zählen nicht doppelt).
 */
export function coverage(box, rects, steps = 24) {
  if (!(box.w > 0 && box.h > 0)) return 1;
  let hit = 0;
  for (let i = 0; i < steps; i++) {
    const y = box.y + ((i + 0.5) / steps) * box.h;
    for (let j = 0; j < steps; j++) {
      const x = box.x + ((j + 0.5) / steps) * box.w;
      if (rects.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)) hit++;
    }
  }
  return hit / (steps * steps);
}

/**
 * Was würde der Check im Pull Request trotz der Schwärzungen sperren?
 * @returns {{ nsfw: boolean, open: Array }}  nsfw: anzüglich (nicht übernehmbar); open: nicht geschwärzte Sperr-Befunde
 */
export function remainingBlocks(result, rects, scale) {
  const findings = result?.findings ?? [];
  const nsfw = findings.some((f) => f.type === 'nsfw' && f.level === 'block');
  const open = findings.filter(
    (f) => f.level === 'block' && REDACTABLE.includes(f.type) && f.box && coverage(toOriginal(f.box, scale), rects) < MIN_COVER
  );
  return { nsfw, open };
}

const TYPE_DE = { face: 'Gesicht', person: 'Person', plate: 'Kennzeichen' };
const PLURAL_DE = { face: 'Gesichter', person: 'Personen', plate: 'Kennzeichen' };

/** „1 Kennzeichen, 2 Personen“ */
export function countText(findings) {
  const n = {};
  for (const f of findings) n[f.type] = (n[f.type] ?? 0) + 1;
  return Object.entries(n)
    .map(([t, k]) => `${k} ${k === 1 ? TYPE_DE[t] ?? t : PLURAL_DE[t] ?? t}`)
    .join(', ');
}
