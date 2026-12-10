/**
 * Ergebnis des Checks „Fotos prüfen“ als Kommentar im Pull Request: je eingereichtem Foto, ob es durchgeht und warum
 * nicht, ohne ins Protokoll klicken zu müssen. Rein, ohne Abhängigkeiten (testbar); geschrieben wird der Kommentar
 * von pr-comment.js.
 */

/** Unsichtbare Markierung: daran findet pr-comment.js seinen eigenen Kommentar wieder (und aktualisiert ihn). */
export const REPORT_MARKER = '<!-- oop-check-report -->';

const LABEL = { block: 'Sperre', hint: 'Hinweis' };

/** Builder-Probleme „photos/…: Grund“ dem Foto zuordnen; alles andere bleibt allgemein. */
export function splitBuilderProblems(problems = []) {
  const byFile = new Map();
  const general = [];
  for (const p of problems) {
    const m = /^(photos\/[^:]+?): (.+)$/.exec(p);
    if (m) byFile.set(m[1], [...(byFile.get(m[1]) ?? []), m[2]]);
    else general.push(p);
  }
  return { byFile, general };
}

const esc = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const fileName = (rel) => rel.split('/').pop();

/**
 * @param {object} o
 * @param {string[]} o.changed   Fotos dieses Pull Requests (neu oder geändert), Pfade photos/…
 * @param {{ok:boolean, message?:string, problems?:string[]}|null} o.builder   Ergebnis der Builder-Prüfung, null = lief nicht
 * @param {{results: Array<{file:string, blocked:boolean, findings:Array}>}|null} o.scan   null = lief nicht
 * @param {(rel:string)=>string} [o.link]   Link zur Datei im Pull Request
 * @param {string} [o.runUrl]   Link zum Lauf (Protokoll)
 * @returns {{ body:string, failed:boolean }}
 */
export function formatPrComment({ changed, builder, scan, link = null, runUrl = null }) {
  const { byFile, general } = splitBuilderProblems(builder?.problems);
  const scanByFile = new Map((scan?.results ?? []).map((r) => [r.file, r]));
  const rows = [];
  let bad = 0;
  let hints = 0;
  for (const rel of changed) {
    const reasons = [];
    let state = 'ok';
    for (const p of byFile.get(rel) ?? []) {
      reasons.push(`Datei: ${p}`);
      state = 'bad';
    }
    const r = scanByFile.get(rel);
    for (const f of r?.findings ?? []) {
      reasons.push(`${f.overridden ? 'Fehlalarm freigegeben' : LABEL[f.level] ?? f.level}: ${f.text}`);
      if (f.level === 'block') state = 'bad';
      else if (state === 'ok') state = 'hint';
    }
    if (!r && scan) {
      // Prüfung lief, kennt das Foto aber nicht (z. B. falscher Ordner): Builder-Problem erklärt es meist schon
      if (!reasons.length) reasons.push('nicht geprüft (Datei nicht gefunden)');
      state = 'bad';
    }
    if (state === 'bad') bad++;
    if (state === 'hint') hints++;
    const mark = state === 'bad' ? '❌ gesperrt' : state === 'hint' ? '⚠️ Hinweis' : scan ? '✅ in Ordnung' : '⏸ nicht geprüft';
    const name = link ? `[${esc(fileName(rel))}](${link(rel)})` : `\`${esc(fileName(rel))}\``;
    rows.push(`| ${name} | ${mark} | ${reasons.map(esc).join('<br>') || '–'} |`);
  }

  // Gesperrte Fotos, die schon im Repo liegen (nicht aus diesem Pull Request): sie lassen den Check ebenfalls scheitern
  const older = (scan?.results ?? []).filter((r) => r.blocked && !changed.includes(r.file));

  // Datei-Probleme an Fotos, die nicht aus diesem Pull Request stammen (lassen den Check ebenfalls scheitern)
  const olderFiles = [...byFile].filter(([rel]) => !changed.includes(rel));
  const builderFailed = Boolean(builder && !builder.ok);

  const n = changed.length;
  const incomplete = !builder || !scan;
  const failed = bad > 0 || older.length > 0 || general.length > 0 || olderFiles.length > 0 || builderFailed || incomplete;
  let head;
  if (incomplete && !bad) head = '⏸ **Die Prüfung lief nicht vollständig.** Das liegt nicht an den Fotos, sondern am Lauf selbst (z. B. Netz). Lauf neu starten: „Re-run jobs“.';
  else if (bad) head = `❌ **${bad} von ${n} ${n === 1 ? 'Foto' : 'Fotos'} gesperrt.** Diese werden nicht veröffentlicht.`;
  else if (failed) head = '❌ **Prüfung nicht bestanden** (siehe unten).';
  else head = `✅ **${n === 1 ? 'Das Foto ist' : `Alle ${n} Fotos sind`} in Ordnung.**${hints ? ` ${hints} mit Hinweis: beim Freigeben genau ansehen.` : ''}`;

  const parts = [REPORT_MARKER, '### Fotos prüfen', '', head, ''];
  if (rows.length) parts.push('| Foto | Ergebnis | Grund |', '|---|---|---|', ...rows, '');
  if (general.length) parts.push('**Probleme im Quell-Repo:**', ...general.map((g) => `- ${g}`), '');
  if (builderFailed && !general.length && !byFile.size) parts.push(`**Builder:** ${builder.message || 'Prüfung gescheitert (siehe Protokoll)'}`, '');
  if (olderFiles.length) {
    parts.push('**Probleme an Fotos, die schon im Repo liegen** (nicht aus diesem Pull Request):');
    for (const [rel, list] of olderFiles) parts.push(`- \`${rel}\`: ${list.join('; ')}`);
    parts.push('');
  }
  if (older.length) {
    parts.push('**Schon im Repo und gesperrt** (nicht aus diesem Pull Request):');
    for (const r of older) parts.push(`- \`${r.file}\`: ${r.findings.filter((f) => f.level === 'block').map((f) => f.text).join('; ')}`);
    parts.push('');
  }
  if (bad) {
    parts.push(
      'Was tun: Stelle schwärzen und das Foto neu einreichen. Ist es ein Fehlalarm (kein Gesicht, kein Kennzeichen), gibt eine Prüferin eine Bewertung mit dem Text **Erkennung geprüft** ab. Bei anzüglichen Bildern gibt es keine Ausnahme.',
      ''
    );
  }
  if (runUrl) parts.push(`<sub>[Protokoll des Laufs](${runUrl}) · wird bei jedem Lauf aktualisiert</sub>`);
  return { body: parts.join('\n'), failed };
}
