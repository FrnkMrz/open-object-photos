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
 * Fotos ohne nachweisbare Freigabe und (mit --models) von der Inhaltsprüfung gesperrte Fotos (Plan 4.6) werden
 * ausgelassen; alle übrigen werden veröffentlicht. Die ausgelassenen stehen als Warnung im Protokoll und in der
 * Zusammenfassung, der Lauf bleibt grün. Abbruch (Exit 1, nichts gebaut) bleibt bei unsauberem Quellordner,
 * Metadaten-Fehlern des Builders, Fehlern der GitHub-API und wenn kein einziges Foto freigegeben ist. Ablauf in run.js.
 */
import { runPublish } from './run.js';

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

const { exitCode } = await runPublish({ sourceDir, outDir, repo, branch, modelsDir, approvalCachePath, scanCachePath, publicRepo });
process.exitCode = exitCode;
