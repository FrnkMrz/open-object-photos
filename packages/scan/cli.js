#!/usr/bin/env node
/**
 * Inhaltsprüfung im Check eines Pull Requests: anzüglich, Gesichter, Personen, Kennzeichen (Plan 4.6).
 *
 * Aufruf: node packages/scan/cli.js <quellordner> --models <ordner> [--scan-cache <datei>] [--report-json <datei>]
 * --report-json: Ergebnis je Foto für den Kommentar im Pull Request (pr-comment.js). In GitHub Actions stehen gesperrte
 * Fotos außerdem als Fehler-Markierung an der Datei (Reiter „Files changed“ und Liste der Checks).
 * Exit 1, wenn ein Foto gesperrt ist. Befunde stehen im Protokoll und (in GitHub Actions) in der Zusammenfassung.
 * Fehlalarme gibt eine Prüferin im Pull Request frei (Prüfvermerk „Erkennung geprüft“); das wertet erst die
 * Veröffentlichung aus. Bei anzüglichen Bildern gibt es keine Ausnahme.
 */
import { appendFile, writeFile } from 'node:fs/promises';
import { annotationMessage, annotationProp } from '../builder/report.js';
import { formatReport, scanSource } from './run.js';

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : null;
};
const modelsDir = opt('models');
const cachePath = opt('scan-cache');
const reportPath = opt('report-json');
const sourceDir = args.find((a, k) => !a.startsWith('--') && !args[k - 1]?.startsWith('--'));
if (!sourceDir || !modelsDir) {
  console.error('Aufruf: scan <quellordner> --models <ordner>');
  process.exit(2);
}

try {
  const { results, blocked } = await scanSource({ sourceDir, modelsDir, cachePath, log: (m) => console.log(m) });
  const report = formatReport(results);
  console.log(report);
  if (reportPath) await writeFile(reportPath, JSON.stringify({ results }));
  if (process.env.GITHUB_ACTIONS) {
    // Markierung an der Datei. Pfad wie im Repo (photos/…), nicht wie im Arbeitsordner der Action (source/photos/…):
    // GitHub ordnet die Markierung über den Repo-Pfad der Datei im Pull Request zu, wie bei den Warnungen der
    // Veröffentlichung (builder/report.js, publish/run.js).
    for (const r of blocked) {
      const why = r.findings.filter((f) => f.level === 'block').map((f) => f.text).join('; ');
      console.log(`::error file=${annotationProp(r.file)},title=Foto gesperrt::${annotationMessage(why)}`);
    }
  }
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
