#!/usr/bin/env node
/**
 * Aufruf: node packages/builder/cli.js <quellordner> <zielordner>
 * Exit-Code 1 bei Problemen; dann wird nichts geschrieben.
 */
import { buildDirectory, BuildError, listPhotos } from './build.js';
import { addedAtFromGit } from './git-dates.js';
import { reportDuplicates } from './report.js';

const [sourceDir, outDir] = process.argv.slice(2);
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
  console.log(`Fertig: ${photoCount} Foto(s) in ${cellCount} Zelle(n) → ${outDir}`);
} catch (e) {
  if (e instanceof BuildError) {
    console.error(`Abbruch: ${e.message}`);
    for (const p of e.problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  throw e;
}
