/**
 * Cache der Inhaltsprüfung: Ein unverändertes Foto muss nicht bei jedem Lauf neu durch die Modelle (Actions-Minuten).
 *
 * Schlüssel je Foto = SHA-256 des Dateiinhalts + Modellstand (Prüfsummen aus models.js) + Prüfstand
 * (Schwellen aus rules.js und SCAN_VERSION). Ändert sich eines davon, passt der Schlüssel nicht mehr und das Foto
 * wird neu geprüft. Gespeichert wird das Ergebnis vor einer Fehlalarm-Freigabe: Ob „Erkennung geprüft“ gilt,
 * entscheidet jeder Lauf neu.
 *
 * Der Cache entscheidet nie allein: Ein Eintrag, der nicht genau passt oder unvollständig ist, gilt als fehlend.
 */
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { MODELS } from './models.js';
import { DEFAULT_RULES } from './rules.js';

/**
 * Stand der Bildvorbereitung und Auswertung (scan.js, decode.js). Bei jeder Änderung dort, die Ergebnisse
 * verändern kann, erhöhen: Dann wird jedes Foto neu geprüft.
 */
export const SCAN_VERSION = 1;
export const SCAN_CACHE_FORMAT = 1;

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/** Fingerabdruck von Modellen und Regeln (ändert sich mit jeder Prüfsumme oder Schwelle). */
export function scanFingerprint(models = MODELS, rules = DEFAULT_RULES, version = SCAN_VERSION) {
  const m = Object.entries(models)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}:${v.sha256}`);
  return sha256(JSON.stringify({ m, rules, version }));
}

/** Schlüssel eines Fotos: Inhalt + Fingerabdruck. */
export function scanKey(bytes, fingerprint) {
  return `${sha256(bytes)}:${fingerprint}`;
}

const validFinding = (f) =>
  f && typeof f === 'object' && typeof f.type === 'string' && (f.level === 'block' || f.level === 'hint') && typeof f.score === 'number' && typeof f.text === 'string';

/**
 * Cache-Objekt. `get` liefert { findings, blocked } oder null; `set` merkt sich ein Ergebnis; `toJSON` enthält nur
 * die Einträge, die dieser Lauf gebraucht hat (gelöschte Fotos fallen heraus).
 */
export function createScanCache(json) {
  const entries = new Map();
  if (json && typeof json === 'object' && json.format === SCAN_CACHE_FORMAT && json.entries && typeof json.entries === 'object') {
    for (const [k, v] of Object.entries(json.entries)) {
      if (/^[0-9a-f]{64}:[0-9a-f]{64}$/.test(k) && v && Array.isArray(v.findings) && v.findings.every(validFinding)) {
        // blocked immer aus den Befunden ableiten, nie dem gespeicherten Wert glauben
        entries.set(k, { findings: v.findings, blocked: v.findings.some((f) => f.level === 'block') });
      }
    }
  }
  const used = new Map();
  return {
    get(key) {
      const v = entries.get(key);
      if (v) used.set(key, v);
      return v ?? null;
    },
    set(key, { findings }) {
      const v = { findings, blocked: findings.some((f) => f.level === 'block') };
      entries.set(key, v);
      used.set(key, v);
    },
    get size() {
      return entries.size;
    },
    toJSON() {
      return { format: SCAN_CACHE_FORMAT, entries: Object.fromEntries([...used.entries()].sort(([a], [b]) => a.localeCompare(b))) };
    }
  };
}

/** Liest den Cache aus einer Datei; fehlt sie oder ist sie kaputt, beginnt ein leerer Cache. */
export async function readScanCache(path, log = () => {}) {
  if (!path) return createScanCache(null);
  try {
    return createScanCache(JSON.parse(await readFile(path, 'utf8')));
  } catch (e) {
    if (e.code !== 'ENOENT') log(`Scan-Cache unlesbar, wird neu aufgebaut (${e.message})`);
    return createScanCache(null);
  }
}

export async function writeScanCache(path, cache) {
  if (path) await writeFile(path, `${JSON.stringify(cache.toJSON())}\n`);
}
