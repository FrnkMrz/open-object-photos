/**
 * Seite „Meine Fotos“: Fotos im Quell-Repo auflisten und löschen.
 *
 * Löschen ist ein einziger Commit direkt auf dem Hauptzweig (ohne Pull Request): Wegnehmen braucht keine
 * zweite Prüfung, die Freigabe-Prüfung beim Veröffentlichen betrifft nur hinzugefügte Fotos. Der Job
 * „Veröffentlichen“ läuft danach von selbst; im öffentlichen Repo ist das Foto dann wirklich weg (ohne Geschichte).
 * Im privaten Quell-Repo bleibt es in der Git-Geschichte.
 * Reine Logik ohne DOM; fetch wird übergeben (testbar).
 */
import { KINDS, parseRepo } from './core.js';
import { githubApi, parseToken, SubmitError } from './github.js';

const PHOTO_RE = /^photos\/([a-z_]+)\/([A-Za-z0-9_-]+\.jpe?g)$/i;
const DATE_RE = /-(\d{4}-\d{2}-\d{2})-[0-9a-f]+\.jpe?g$/i;

function client({ token, repo, fetch, sleep }) {
  const tok = parseToken(token);
  if (!tok) throw new SubmitError('Kein gültiger GitHub-Token eingetragen.');
  const r = parseRepo(repo);
  if (!r) throw new SubmitError('Quell-Repo bitte in der Form konto/repo angeben.');
  return githubApi({ token: tok, repo: r, fetch, sleep });
}

async function head(get) {
  const info = await get('', 'Repo lesen');
  const branch = info.data?.default_branch || 'main';
  const ref = await get(`/git/ref/heads/${encodeURIComponent(branch)}`, 'Hauptzweig lesen');
  const sha = ref.data.object.sha;
  const commit = await get(`/git/commits/${sha}`, 'Stand lesen');
  const tree = await get(`/git/trees/${commit.data.tree.sha}?recursive=1`, 'Dateiliste lesen');
  if (tree.data?.truncated) throw new SubmitError('Das Quell-Repo ist zu groß für eine Abfrage (Dateiliste gekürzt).');
  return { branch, sha, treeSha: commit.data.tree.sha, entries: tree.data?.tree ?? [] };
}

/** Fotos aus einer Dateiliste (Git-Baum): nur photos/<art>/<name>.jpg bekannter Arten. */
export function photosFromTree(entries) {
  const out = [];
  for (const e of entries) {
    if (e?.type !== 'blob') continue;
    const m = PHOTO_RE.exec(e.path ?? '');
    if (!m || !KINDS.includes(m[1])) continue;
    out.push({ path: e.path, kind: m[1], name: m[2], sha: e.sha, size: e.size ?? null, date: DATE_RE.exec(m[2])?.[1] ?? null });
  }
  return out.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.path.localeCompare(b.path));
}

/**
 * Alle Fotos im Quell-Repo (neueste zuerst).
 * @returns {Promise<{ branch:string, head:string, photos:Array<{path,kind,name,sha,size,date}> }>}
 */
export async function listPhotos({ token, repo, fetch, sleep }) {
  const { get } = client({ token, repo, fetch, sleep });
  const h = await head(get);
  return { branch: h.branch, head: h.sha, photos: photosFromTree(h.entries) };
}

/** Bytes eines Fotos (Blob nach SHA), für die Vorschau. */
export async function photoBytes({ token, repo, sha, fetch, sleep }) {
  if (!/^[0-9a-f]{40}$/.test(sha ?? '')) throw new SubmitError('Ungültige Datei-Kennung.');
  const { get } = client({ token, repo, fetch, sleep });
  return (await get(`/git/blobs/${sha}`, 'Foto laden', { raw: true })).data;
}

/**
 * Löscht Fotos mit einem Commit direkt auf dem Hauptzweig.
 * Fotos, die inzwischen schon fehlen, werden übersprungen. Hat sich der Hauptzweig zwischendurch bewegt,
 * wird einmal neu auf dem aktuellen Stand aufgesetzt (kein erzwungenes Überschreiben).
 * @param {{ token:string, repo:string, paths:string[], fetch?:typeof fetch, sleep?:Function }} o
 * @returns {Promise<{ deleted:string[], missing:string[], commit:string|null, branch:string }>}
 */
export async function deletePhotos({ token, repo, paths, fetch, sleep }) {
  if (!Array.isArray(paths) || !paths.length) throw new SubmitError('Keine Fotos ausgewählt.');
  for (const p of paths) {
    const m = PHOTO_RE.exec(p ?? '');
    if (!m || !KINDS.includes(m[1])) throw new SubmitError(`Ungültiger Pfad "${p}"`);
  }
  const { api, apiRetry, get } = client({ token, repo, fetch, sleep });
  for (let attempt = 0; attempt < 2; attempt++) {
    const h = await head(get);
    const present = new Set(h.entries.filter((e) => e.type === 'blob').map((e) => e.path));
    const deleted = paths.filter((p) => present.has(p));
    const missing = paths.filter((p) => !present.has(p));
    if (!deleted.length) return { deleted, missing, commit: null, branch: h.branch };

    const tree = await apiRetry(
      'POST',
      '/git/trees',
      { base_tree: h.treeSha, tree: deleted.map((path) => ({ path, mode: '100644', type: 'blob', sha: null })) },
      'Dateiliste ohne die Fotos anlegen'
    );
    if (!tree.ok) throw tree.fail();
    const message = deleted.length === 1 ? `Remove ${deleted[0]}` : `Remove ${deleted.length} photos\n\n${deleted.join('\n')}`;
    const commit = await apiRetry('POST', '/git/commits', { message, tree: tree.data.sha, parents: [h.sha] }, 'Commit anlegen');
    if (!commit.ok) throw commit.fail();
    // Nur vorwärts: Hat jemand inzwischen etwas gemergt, scheitert das (422) und wir setzen neu auf
    const moved = await api('PATCH', `/git/refs/heads/${encodeURIComponent(h.branch)}`, { sha: commit.data.sha, force: false }, 'Hauptzweig aktualisieren');
    if (moved.ok) return { deleted, missing, commit: commit.data.sha, branch: h.branch };
    if (moved.status !== 422 || attempt === 1) throw moved.fail();
  }
  throw new SubmitError('Löschen fehlgeschlagen.'); // nicht erreichbar
}
