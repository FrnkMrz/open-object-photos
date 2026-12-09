/**
 * Inhaltsprüfung im Browser (Plan 4.6.2, Stufe 2): dieselben Modelle und derselbe Ablauf (pipeline.js) wie der
 * Check im Pull Request, hier mit onnxruntime-web (WebAssembly) und OffscreenCanvas. Läuft im Worker
 * (site/upload/scan-worker.js). Das Foto verlässt den Browser nicht; geladen werden nur die Modelldateien, von
 * derselben Seite (GitHub Pages), mit Prüfsumme aus models.js.
 *
 * Ergebnisse sind Vorschläge und können in Einzelfällen leicht vom Check abweichen (anderes Verkleinern). Die Sperre
 * bleibt der Check im Pull Request und in der Veröffentlichung.
 */
import { MODELS } from './models.js';
import { runScan } from './pipeline.js';

const CACHE_NAME = 'oop-scan-models';

async function sha256Hex(buf) {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Lädt eine Modelldatei: zuerst aus dem Cache des Browsers, sonst von modelBase. Prüfsumme muss stimmen.
 * @returns {Promise<Uint8Array>}
 */
async function loadModel(m, modelBase, { fetchImpl, onBytes }) {
  const url = new URL(m.file, modelBase).href;
  const key = `${url}#${m.sha256}`; // neue Fassung = neue Prüfsumme = neuer Eintrag
  let cache = null;
  try {
    cache = await caches.open(CACHE_NAME);
  } catch {
    /* ohne Cache Storage (privates Surfen): jedes Mal laden */
  }
  const hit = await cache?.match(key);
  if (hit) {
    const buf = await hit.arrayBuffer();
    if ((await sha256Hex(buf)) === m.sha256) {
      onBytes(m.bytes);
      return new Uint8Array(buf);
    }
    await cache.delete(key);
  }
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`Modell ${m.name}: HTTP ${res.status}`);
  // Fortschritt mitzählen (die großen Modelle sind 36 und 87 MB)
  const reader = res.body?.getReader();
  let buf;
  if (reader) {
    const parts = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.length;
      onBytes(value.length);
    }
    buf = new Uint8Array(got);
    let o = 0;
    for (const p of parts) {
      buf.set(p, o);
      o += p.length;
    }
  } else {
    buf = new Uint8Array(await res.arrayBuffer());
    onBytes(buf.length);
  }
  if ((await sha256Hex(buf)) !== m.sha256) throw new Error(`Modell ${m.name}: falsche Prüfsumme`);
  try {
    await cache?.put(key, new Response(buf));
  } catch {
    /* Speicher voll: dann eben beim nächsten Mal neu laden */
  }
  return buf;
}

/**
 * @param {object} o
 * @param {typeof import('onnxruntime-web')} o.ort
 * @param {string} o.modelBase  Ordner der Modelldateien (URL mit / am Ende)
 * @param {(p:{loaded:number,total:number})=>void} [o.onLoad]  Ladefortschritt der Modelle in Bytes
 */
export function createScanner({ ort, modelBase, fetchImpl = (u) => fetch(u), onLoad = () => {} }) {
  let sessions = null;
  const total = Object.values(MODELS).reduce((s, m) => s + m.bytes, 0);

  async function open() {
    let loaded = 0;
    const onBytes = (n) => onLoad({ loaded: (loaded += n), total });
    const out = {};
    // nacheinander: weniger Speicher auf einmal, und ein Fehler bricht früh ab
    for (const [kind, m] of Object.entries(MODELS)) {
      const bytes = await loadModel(m, modelBase, { fetchImpl, onBytes });
      out[kind] = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    }
    return out;
  }

  const ready = () => (sessions ??= open().catch((e) => {
    sessions = null; // nächster Versuch lädt neu
    throw e;
  }));

  /**
   * Prüft ein Bild (ImageBitmap, aufrecht, schon auf die Größe des veröffentlichten Fotos verkleinert).
   * @returns {Promise<{ width:number, height:number, nsfw:number, findings:Array, blocked:boolean }>}
   */
  async function scan(bitmap, { onStep } = {}) {
    const models = await ready();
    const { width, height } = bitmap;
    const canvas = new OffscreenCanvas(1, 1);
    const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
    const crop = async (r, nw, nh) => {
      canvas.width = nw;
      canvas.height = nh;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'medium';
      ctx.drawImage(bitmap, r.left, r.top, r.width, r.height, 0, 0, nw, nh);
      const rgba = ctx.getImageData(0, 0, nw, nh).data;
      const rgb = new Uint8Array(nw * nh * 3);
      for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
        rgb[j] = rgba[i];
        rgb[j + 1] = rgba[i + 1];
        rgb[j + 2] = rgba[i + 2];
      }
      return rgb;
    };
    const infer = async (kind, data, size) => {
      const s = models[kind];
      const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', data, [1, 3, size, size]) });
      return Object.assign(Object.create(null), out, { first: out[s.outputNames[0]] });
    };
    const r = await runScan({ width, height, crop, infer, onStep });
    return { width: r.width, height: r.height, nsfw: r.nsfw, findings: r.findings, blocked: r.blocked };
  }

  return { ready, scan };
}
