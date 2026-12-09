/**
 * Inhaltsprüfung über alle Fotos eines Quellordners (für den Check im Pull Request und die Veröffentlichung).
 */
import { readFile } from 'node:fs/promises';
import { listPhotos } from '../builder/build.js';
import { ensureModels } from './fetch-models.js';
import { applyOverride } from './rules.js';
import { readScanCache, scanFingerprint, scanKey, writeScanCache } from './cache.js';

/**
 * @param {object} o
 * @param {string} o.sourceDir
 * @param {string} o.modelsDir
 * @param {Set<string>} [o.overrides]  Dateien (photos/…), für die eine Prüferin den Befund als Fehlalarm freigegeben hat
 * @param {Set<string>} [o.exclude]  Dateien (photos/…), die gar nicht geprüft werden (z. B. ohne Freigabe, werden ohnehin nicht veröffentlicht)
 * @param {string} [o.cachePath]  Scan-Cache (JSON); unveränderte Fotos werden nicht erneut durch die Modelle geschickt
 * @param {(msg:string)=>void} [o.log]
 * @param {(bytes:Uint8Array)=>Promise<{findings:Array, blocked:boolean}>} [o.scan]  nur für Tests: ersetzt Modelle
 * @returns {Promise<{ results: Array<{file:string, blocked:boolean, findings:Array, cached:boolean}>, blocked: Array<{file:string, findings:Array}>, stats:{scanned:number, cached:number} }>}
 */
export async function scanSource({ sourceDir, modelsDir, overrides = new Set(), exclude = new Set(), cachePath, log = () => {}, scan, fingerprint = scanFingerprint() }) {
  // Modelle erst laden, wenn wirklich ein Foto neu geprüft werden muss (warmer Cache: gar nicht)
  let scanner = scan;
  const getScanner = async () => {
    if (!scanner) {
      const { openModels, scanPhoto } = await import('./scan.js');
      const models = await openModels(await ensureModels(modelsDir, { log }));
      scanner = (bytes) => scanPhoto(bytes, models);
    }
    return scanner;
  };
  const cache = await readScanCache(cachePath, log);
  const { found } = await listPhotos(sourceDir);
  const results = [];
  const stats = { scanned: 0, cached: 0 };
  for (const p of found) {
    if (exclude.has(p.rel)) continue;
    const bytes = new Uint8Array(await readFile(p.file));
    const key = scanKey(bytes, fingerprint);
    let r = cache.get(key);
    const cached = Boolean(r);
    if (cached) {
      stats.cached++;
    } else {
      r = await (await getScanner())(bytes);
      cache.set(key, r);
      stats.scanned++;
    }
    if (overrides.has(p.rel)) r = applyOverride(r);
    results.push({ file: p.rel, blocked: r.blocked, findings: r.findings, cached });
  }
  await writeScanCache(cachePath, cache);
  log(`Inhaltsprüfung: ${stats.scanned} Foto(s) neu geprüft, ${stats.cached} aus dem Cache${cachePath ? '' : ' (kein Cache eingerichtet)'}`);
  return { results, blocked: results.filter((r) => r.blocked), stats };
}

/** Text für Protokoll und Zusammenfassung (Markdown). */
export function formatReport(results) {
  const lines = [];
  for (const r of results) {
    if (!r.findings.length) continue;
    lines.push(`- ${r.blocked ? '✗' : '!'} \`${r.file}\``);
    for (const f of r.findings) {
      const label = f.level === 'block' ? 'Sperre' : f.overridden ? 'Fehlalarm freigegeben' : 'Hinweis';
      lines.push(`  - ${label}: ${f.text}`);
    }
  }
  const blocked = results.filter((r) => r.blocked).length;
  const head = `Inhaltsprüfung: ${results.length} Foto(s), ${blocked} gesperrt, ${results.filter((r) => !r.blocked && r.findings.length).length} mit Hinweis`;
  return [head, ...lines].join('\n');
}
