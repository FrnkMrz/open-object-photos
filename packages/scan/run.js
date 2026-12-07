/**
 * Inhaltsprüfung über alle Fotos eines Quellordners (für den Check im Pull Request und die Veröffentlichung).
 */
import { readFile } from 'node:fs/promises';
import { listPhotos } from '../builder/build.js';
import { ensureModels } from './fetch-models.js';
import { applyOverride } from './rules.js';
import { openModels, scanPhoto } from './scan.js';

/**
 * @param {object} o
 * @param {string} o.sourceDir
 * @param {string} o.modelsDir
 * @param {Set<string>} [o.overrides]  Dateien (photos/…), für die eine Prüferin den Befund als Fehlalarm freigegeben hat
 * @param {(msg:string)=>void} [o.log]
 * @returns {Promise<{ results: Array<{file:string, blocked:boolean, findings:Array}>, blocked: Array<{file:string, findings:Array}> }>}
 */
export async function scanSource({ sourceDir, modelsDir, overrides = new Set(), log = () => {} }) {
  const models = await openModels(await ensureModels(modelsDir, { log }));
  const { found } = await listPhotos(sourceDir);
  const results = [];
  for (const p of found) {
    let r = await scanPhoto(new Uint8Array(await readFile(p.file)), models);
    if (overrides.has(p.rel)) r = applyOverride(r);
    results.push({ file: p.rel, blocked: r.blocked, findings: r.findings });
  }
  return { results, blocked: results.filter((r) => r.blocked) };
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
