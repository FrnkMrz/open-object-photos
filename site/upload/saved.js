/**
 * Fertig bearbeitete Fotos der Sammlung im Browser sichern (IndexedDB), bis sie eingereicht sind.
 * So geht die Arbeit nicht verloren, wenn die Seite neu lädt, abstürzt oder das Einreichen scheitert.
 * Gespeichert werden nur bereinigte Fotos (ohne Kameradaten, Schwärzungen eingebrannt), nichts verlässt das Gerät.
 * Ohne IndexedDB (z. B. gesperrt) läuft die Seite wie bisher, nur ohne Sicherung.
 */
const DB = 'oop-upload';
const STORE = 'ready';

let dbPromise = null;
function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'savedName' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).catch((e) => {
    dbPromise = null;
    throw e;
  });
  return dbPromise;
}

async function run(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const result = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(result?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

/** Alle gesicherten Fotos, älteste zuerst. */
export async function loadSaved() {
  try {
    const all = (await run('readonly', (s) => s.getAll())) ?? [];
    return all.sort((a, b) => (a.savedAt ?? 0) - (b.savedAt ?? 0));
  } catch {
    return [];
  }
}

/** Sichert ein fertiges Foto. Liefert false, wenn das nicht ging (Speicher voll oder gesperrt). */
export async function saveItem(it) {
  try {
    await run('readwrite', (s) =>
      s.put({
        savedName: it.savedName,
        kind: it.kind,
        bytes: it.bytes,
        name: it.file?.name ?? it.name ?? it.savedName,
        sha: it.sha ?? null,
        fingerprint: it.fingerprint ?? null,
        pos: it.pos ?? null,
        object: it.object ?? null,
        savedAt: Date.now()
      })
    );
    return true;
  } catch {
    return false;
  }
}

/** Entfernt Fotos aus der Sicherung (eingereicht, übersprungen, Sammlung geleert). */
export async function removeSaved(names) {
  if (!names.length) return;
  try {
    await run('readwrite', (s) => {
      for (const n of names) s.delete(n);
    });
  } catch {
    /* egal: schlimmstenfalls taucht ein Foto beim nächsten Öffnen noch einmal auf und wird als eingereicht erkannt */
  }
}
