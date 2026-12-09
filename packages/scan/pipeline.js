/**
 * Ablauf der Inhaltsprüfung, ohne Abhängigkeiten: gleich in Node (scan.js: sharp + onnxruntime-node) und im Browser
 * (browser.js: OffscreenCanvas + onnxruntime-web). Die Umgebung liefert nur zwei Dinge:
 *   crop(region, nw, nh)  → RGB-Pixel (Uint8Array, nw·nh·3) des Bildbereichs, auf nw×nh skaliert
 *   infer(kind, data, size) → Ausgaben des Modells kind ('face'|'objects'|'plate'|'nsfw') als { name: { data } }
 *                             plus first (erste Ausgabe), Eingabe Float32 NCHW [1, 3, size, size]
 * Änderungen hier, die Ergebnisse verändern können: SCAN_VERSION in cache.js erhöhen.
 */
import { COCO, decodePlates, decodeYolox, decodeYunet, letterbox, mostlyInside, nms, nsfwProbability, tiles, toImage, touchesCut } from './decode.js';
import { evaluate } from './rules.js';

export const SCAN_SIZE = 640;
const NSFW_SIZE = 224;

/** Bereich ins Modellformat (NCHW, Float32), eingepasst mit Rand. */
async function toTensor(crop, region, { size, center = false, bgr = false, scale = (v) => v, pad = 114 }) {
  const lb = letterbox(region.width, region.height, size, center);
  const data = await crop(region, lb.nw, lb.nh);
  const plane = size * size;
  const t = new Float32Array(3 * plane).fill(scale(pad));
  for (let y = 0; y < lb.nh; y++) {
    for (let x = 0; x < lb.nw; x++) {
      const s = (y * lb.nw + x) * 3;
      const d = (y + lb.top) * size + (x + lb.left);
      for (let c = 0; c < 3; c++) t[(bgr ? 2 - c : c) * plane + d] = scale(data[s + c]);
    }
  }
  return { tensor: t, lb };
}

/**
 * Prüft ein Bild (aufrecht, Größe width×height).
 * @param {{ width:number, height:number, crop:Function, infer:Function, rules?:object, onStep?:(step:string)=>void }} o
 * @returns {Promise<{ width:number, height:number, nsfw:number, raw:object, findings:Array, blocked:boolean }>}
 */
export async function runScan({ width, height, crop, infer, rules, onStep = () => {} }) {
  const whole = { left: 0, top: 0, width, height };
  const regions = [whole, ...tiles(width, height)];

  // Anzüglich: ganzes Bild, 224×224 ohne Seitenverhältnis (wie beim Training), RGB auf -1…1
  onStep('nsfw');
  const nsfwIn = await crop(whole, NSFW_SIZE, NSFW_SIZE);
  const plane = NSFW_SIZE * NSFW_SIZE;
  const px = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) for (let c = 0; c < 3; c++) px[c * plane + i] = nsfwIn[i * 3 + c] / 127.5 - 1;
  const nsfw = nsfwProbability((await infer('nsfw', px, NSFW_SIZE)).first.data);

  // Gesichter und Kennzeichen: ganzes Bild und vier Ausschnitte (kleine Gesichter/Schilder im Hintergrund)
  const faces = [];
  const plates = [];
  const keep = (list, b, lb, region) => {
    if (!mostlyInside(b, lb)) return;
    const box = toImage(b, lb, region.left, region.top);
    if (!touchesCut(box, region, width, height)) list.push(box);
  };
  for (const region of regions) {
    onStep('face');
    const f = await toTensor(crop, region, { size: SCAN_SIZE, bgr: true, pad: 0 });
    const fo = await infer('face', f.tensor, SCAN_SIZE);
    for (const b of decodeYunet(fo, { size: SCAN_SIZE, minScore: 0.4 })) keep(faces, b, f.lb, region);

    onStep('plate');
    const p = await toTensor(crop, region, { size: SCAN_SIZE, center: true, scale: (v) => v / 255 });
    const po = await infer('plate', p.tensor, SCAN_SIZE);
    for (const b of decodePlates(po.first.data, { minScore: 0.25 })) keep(plates, b, p.lb, region);
  }

  // Personen und Autos: ganzes Bild (Personen im Hintergrund sind klein und gelten nur als Hinweis)
  onStep('objects');
  const o = await toTensor(crop, whole, { size: SCAN_SIZE, bgr: true });
  const oo = await infer('objects', o.tensor, SCAN_SIZE);
  const objects = decodeYolox(oo.first.data, { size: SCAN_SIZE, classes: [COCO.person, COCO.car], minScore: 0.3 })
    .filter((b) => mostlyInside(b, o.lb))
    .map((b) => toImage(b, o.lb));

  const raw = {
    nsfw,
    faces: nms(faces, 0.3),
    plates: nms(plates, 0.4),
    persons: objects.filter((b) => b.cls === COCO.person),
    cars: objects.filter((b) => b.cls === COCO.car)
  };
  const { findings, blocked } = evaluate(raw, { width, height }, rules);
  return { width, height, nsfw, raw, findings, blocked };
}
