/**
 * Ablauf der Veröffentlichung (aufgerufen von cli.js; als Funktion, damit Tests ihn ohne GitHub und Modelle prüfen können).
 *
 * Befunde zu einzelnen Fotos halten die Veröffentlichung nicht mehr auf (Entscheidung 09.12.2026):
 *   - Foto ohne nachweisbare Freigabe → ausgelassen
 *   - Foto, das die Inhaltsprüfung sperrt (ohne Prüfvermerk „Erkennung geprüft“, anzüglich immer) → ausgelassen
 *   - Foto mit eigenem Datei-Problem (zu klein, kein GPS, …) → ausgelassen (seit 10.12.2026; vorher hielt ein
 *     einziges zu kleines Foto die ganze Veröffentlichung auf)
 * Alle übrigen Fotos werden gebaut und veröffentlicht. Ausgelassene Fotos stehen als Warnung an der Datei im
 * Protokoll und in der Zusammenfassung des Laufs; der Lauf bleibt grün (Exit 0). Weil das Ziel jedes Mal neu
 * geschrieben wird, verschwindet ein früher veröffentlichtes Foto, das jetzt ausgelassen wird.
 *
 * Weiter Abbruch (Exit 1, nichts veröffentlicht): unsauberer Quellordner oder publisher.json fehlerhaft (BuildError),
 * GitHub-API-Fehler (ApprovalError), unlesbares reviewers.json, fehlende Modelle, und wenn KEIN Foto eine Freigabe hat
 * (deutet auf ein kaputtes reviewers.json hin; sonst würde das öffentliche Verzeichnis geleert).
 */
import { execFileSync } from 'node:child_process';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildDirectory, BuildError, listPhotos } from '../builder/build.js';
import { annotationMessage, annotationProp, reportDuplicates } from '../builder/report.js';
import { addedAtFromGit } from '../builder/git-dates.js';
import { ApprovalError, checkApprovals, githubClient, loadApprovalCache, parseReviewers, serializeApprovalCache } from './approvals.js';
import { formatReport, scanSource } from '../scan/run.js';
import { pagesUrl, readCells, renderIndexPage, uploadLink } from './index-page.js';
import { writeMapAssets } from './map-assets.js';
import { buildPlaces, loadOverrides, loadPreviousPlaces } from './places.js';

/**
 * Ausgelassene Fotos aus Freigabe- und Inhaltsprüfung zusammenführen.
 * @param {{ rejected?:Array<{file:string, pr?:number, reason:string}>, blocked?:Array<{file:string, findings:Array<{level:string, text:string}>}> }} o
 * @param {Array<{rel:string, problems:string[]}>} [o.invalid]  Fotos mit Datei-Problem (Builder)
 * @returns {Array<{file:string, cause:'approval'|'scan'|'file', reason:string}>} nach Datei sortiert
 */
