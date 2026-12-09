// Worker der Inhaltsprüfung (Plan 4.6.2, Stufe 2): prüft Fotos nacheinander, ohne die Seite aufzuhalten.
// Nachricht rein: { id, bitmap } (ImageBitmap, übertragen). Raus: { id, type: 'load'|'done'|'error', … }.
// Nichts geht ins Netz außer den Modelldateien und der WebAssembly-Laufzeit von dieser Seite.
import * as ort from '../packages/scan/vendor/ort/ort.wasm.bundle.min.mjs';
import { createScanner } from '../packages/scan/browser.js';

const vendor = new URL('../packages/scan/vendor/ort/', import.meta.url).href;
ort.env.wasm.wasmPaths = vendor;
// Ohne Cross-Origin-Isolation (GitHub Pages) gibt es keine Threads; ein Kern reicht im Hintergrund
ort.env.wasm.numThreads = 1;

const scanner = createScanner({
  ort,
  modelBase: new URL('../models/', import.meta.url).href,
  onLoad: (p) => postMessage({ type: 'load', ...p })
});

let chain = Promise.resolve();
self.onmessage = (e) => {
  const { id, bitmap } = e.data;
  chain = chain.then(async () => {
    try {
      const result = await scanner.scan(bitmap);
      postMessage({ id, type: 'done', result });
    } catch (err) {
      postMessage({ id, type: 'error', message: String(err?.message ?? err) });
    } finally {
      bitmap.close?.();
    }
  });
};
