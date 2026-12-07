#!/usr/bin/env node
/**
 * Veröffentlichen mit Freigabe-Prüfung (läuft in der GitHub Action des privaten Quell-Repos).
 *
 * Aufruf: node packages/publish/cli.js <quellordner> <zielordner> --repo <owner/name> [--branch main] [--models <ordner>]
 *          [--approval-cache <datei>] [--scan-cache <datei>]
 *   - <quellordner> ist ein Git-Checkout mit voller Geschichte (fetch-depth: 0)
 *   - Umgebungsvariable GITHUB_TOKEN: Lesezugriff auf Pull Requests des Quell-Repos
 *   - --approval-cache: GitHub-Fakten gemergter Pull Requests zwischen den Läufen (spart API-Abfragen);
 *     die Regeln aus reviewers.json gelten trotzdem bei jedem Lauf neu. Fehlt oder passt die Datei nicht,
 *     fragt der Lauf GitHub.
 *   - --scan-cache: Ergebnisse der Inhaltsprüfung je Fotoinhalt, Modell- und Regelstand (siehe packages/scan/cache.js)
 *
 * Bricht ab (Exit 1), wenn auch nur ein Foto keine nachweisbare Freigabe hat. Dann wird nichts gebaut.
 * Mit --models läuft danach die Inhaltsprüfung (Plan 4.6): Ein gesperrtes Foto ohne Prüfvermerk „Erkennung geprüft“
 * (bei anzüglichen Bildern auch mit) bricht ebenfalls ab.
 */
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildDirectory, BuildError, listPhotos } from '../builder/build.js';
import { reportDuplicates } from '../builder/report.js';
import { addedAtFromGit } from '../builder/git-dates.js';
import { ApprovalError, checkApprovals, githubClient, loadApprovalCache, parseReviewers, serializeApprovalCache } from './approvals.js';
import { formatReport, scanSource } from '../scan/run.js';
import { objectGroups, pagesUrl, photoMapJobs, readCells, renderIndexPage, uploadLink } from './index-page.js';
import { buildMiniMaps } from './minimap.js';
import { buildPlaces, loadPreviousPlaces } from './places.js';

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
}

const [sourceDir, outDir] = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !all[i - 1]?.startsWith('--'));
const repo = arg('repo');
const branch = arg('branch', 'main');
const modelsDir = arg('models');
const approvalCachePath = arg('approval-cache');
const scanCachePath = arg('scan-cache');
// Öffentliches Repo wie im Workflow: Variable PUBLIC_REPO, sonst <konto>/fotos
const publicRepo = process.env.PUBLIC_REPO || (repo ? `${repo.split('/')[0]}/fotos` : '');
if (!sourceDir || !outDir || !repo) {
  console.error('Aufruf: publish <quellordner> <zielordner> --repo <owner/name> [--branch main]');
  process.exit(2);
}

