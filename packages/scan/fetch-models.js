#!/usr/bin/env node
/**
 * Lädt die Modelle der Inhaltsprüfung in einen Ordner und prüft die Prüfsummen.
 * Schon vorhandene Dateien mit richtiger Prüfsumme werden nicht neu geladen (GitHub-Actions-Cache).
 *
 * Aufruf: node packages/scan/fetch-models.js <ordner>
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODELS } from './models.js';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Stellt sicher, dass alle Modelle in dir liegen; liefert { kind: pfad }. */
export async function ensureModels(dir, { fetch: fetchImpl = globalThis.fetch, log = () => {} } = {}) {
  await mkdir(dir, { recursive: true });
  const paths = {};
  for (const [kind, m] of Object.entries(MODELS)) {
    const file = path.join(dir, m.file);
    paths[kind] = file;
    try {
      if (sha256(await readFile(file)) === m.sha256) continue;
    } catch {
      /* fehlt */
    }
    log(`Lade ${m.name} (${Math.round(m.bytes / 1e6)} MB) …`);
    const res = await fetchImpl(m.url, { redirect: 'follow' });
    if (!res.ok) throw new Error(`${m.name}: HTTP ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const got = sha256(bytes);
    if (got !== m.sha256) throw new Error(`${m.name}: falsche Prüfsumme ${got}, erwartet ${m.sha256}`);
    await writeFile(`${file}.part`, bytes);
    await rename(`${file}.part`, file);
  }
  return paths;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir) {
    console.error('Aufruf: fetch-models <ordner>');
    process.exit(2);
  }
  try {
    await ensureModels(dir, { log: (m) => console.log(m) });
    console.log(`Modelle bereit in ${dir}`);
  } catch (e) {
    console.error(`Abbruch: ${e.message}`);
    process.exit(1);
  }
}
