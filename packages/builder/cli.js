#!/usr/bin/env node
/**
 * Aufruf: node packages/builder/cli.js <quellordner> <zielordner>
 * Exit-Code 1 bei Problemen; dann wird nichts geschrieben.
 */
import { buildDirectory, BuildError } from './build.js';

const [sourceDir, outDir] = process.argv.slice(2);
if (!sourceDir || !outDir) {
  console.error('Aufruf: oop-build <quellordner> <zielordner>');
  process.exit(2);
}

try {
  const { photoCount, cellCount } = await buildDirectory({ sourceDir, outDir, log: (m) => console.log(m) });
  console.log(`Fertig: ${photoCount} Foto(s) in ${cellCount} Zelle(n) → ${outDir}`);
} catch (e) {
  if (e instanceof BuildError) {
    console.error(`Abbruch: ${e.message}`);
    for (const p of e.problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  throw e;
}