try {
  const reviewers = parseReviewers(JSON.parse(await readFile(path.join(sourceDir, 'reviewers.json'), 'utf8')));
  const { found, problems } = await listPhotos(sourceDir);
  if (problems.length) throw new BuildError('Quellordner unsauber', problems);

  const lastCommitByFile = {};
  for (const p of found) {
    lastCommitByFile[p.rel] = execFileSync('git', ['-C', sourceDir, 'log', '-1', '--format=%H', '--', p.rel], { encoding: 'utf8' }).trim();
  }

  let cacheJson = null;
  if (approvalCachePath) {
    try {
      cacheJson = JSON.parse(await readFile(approvalCachePath, 'utf8'));
    } catch (e) {
      if (e.code !== 'ENOENT') console.log(`::warning::Freigabe-Cache unlesbar, wird neu aufgebaut (${e.message})`);
    }
  }
  const cache = loadApprovalCache(cacheJson, { repo, branch });
  if (cache.dropped === -1) console.log('Freigabe-Cache gehört zu anderem Repo/Zweig/Format, wird neu aufgebaut.');
  else if (cache.dropped > 0) console.log(`Freigabe-Cache: ${cache.dropped} ungültige Einträge verworfen.`);
  const get = githubClient({ token: process.env.GITHUB_TOKEN });
  const { approved, rejected, stats } = await checkApprovals({ repo, branch, lastCommitByFile, reviewers, get, cache });
  console.log(`Freigabe-Prüfung: ${get.count} GitHub-Abfrage(n), ${stats.fromCache} Pull Request(s) aus dem Cache, ${stats.fetched} neu geladen`);
  if (approvalCachePath) {
    await writeFile(approvalCachePath, `${JSON.stringify(serializeApprovalCache(cache, { repo, branch, used: stats.usedCommits }))}\n`);
  }

  console.log(`Freigabe-Prüfung: ${approved.length} freigegeben, ${rejected.length} ohne Freigabe`);
  for (const a of approved) {
    console.log(`  ✓ ${a.file}  PR #${a.pr}  ${a.mode === 'self' ? `Selbstfreigabe (Ausnahme) durch ${a.by}` : `freigegeben von ${a.by}`}`);
  }
  for (const r of rejected) console.log(`  ✗ ${r.file}${r.pr ? `  PR #${r.pr}` : ''}  ${r.reason}`);
  if (rejected.length) {
    console.error('Abbruch: Fotos ohne Freigabe. Das öffentliche Verzeichnis bleibt unverändert.');
    process.exit(1);
  }

  if (modelsDir) {
    const overrides = new Set(approved.filter((a) => a.scanOverride).map((a) => a.file));
    const { results, blocked } = await scanSource({ sourceDir, modelsDir, overrides, cachePath: scanCachePath, log: (m) => console.log(m) });
    console.log(formatReport(results));
    for (const f of overrides) console.log(`  Fehlalarm-Freigabe (Prüfvermerk „Erkennung geprüft“): ${f}`);
    if (blocked.length) {
      console.error('Abbruch: Inhaltsprüfung hat Fotos gesperrt. Das öffentliche Verzeichnis bleibt unverändert.');
      process.exit(1);
    }
  } else {
    console.log('::warning::Inhaltsprüfung nicht eingerichtet (--models fehlt), Fotos nur auf Freigabe und Metadaten geprüft.');
  }

  // Wann kam jedes Foto ins Repo? Bei Dubletten bleibt das ältere veröffentlicht.
  const addedAt = addedAtFromGit(sourceDir, found.map((p) => p.rel));
  // Vor dem Bauen lesen: Ortsnamen der letzten Veröffentlichung als Cache
  const log = (m) => console.log(m);
  const previousPlaces = await loadPreviousPlaces({ publicRepo, log });
  const { manifest, photoCount, cellCount, duplicates, published } = await buildDirectory({ sourceDir, outDir, log: (m) => console.log(m), allowEmpty: true, addedAt });
  reportDuplicates(duplicates);
  await writeFile(path.join(outDir, '.nojekyll'), '');
  let places = null;
  try {
    places = await buildPlaces({ published, previous: previousPlaces, log });
    await writeFile(path.join(outDir, 'places.json'), JSON.stringify(places) + '\n');
  } catch (e) {
    console.log(`::warning::Ortsnamen nicht geschrieben (${e.message}); die Fotos werden trotzdem veröffentlicht.`);
  }
  const cells = await readCells(outDir, manifest);
  // Kartenbilder für die Gruppen „Am selben Objekt“ und je Foto (bisherige aus dem öffentlichen Verzeichnis übernehmen)
  let miniMaps = {};
  try {
    miniMaps = await buildMiniMaps({ groups: [...objectGroups(cells, places), ...photoMapJobs(cells)], outDir, previousBase: pagesUrl(publicRepo), log });
  } catch (e) {
    console.log(`::warning::Kartenbilder nicht erstellt (${e.message}); die Seite verlinkt dann nur die große Karte.`);
  }
  await writeFile(
    path.join(outDir, 'index.html'),
    renderIndexPage(manifest, cells, {
      uploadUrl: uploadLink(repo, pagesUrl(publicRepo)),
      places,
      miniMaps
    })
  );
  await writeFile(
    path.join(outDir, 'README.md'),
    `# ${manifest.publisher}: Objektfotos\n\nÖffentliches Fotoverzeichnis nach dem Format von [open-object-photos](https://github.com/FrnkMrz/open-object-photos).\n` +
      `Automatisch erzeugt, ohne Git-Geschichte, bitte nichts von Hand ändern.\n\n` +
      `- Fotos: ${photoCount} in ${cellCount} Zelle(n)\n- Stand: ${manifest.updated}\n- Lizenz: ${manifest.license}\n- Meldungen: ${manifest.contact}\n`
  );
  console.log(`Fertig: ${photoCount} Foto(s) in ${cellCount} Zelle(n) → ${outDir}`);
} catch (e) {
  if (e instanceof BuildError || e instanceof ApprovalError) {
    console.error(`Abbruch: ${e.message}`);
    for (const p of e.problems ?? []) console.error(`  - ${p}`);
    process.exit(1);
  }
  throw e;
}
