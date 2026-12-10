#!/usr/bin/env node
/**
 * Aufruf: node packages/builder/cli.js <quellordner> <zielordner> [--report-json <datei>]
 * Exit-Code 1 bei Problemen; dann wird nichts geschrieben.
 * --report-json: Ergebnis { ok, message?, problems } für den Kommentar im Pull Request (packages/scan/pr-comment.js).
 */
import { writeFile } from 'node:fs/promises';
import { buildDirectory, BuildError, listPhotos } from './build.js';
import { addedAtFromGit } from './git-dates.js';
import { reportDuplicates } from './report.js';

const args = process.argv.slice(2);
const ri = args.indexOf('--report-json');
const reportPath = ri >= 0 ? args[ri + 1] : null;
if (ri >= 0) args.splice(ri, 2);
const [sourceDir, outDir] = args;
const report = (r) => (reportPath ? writeFile(reportPath, JSON.stringify(r)) : null);
if (!sourceDir || !outDir) {
  console.error('Aufruf: oop-build <quellordner> <zielordner>');
  process.exit(2);
}

try {
  // Bei Dubletten das ältere Foto behalten (Git-Geschichte, falls vorhanden)
  const { found } = await listPhotos(sourceDir).catch(() => ({ found: [] }));
  const addedAt = addedAtFromGit(sourceDir, found.map((p) => p.rel));
  const { photoCount, cellCount, duplicates } = await buildDirectory({ sourceDir, outDir, log: (m) => console.log(m), addedAt });
  reportDuplicates(duplicates);
  await report({ ok: true, problems: [] });
  console.log(`Fertig: ${photoCount} Foto(s) in ${cellCount} Zelle(n) → ${outDir}`);
} catch (e) {
  if (e instanceof BuildError) {
    console.error(`Abbruch: ${e.message}`);
    for (const p of e.problems) console.error(`  - ${p}`);
    await report({ ok: false, message: e.message, problems: e.problems });
    process.exit(1);
  }
  throw e;
}
