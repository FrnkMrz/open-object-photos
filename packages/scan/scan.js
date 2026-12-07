/**
 * Inhaltsprüfung eines Fotos (Plan 4.6) in Node: anzüglich, Gesichter, Personen, Kennzeichen.
 * Bildvorbereitung mit sharp, Modelle mit onnxruntime-node. Auswertung der Ausgaben in decode.js,
 * Entscheidung (Sperre oder Hinweis) in rules.js.
 * Änderungen, die Ergebnisse verändern können: SCAN_VERSION in cache.js erhöhen (sonst gilt der Scan-Cache weiter).
 */
import ort from 'onnxruntime-node';
import sharp from 'sharp';
import { COCO, decodePlates, decodeYolox, decodeYunet, letterbox, mostlyInside, nms, nsfwProbability, tiles, toImage, touchesCut } from './decode.js';
import { evaluate } from './rules.js';

const SIZE = 640;

/** Öffnet die Modelle einmal (paths aus ensureModels). */
export async function openModels(paths) {
  const opts = { executionProviders: ['cpu'], graphOptimizationLevel: 'all' };
  const [face, objects, plate, nsfw] = await Promise.all(
    ['face', 'objects', 'plate', 'nsfw'].map((k) => ort.InferenceSession.create(paths[k], opts))
  );
  return { face, objects, plate, nsfw };
}

/**
 * Bereich eines RGB-Bildes ins Modellformat (NCHW, Float32).
 * @param {{data:Buffer, width:number, height:number}} img  rohe RGB-Pixel
 * @param {{left:number, top:number, width:number, height:number}} region
 * @param {{ size:number, center?:boolean, bgr?:boolean, scale?:(v:number)=>number, pad?:number }} o
 */
async function toTensor(img, region, { size, center = false, bgr = false, scale = (v) => v, pad = 114 }) {
  const lb = letterbox(region.width, region.height, size, center);
  const { data } = await sharp(img.data, { raw: { width: img.width, height: img.height, channels: 3 } })
    .extract(region)
    .resize(lb.nw, lb.nh, { fit: 'fill', kernel: 'linear' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const plane = size * size;
  const t = new Float32Array(3 * plane).fill(scale(pad));
  for (let y = 0; y < lb.nh; y++) {
    for (let x = 0; x < lb.nw; x++) {
      const s = (y * lb.nw + x) * 3;
      const d = (y + lb.top) * size + (x + lb.left);
      for (let c = 0; c < 3; c++) t[(bgr ? 2 - c : c) * plane + d] = scale(data[s + c]);
    }
  }
  return { tensor: new ort.Tensor('float32', t, [1, 3, size, size]), lb };
}

/**
 * Prüft ein Foto.
 * @param {Uint8Array} bytes  JPEG (oder anderes Format, das sharp liest)
 * @param {Awaited<ReturnType<typeof openModels>>} models
 * @param {object} [rules]  Schwellen (rules.js)
 * @returns {Promise<{ width:number, height:number, nsfw:number, raw:object, findings:Array, blocked:boolean }>}
 */
export async function scanPhoto(bytes, models, rules) {
  // Ausrichtung anwenden: geprüft wird das Bild so, wie es angezeigt wird
  const { data, info } = await sharp(bytes).rotate().removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  const img = { data, width: info.width, height: info.height };
  const whole = { left: 0, top: 0, width: img.width, height: img.height };
  const regions = [whole, ...tiles(img.width, img.height)];

  // Anzüglich: ganzes Bild, 224×224 ohne Seitenverhältnis (wie beim Training), RGB auf -1…1
  const nsfwIn = await sharp(img.data, { raw: { width: img.width, height: img.height, channels: 3 } })
    .resize(224, 224, { fit: 'fill', kernel: 'linear' })
    .raw()
    .toBuffer();
  const px = new Float32Array(3 * 224 * 224);
  for (let i = 0; i < 224 * 224; i++) for (let c = 0; c < 3; c++) px[c * 224 * 224 + i] = nsfwIn[i * 3 + c] / 127.5 - 1;
  const nsfwOut = await models.nsfw.run({ [models.nsfw.inputNames[0]]: new ort.Tensor('float32', px, [1, 3, 224, 224]) });
  const nsfw = nsfwProbability(nsfwOut[models.nsfw.outputNames[0]].data);

  // Gesichter und Kennzeichen: ganzes Bild und vier Ausschnitte (kleine Gesichter/Schilder im Hintergrund)
  const faces = [];
  const plates = [];
  const keep = (list, b, lb, region) => {
    if (!mostlyInside(b, lb)) return;
    const box = toImage(b, lb, region.left, region.top);
    if (!touchesCut(box, region, img.width, img.height)) list.push(box);
  };
  for (const region of regions) {
    const f = await toTensor(img, region, { size: SIZE, bgr: true, pad: 0 });
    const fo = await models.face.run({ [models.face.inputNames[0]]: f.tensor });
    for (const b of decodeYunet(fo, { size: SIZE, minScore: 0.4 })) keep(faces, b, f.lb, region);

    const p = await toTensor(img, region, { size: SIZE, center: true, scale: (v) => v / 255 });
    const po = await models.plate.run({ [models.plate.inputNames[0]]: p.tensor });
    for (const b of decodePlates(po[models.plate.outputNames[0]].data, { minScore: 0.25 })) keep(plates, b, p.lb, region);
  }

  // Personen und Autos: ganzes Bild (Personen im Hintergrund sind klein und gelten nur als Hinweis)
  const o = await toTensor(img, whole, { size: SIZE, bgr: true });
  const oo = await models.objects.run({ [models.objects.inputNames[0]]: o.tensor });
  const objects = decodeYolox(oo[models.objects.outputNames[0]].data, { size: SIZE, classes: [COCO.person, COCO.car], minScore: 0.3 })
    .filter((b) => mostlyInside(b, o.lb))
    .map((b) => toImage(b, o.lb));

  const raw = {
    nsfw,
    faces: nms(faces, 0.3),
    plates: nms(plates, 0.4),
    persons: objects.filter((b) => b.cls === COCO.person),
    cars: objects.filter((b) => b.cls === COCO.car)
  };
  const { findings, blocked } = evaluate(raw, { width: img.width, height: img.height }, rules);
  return { width: img.width, height: img.height, nsfw, raw, findings, blocked };
}
