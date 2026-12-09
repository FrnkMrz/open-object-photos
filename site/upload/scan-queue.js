// Warteschlange der Inhaltsprüfung im Browser: Fotos werden gleich nach der Auswahl nacheinander geprüft
// (Worker, scan-worker.js), während die Person schon das erste bearbeitet. Ergebnis landet am Eintrag:
//   item.scan = { status: 'queued'|'running'|'done'|'off', result?, scale?, error? }
//   item.scanDone: Promise, erfüllt sobald status 'done' oder 'off' ist
// 'off' heißt: keine Prüfung möglich (alter Browser, Modelle nicht ladbar). Das sperrt nie etwas; die Sperre ist
// der Check im Pull Request.
import { loadPhoto, outputSize } from '../packages/redact/browser.js';

export function createScanQueue({ onChange = () => {}, onLoad = () => {} } = {}) {
  const waiting = [];
  let worker = null;
  let broken = null; // Grund, warum gar nicht geprüft werden kann
  let succeeded = false;
  let running = false;
  let seq = 0;
  const replies = new Map();

  const supported = typeof Worker === 'function' && typeof OffscreenCanvas === 'function' && typeof createImageBitmap === 'function';
  if (!supported) broken = 'Dieser Browser kann die Prüfung nicht ausführen';

  function settle(item, scan) {
    item.scan = scan;
    if (scan.status === 'done' || scan.status === 'off') item.resolveScan?.();
    onChange(item);
  }

  function startWorker() {
    if (worker) return worker;
    worker = new Worker(new URL('./scan-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'load') return onLoad(m);
      replies.get(m.id)?.(m);
      replies.delete(m.id);
    };
    worker.onerror = (e) => {
      // Worker ließ sich nicht starten (z. B. Modul nicht ladbar): alle offenen Antworten scheitern
      e.preventDefault?.();
      for (const [, r] of replies) r({ type: 'error', message: e.message || 'Prüfung abgestürzt' });
      replies.clear();
      worker = null;
    };
    return worker;
  }

  function ask(bitmap) {
    const id = ++seq;
    return new Promise((resolve) => {
      replies.set(id, resolve);
      startWorker().postMessage({ id, bitmap }, [bitmap]);
    });
  }

  async function pump() {
    if (running) return;
    running = true;
    try {
      while (waiting.length) {
        const item = waiting.shift();
        if (item.scan?.status !== 'queued') continue;
        if (broken) {
          settle(item, { status: 'off', error: broken });
          continue;
        }
        settle(item, { status: 'running' });
        let photo = null;
        try {
          photo = await loadPhoto(item.file);
          const size = outputSize(photo.width, photo.height);
          const small = await createImageBitmap(photo.bitmap, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high' });
          photo.bitmap.close?.();
          photo = null;
          const reply = await ask(small);
          if (reply.type === 'done') {
            succeeded = true;
            settle(item, { status: 'done', result: reply.result, scale: size.scale });
          } else {
            // Scheitert schon das erste Foto, liegt es an Modellen oder Browser: dann alle weiteren gar nicht erst versuchen
            if (!succeeded) broken = reply.message;
            settle(item, { status: 'off', error: reply.message });
          }
        } catch (e) {
          settle(item, { status: 'off', error: e?.message ?? String(e) });
        } finally {
          photo?.bitmap.close?.();
        }
      }
    } finally {
      running = false;
    }
  }

  return {
    /** Foto zur Prüfung anstellen (nur einmal je Eintrag). */
    add(item) {
      if (item.scan || !item.file) return;
      item.scanDone = new Promise((r) => (item.resolveScan = r));
      item.scan = { status: 'queued' };
      waiting.push(item);
      onChange(item);
      pump();
    },
    /** Dieses Foto als nächstes prüfen (z. B. das gerade offene). */
    prioritize(item) {
      const i = waiting.indexOf(item);
      if (i > 0) waiting.unshift(...waiting.splice(i, 1));
    },
    /** Alles Wartende verwerfen (Sammlung geleert). */
    clear() {
      for (const it of waiting.splice(0)) settle(it, { status: 'off', error: 'verworfen' });
    }
  };
}
