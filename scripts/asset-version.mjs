/**
 * Versionsnummer an Skript- und Stil-Dateien der gebauten Seite.
 *
 * GitHub Pages lässt Browser Dateien 10 Minuten zwischenspeichern. Ohne Version bekäme ein Browser nach einem
 * Deploy die neue HTML-Seite mit altem Skript. Mit ?v=<Inhalts-Hash> an jedem Verweis (HTML und relative
 * Imports) passt immer alles zusammen: neue Seite → neue Dateien, alte Seite → alte Dateien aus dem Cache.
 */
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const CODE_RE = /\.(m?js|css)$/;
// Relativer Pfad zu .js/.mjs/.css in Anführungszeichen, noch ohne Query: './x.js', "../a/b.mjs"
const JS_SPEC_RE = /(['"])(\.{1,2}\/[^'"?#\s]+\.(?:m?js|css))\1/g;
// src="…" / href="…" in HTML, nur relative Verweise (kein Schema, kein //, kein #)
const HTML_ATTR_RE = /\b(src|href)="((?![a-z][a-z0-9+.-]*:|\/\/|#)[^"?#]+\.(?:m?js|css))"/gi;

/** Hängt ?v= an relative Modul-Pfade in Skripten an. */
export function versionJs(source, version) {
  return source.replace(JS_SPEC_RE, (_, q, spec) => `${q}${spec}?v=${version}${q}`);
}

/** Hängt ?v= an relative Skript- und Stil-Verweise in HTML an. */
export function versionHtml(source, version) {
  return source.replace(HTML_ATTR_RE, (_, attr, url) => `${attr}="${url}?v=${version}"`);
}

async function* walk(dir, skip) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (skip(p)) continue;
    if (e.isDirectory()) yield* walk(p, skip);
    else yield p;
  }
}

/**
 * Versieht alle HTML-, JS- und CSS-Dateien unter dir. Version = Hash über den Inhalt aller Skripte und Stile.
 * @param {string} dir
 * @param {{ skip?: (p:string)=>boolean, keep?: (p:string)=>boolean }} [options]
 *   skip: Pfade, die ganz außen vor bleiben (z. B. Testverzeichnis);
 *   keep: Pfade, die in den Hash eingehen, aber nicht umgeschrieben werden (fremder Code)
 * @returns {Promise<string>} Version
 */
export async function versionAssets(dir, { skip = () => false, keep = () => false } = {}) {
  const files = [];
  for await (const f of walk(dir, skip)) files.push(f);
  files.sort();
  const hash = createHash('sha256');
  for (const f of files.filter((f) => CODE_RE.test(f))) {
    hash.update(path.relative(dir, f)).update('\0').update(await readFile(f)).update('\0');
  }
  const version = hash.digest('hex').slice(0, 10);
  for (const f of files) {
    if (keep(f)) continue;
    if (/\.(m?js)$/.test(f)) await writeFile(f, versionJs(await readFile(f, 'utf8'), version));
    else if (f.endsWith('.html')) await writeFile(f, versionHtml(await readFile(f, 'utf8'), version));
  }
  return version;
}
