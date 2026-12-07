/**
 * Doppelte Fotos melden: als Text und, in GitHub Actions, als Warnung an der Datei
 * (erscheint im Pull Request unter „Files changed“ und in der Zusammenfassung des Laufs).
 */
export function duplicateMessage(d) {
  return `Doppelt: ${d.reason === 'same-file' ? 'gleiche Datei' : 'gleiches Foto'} wie ${d.of}. Wird nicht veröffentlicht, bitte im Quell-Repo löschen.`;
}

export function reportDuplicates(duplicates, { env = process.env, write = (line) => console.log(line) } = {}) {
  if (!duplicates?.length) return;
  write(`${duplicates.length} doppelte(s) Foto(s), nicht veröffentlicht:`);
  for (const d of duplicates) {
    // Werte in Anmerkungen maskieren (Zeilenumbrüche, Prozent, Komma und Doppelpunkt in Eigenschaften)
    const prop = (v) => String(v).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A').replace(/:/g, '%3A').replace(/,/g, '%2C');
    const msg = (v) => String(v).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
    if (env.GITHUB_ACTIONS === 'true') write(`::warning file=${prop(d.rel)},title=Doppeltes Foto::${msg(duplicateMessage(d))}`);
    else write(`  - ${d.rel}: ${duplicateMessage(d)}`);
  }
}
