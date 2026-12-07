/**
 * Zeitpunkt, zu dem jedes Foto ins Quell-Repo kam (Commit, der die Datei hinzugefügt hat), als ISO-Zeit in UTC.
 * Braucht die Git-Geschichte (actions/checkout mit fetch-depth: 0). Ohne Git oder Geschichte: leeres Ergebnis,
 * dann entscheidet bei Dubletten der Dateiname.
 */
import { execFileSync } from 'node:child_process';

export function addedAtFromGit(sourceDir, rels) {
  const out = {};
  for (const rel of rels) {
    try {
      const sec = execFileSync('git', ['-C', sourceDir, 'log', '--diff-filter=A', '--format=%ct', '-1', '--', rel], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore']
      }).trim();
      if (/^\d+$/.test(sec)) out[rel] = new Date(Number(sec) * 1000).toISOString();
    } catch {
      return {}; // kein Git-Checkout
    }
  }
  return out;
}