export function collectSkipped({ rejected = [], blocked = [], invalid = [] }) {
  const out = [];
  for (const i of invalid) out.push({ file: i.rel, cause: 'file', reason: `Datei: ${i.problems.join('; ')}` });
  for (const r of rejected) {
    out.push({ file: r.file, cause: 'approval', reason: `Keine Freigabe${r.pr ? ` (PR #${r.pr})` : ''}: ${r.reason}` });
  }
  for (const b of blocked) {
    const texts = b.findings.filter((f) => f.level === 'block').map((f) => f.text);
    out.push({ file: b.file, cause: 'scan', reason: `Inhaltsprüfung gesperrt: ${texts.join('; ') || 'Sperre'}` });
  }
  return out.sort((a, b) => a.file.localeCompare(b.file));
}

const md = (v) => String(v).replace(/[\\`|]/g, (c) => `\\${c}`).replace(/[\r\n]+/g, ' ');

/** Markdown für die Zusammenfassung des Laufs (GITHUB_STEP_SUMMARY). */
export function skippedSummary(skipped, { published }) {
  if (!skipped.length) return `## Veröffentlicht: ${published} Foto(s)\n\nKein Foto ausgelassen.\n`;
  const rows = skipped.map((s) => `| ${md(s.file)} | ${md(s.reason)} |`);
  const help = [];
  if (skipped.some((s) => s.cause === 'scan')) {
    help.push(
      '- **Inhaltsprüfung:** Foto schwärzen und neu einreichen. Ist es ein Fehlalarm (kein Gesicht, kein Kennzeichen), gibt eine Prüferin es im Pull Request mit einer Bewertung **Erkennung geprüft** frei. Bei anzüglichen Bildern gibt es keine Ausnahme.'
    );
  }
  if (skipped.some((s) => s.cause === 'file')) {
    help.push('- **Datei:** Foto in ausreichender Größe (mindestens 640 px an der langen Seite) und mit GPS-Position neu einreichen.');
  }
  if (skipped.some((s) => s.cause === 'approval')) {
    help.push('- **Freigabe:** Das Foto muss über einen Pull Request mit Freigabe einer zweiten Person aus `reviewers.json` kommen.');
  }
  return (
    `## Veröffentlicht: ${published} Foto(s), ${skipped.length} ausgelassen\n\n` +
    'Diese Fotos sind **nicht** im öffentlichen Verzeichnis (ein früher veröffentlichtes ist dort jetzt entfernt):\n\n' +
    `| Datei | Grund |\n| --- | --- |\n${rows.join('\n')}\n\n${help.join('\n')}\n`
  );
}

/** Protokollzeilen: in GitHub Actions eine Warnung an jeder Datei, sonst Klartext. */
export function skippedLines(skipped, { env = process.env } = {}) {
  if (!skipped.length) return [];
  const lines = [`${skipped.length} Foto(s) nicht veröffentlicht:`];
  for (const s of skipped) {
    if (env.GITHUB_ACTIONS === 'true') lines.push(`::warning file=${annotationProp(s.file)},title=Nicht veröffentlicht::${annotationMessage(s.reason)}`);
    else lines.push(`  - ${s.file}: ${s.reason}`);
  }
  return lines;
}

/**
 * @param {object} o
 * @param {string} o.sourceDir  Git-Checkout des Quell-Repos mit voller Geschichte
 * @param {string} o.outDir
 * @param {string} o.repo  owner/name des Quell-Repos
 * @param {string} [o.branch]
 * @param {string} [o.modelsDir]  ohne: keine Inhaltsprüfung (Warnung)
 * @param {string} [o.approvalCachePath]
 * @param {string} [o.scanCachePath]
 * @param {string} [o.publicRepo]
 * @param {Record<string,string|undefined>} [o.env]
 * @param {Function} [o.get]  GitHub-Client (Tests); Standard githubClient mit env.GITHUB_TOKEN
 * @param {Function} [o.scan]  nur für Tests: ersetzt die Modelle der Inhaltsprüfung
 * @param {typeof fetch} [o.fetch]  für Ortsnamen und die letzte Veröffentlichung
 * @param {(line:string)=>void} [o.out]
 * @param {(line:string)=>void} [o.err]
 * @returns {Promise<{ exitCode:number, skipped:ReturnType<typeof collectSkipped>, photoCount?:number }>}
 */
export async function runPublish({
  sourceDir,
  outDir,
  repo,
  branch = 'main',
  modelsDir,
  approvalCachePath,
  scanCachePath,
  publicRepo = '',
  env = process.env,
  get,
  scan,
  fetch = globalThis.fetch,
  out = (l) => console.log(l),
  err = (l) => console.error(l)
}) {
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
        if (e.code !== 'ENOENT') out(`::warning::Freigabe-Cache unlesbar, wird neu aufgebaut (${e.message})`);
      }
    }
    const cache = loadApprovalCache(cacheJson, { repo, branch });
    if (cache.dropped === -1) out('Freigabe-Cache gehört zu anderem Repo/Zweig/Format, wird neu aufgebaut.');
    else if (cache.dropped > 0) out(`Freigabe-Cache: ${cache.dropped} ungültige Einträge verworfen.`);
    const client = get ?? githubClient({ token: env.GITHUB_TOKEN });
    const { approved, rejected, stats } = await checkApprovals({ repo, branch, lastCommitByFile, reviewers, get: client, cache });
    if (client.count !== undefined) {
      out(`Freigabe-Prüfung: ${client.count} GitHub-Abfrage(n), ${stats.fromCache} Pull Request(s) aus dem Cache, ${stats.fetched} neu geladen`);
    }
    if (approvalCachePath) {
      await writeFile(approvalCachePath, `${JSON.stringify(serializeApprovalCache(cache, { repo, branch, used: stats.usedCommits }))}\n`);
    }

    out(`Freigabe-Prüfung: ${approved.length} freigegeben, ${rejected.length} ohne Freigabe`);
    for (const a of approved) {
      out(`  ✓ ${a.file}  PR #${a.pr}  ${a.mode === 'self' ? `Selbstfreigabe (Ausnahme) durch ${a.by}` : `freigegeben von ${a.by}`}`);
    }
    for (const r of rejected) out(`  ✗ ${r.file}${r.pr ? `  PR #${r.pr}` : ''}  ${r.reason}`);
    if (found.length && !approved.length) {
      // Kein einziges Foto freigegeben: eher reviewers.json kaputt als lauter ungeprüfte Fotos. Nicht leeren.
      err('Abbruch: Kein Foto hat eine nachweisbare Freigabe (reviewers.json prüfen). Das öffentliche Verzeichnis bleibt unverändert.');
      return { exitCode: 1, skipped: collectSkipped({ rejected }) };
    }
    const unapproved = new Set(rejected.map((r) => r.file));

    let blocked = [];
    if (modelsDir || scan) {
      const overrides = new Set(approved.filter((a) => a.scanOverride).map((a) => a.file));
      const r = await scanSource({ sourceDir, modelsDir, overrides, exclude: unapproved, cachePath: scanCachePath, scan, log: out });
      blocked = r.blocked;
      out(formatReport(r.results));
      for (const f of overrides) out(`  Fehlalarm-Freigabe (Prüfvermerk „Erkennung geprüft“): ${f}`);
    } else {
      out('::warning::Inhaltsprüfung nicht eingerichtet (--models fehlt), Fotos nur auf Freigabe und Metadaten geprüft.');
    }

    const exclude = new Set(collectSkipped({ rejected, blocked }).map((s) => s.file));

    // Wann kam jedes Foto ins Repo? Bei Dubletten bleibt das ältere veröffentlicht.
    const addedAt = addedAtFromGit(sourceDir, found.map((p) => p.rel));
    // Vor dem Bauen lesen: Ortsnamen der letzten Veröffentlichung als Cache
    const previousPlaces = publicRepo ? await loadPreviousPlaces({ publicRepo, fetch, log: out }) : {};
    const { manifest, photoCount, cellCount, duplicates, published, invalid } = await buildDirectory({
      sourceDir,
      outDir,
      log: out,
      allowEmpty: true,
      addedAt,
      exclude,
      skipInvalid: true
    });
    const skipped = collectSkipped({ rejected, blocked, invalid });
    reportDuplicates(duplicates, { env, write: out });
    await writeFile(path.join(outDir, '.nojekyll'), '');
    if (manifest.license === 'CC0-1.0') {
      await writeFile(path.join(outDir, 'LICENSE'),
        'Die veröffentlichten Fotos und ihre Vorschaubilder stehen unter CC0 1.0 Universal.\n' +
        'Rechtstext: https://creativecommons.org/publicdomain/zero/1.0/legalcode\n\n' +
        'Leaflet unter vendor/leaflet-1.9.4/ verwendet seine eigene BSD-2-Clause-Lizenz.\n' +
        'Ortsnamen in places.json stammen aus OpenStreetMap (© OpenStreetMap-Mitwirkende, ODbL 1.0).\n' +
        'https://www.openstreetmap.org/copyright\n');
    }
    let places = null;
    try {
      places = await buildPlaces({ published, previous: previousPlaces, overrides: await loadOverrides({ sourceDir, log: out }), fetch, log: out });
      await writeFile(path.join(outDir, 'places.json'), JSON.stringify(places) + '\n');
    } catch (e) {
      out(`::warning::Ortsnamen nicht geschrieben (${e.message}); die Fotos werden trotzdem veröffentlicht.`);
    }
    const cells = await readCells(outDir, manifest);
    // Verschiebbare Karte in den Popups (Kartenskript und Leaflet, selbst gehostet)
    let mapAssets = null;
    try {
      mapAssets = await writeMapAssets(outDir);
    } catch (e) {
      out(`::warning::Kartendateien nicht geschrieben (${e.message}); die Seite verlinkt dann nur die große Karte.`);
    }
    await writeFile(
      path.join(outDir, 'index.html'),
      renderIndexPage(manifest, cells, {
        uploadUrl: uploadLink(repo, pagesUrl(publicRepo)),
        places,
        mapAssets
      })
    );
    await writeFile(
      path.join(outDir, 'README.md'),
      `# ${manifest.publisher}: Objektfotos\n\nÖffentliches Fotoverzeichnis nach dem Format von [open-object-photos](https://github.com/FrnkMrz/open-object-photos).\n` +
        `Automatisch erzeugt, ohne Git-Geschichte, bitte nichts von Hand ändern.\n\n` +
        `- Fotos: ${photoCount} in ${cellCount} Zelle(n)\n- Stand: ${manifest.updated}\n- Lizenz: ${manifest.license}\n- Meldungen: ${manifest.contact}\n`
    );

    for (const line of skippedLines(skipped, { env })) out(line);
    if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, skippedSummary(skipped, { published: photoCount }));
    out(`Fertig: ${photoCount} Foto(s) in ${cellCount} Zelle(n) → ${outDir}${skipped.length ? `, ${skipped.length} ausgelassen` : ''}`);
    return { exitCode: 0, skipped, photoCount };
  } catch (e) {
    if (e instanceof BuildError || e instanceof ApprovalError) {
      err(`Abbruch: ${e.message}`);
      for (const p of e.problems ?? []) err(`  - ${p}`);
      return { exitCode: 1, skipped: [] };
    }
    throw e;
  }
}
