/**
 * Doppelte Fotos melden: als Text und, in GitHub Actions, als Warnung an der Datei
 * (erscheint im Pull Request unter „Files changed“ und in der Zusammenfassung des Laufs).
 */
export function duplicateMessage(d) {
  if (d.reason === 'moved') return `Doppelt: alte Position desselben Fotos, korrigiert in ${d.of}. Wird nicht veröffentlicht, bitte im Quell-Repo löschen.`;
  return `Doppelt: ${d.reason === 'same-file' ? 'gleiche Datei' : 'gleiches Foto'} wie ${d.of}. Wird nicht veröffentlicht, bitte im Quell-Repo löschen.`;
}

/** Werte in Workflow-Anmerkungen maskieren: Eigenschaften (file=…, title=…) und Nachricht. */
export const annotationProp = (v) => String(v).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A').replace(/:/g, '%3A').replace(/,/g, '%2C');
export const annotationMessage = (v) => String(v).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

export function reportDuplicates(duplicates, { env = process.env, write = (line) => console.log(line) } = {}) {
  if (!duplicates?.length) return;
  write(`${duplicates.length} doppelte(s) Foto(s), nicht veröffentlicht:`);
  for (const d of duplicates) {
    if (env.GITHUB_ACTIONS === 'true') write(`::warning file=${annotationProp(d.rel)},title=Doppeltes Foto::${annotationMessage(duplicateMessage(d))}`);
    else write(`  - ${d.rel}: ${duplicateMessage(d)}`);
  }
}
