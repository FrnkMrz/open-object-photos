#!/usr/bin/env node
/**
 * Schreibt das Ergebnis des Checks „Fotos prüfen“ als Kommentar in den Pull Request (einer je Pull Request, bei jedem
 * Lauf aktualisiert). Liest die Berichte von Builder (--builder) und Inhaltsprüfung (--scan); fehlt einer, lief der
 * Schritt nicht (z. B. Installation gescheitert), und der Kommentar sagt das.
 *
 * Aufruf (in GitHub Actions): node packages/scan/pr-comment.js --changed <datei> [--builder <json>] [--scan <json>]
 * Braucht GITHUB_TOKEN (Recht pull-requests: write), GITHUB_REPOSITORY, PR_NUMBER, HEAD_SHA, GITHUB_RUN_ID.
 * Ohne Schreibrecht (z. B. Pull Request aus einem Fork) nur eine Warnung im Protokoll; der Check selbst bleibt, wie er ist.
 */
import { appendFile, readFile } from 'node:fs/promises';
import { formatPrComment, REPORT_MARKER } from './pr-report.js';

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : null;
};

async function readJson(path) {
  if (!path) return null;
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return null; // Schritt lief nicht
  }
}

const env = process.env;
const repo = env.GITHUB_REPOSITORY;
const changed = (await readFile(opt('changed'), 'utf8').catch(() => ''))
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => /^photos\/.+\.jpe?g$/i.test(l));
const server = env.GITHUB_SERVER_URL || 'https://github.com';
const { body } = formatPrComment({
  changed,
  builder: await readJson(opt('builder')),
  scan: await readJson(opt('scan')),
  link: env.HEAD_SHA && repo ? (rel) => `${server}/${repo}/blob/${env.HEAD_SHA}/${rel.split('/').map(encodeURIComponent).join('/')}` : null,
  runUrl: env.GITHUB_RUN_ID && repo ? `${server}/${repo}/actions/runs/${env.GITHUB_RUN_ID}` : null
});
console.log(body);
if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, `${body}\n`);

if (!env.GITHUB_TOKEN || !env.PR_NUMBER || !repo) {
  console.log('Kein Pull Request oder kein Token: Kommentar nur im Protokoll.');
  process.exit(0);
}
const api = `${env.GITHUB_API_URL || 'https://api.github.com'}/repos/${repo}/issues`;
const headers = { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'content-type': 'application/json' };
try {
  // Eigenen Kommentar suchen (Markierung, geschrieben von einem Bot), sonst neu anlegen
  let existing = null;
  for (let page = 1; page <= 10 && !existing; page++) {
    const res = await fetch(`${api}/${env.PR_NUMBER}/comments?per_page=100&page=${page}`, { headers });
    if (!res.ok) throw new Error(`Kommentare lesen: HTTP ${res.status}`);
    const list = await res.json();
    existing = list.find((c) => c.user?.type === 'Bot' && c.body?.startsWith(REPORT_MARKER)) ?? null;
    if (list.length < 100) break;
  }
  const res = existing
    ? await fetch(`${api}/comments/${existing.id}`, { method: 'PATCH', headers, body: JSON.stringify({ body }) })
    : await fetch(`${api}/${env.PR_NUMBER}/comments`, { method: 'POST', headers, body: JSON.stringify({ body }) });
  if (!res.ok) throw new Error(`Kommentar schreiben: HTTP ${res.status}`);
  console.log(existing ? 'Kommentar im Pull Request aktualisiert.' : 'Kommentar im Pull Request angelegt.');
} catch (e) {
  console.log(`::warning::Ergebnis nicht als Kommentar geschrieben (${e.message}). Es steht in der Zusammenfassung des Laufs.`);
}
