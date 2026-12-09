/**
 * Inhaltsprüfung eines Fotos (Plan 4.6) in Node: anzüglich, Gesichter, Personen, Kennzeichen.
 * Bildvorbereitung mit sharp, Modelle mit onnxruntime-node. Der Ablauf selbst steht in pipeline.js (gleich im
 * Browser), die Auswertung der Ausgaben in decode.js, die Entscheidung (Sperre oder Hinweis) in rules.js.
 * Änderungen, die Ergebnisse verändern können: SCAN_VERSION in cache.js erhöhen (sonst gilt der Scan-Cache weiter).
 */
import ort from 'onnxruntime-node';
import sharp from 'sharp';
import { runScan } from './pipeline.js';

/** Öffnet die Modelle einmal (paths aus ensureModels). */
export async function openModels(paths) {
  const opts = { executionProviders: ['cpu'], graphOptimizationLevel: 'all' };
  const [face, objects, plate, nsfw] = await Promise.all(
    ['face', 'objects', 'plate', 'nsfw'].map((k) => ort.InferenceSession.create(paths[k], opts))
  );
  return { face, objects, plate, nsfw };
}

/** infer() für pipeline.js über onnxruntime-node. */
export function inferWith(models, Tensor = ort.Tensor) {
  return async (kind, data, size) => {
    const s = models[kind];
    const out = await s.run({ [s.inputNames[0]]: new Tensor('float32', data, [1, 3, size, size]) });
    return Object.assign(Object.create(null), out, { first: out[s.outputNames[0]] });
  };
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
  const raw = { width: info.width, height: info.height, channels: 3 };
  const crop = async (region, nw, nh) =>
    (await sharp(data, { raw }).extract(region).resize(nw, nh, { fit: 'fill', kernel: 'linear' }).raw().toBuffer({ resolveWithObject: true })).data;
  return runScan({ width: info.width, height: info.height, crop, infer: inferWith(models), rules });
}
