#!/usr/bin/env node
/**
 * Inhaltsprüfung im Check eines Pull Requests: anzüglich, Gesichter, Personen, Kennzeichen (Plan 4.6).
 *
 * Aufruf: node packages/scan/cli.js <quellordner> --models <ordner> [--scan-cache <datei>]
 * Exit 1, wenn ein Foto gesperrt ist. Befunde stehen im Protokoll und (in GitHub Actions) in der Zusammenfassung.
 * Fehlalarme gibt eine Prüferin im Pull Request frei (Prüfvermerk „Erkennung geprüft“); das wertet erst die
 * Veröffentlichung aus. Bei anzüglichen Bildern gibt es keine Ausnahme.
 */
import { appendFile } from 'node:fs/promises';
import { formatReport, scanSource } from './run.js';

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : null;
};
const modelsDir = opt('models');
const cachePath = opt('scan-cache');
const sourceDir = args.find((a, k) => !a.startsWith('--') && !args[k - 1]?.startsWith('--'));
if (!sourceDir || !modelsDir) {
  console.error('Aufruf: scan <quellordner> --models <ordner>');
  process.exit(2);
}

try {
  const { results, blocked } = await scanSource({ sourceDir, modelsDir, cachePath, log: (m) => console.log(m) });
  const report = formatReport(results);
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(
      process.env.GITHUB_STEP_SUMMARY,
      `## ${report.split('\n')[0]}\n\n${report.split('\n').slice(1).join('\n') || 'Keine Befunde.'}\n\n` +
        (blocked.length
          ? 'Gesperrte Fotos bitte schwärzen und neu einreichen. Ist es ein Fehlalarm (kein Gesicht, kein Kennzeichen), kann eine Prüferin im Pull Request eine Bewertung mit dem Text **Erkennung geprüft** abgeben. Bei anzüglichen Bildern gibt es keine Ausnahme.\n'
          : '')
    );
  }
  if (blocked.length) {
    console.error(`${blocked.length} Foto(s) gesperrt.`);
    process.exit(1);
  }
} catch (e) {
  console.error(`Abbruch: ${e.message}`);
  process.exit(1);
}
