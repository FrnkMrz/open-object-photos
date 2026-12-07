/**
 * Seite „Meine Fotos“: Fotos im Quell-Repo auflisten und löschen.
 *
 * Gezeigt werden veröffentlichte Fotos (Hauptzweig) und eingereichte, die in offenen Pull Requests auf Freigabe warten.
 *
 * Löschen ist ein einziger Commit direkt auf dem Hauptzweig (ohne Pull Request): Wegnehmen braucht keine
 * zweite Prüfung, die Freigabe-Prüfung beim Veröffentlichen betrifft nur hinzugefügte Fotos. Der Job
 * „Veröffentlichen“ läuft danach von selbst; im öffentlichen Repo ist das Foto dann wirklich weg (ohne Geschichte).
 * Im privaten Quell-Repo bleibt es in der Git-Geschichte.
 * Eingereichte Fotos: Löschen entfernt sie aus ihrem Pull Request (Commit auf dessen Zweig). Bleibt dort kein Foto
 * übrig, wird der Pull Request geschlossen und sein Zweig gelöscht.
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

async function defaultBranch(get) {
  const info = await get('', 'Repo lesen');
  return info.data?.default_branch || 'main';
}

async function head(get, branchName) {
  const branch = branchName ?? (await defaultBranch(get));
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
 * Eingereichte Fotos aus offenen Pull Requests dieses Repos (nur neu hinzugefügte Fotodateien).
 * @returns {Promise<Array<{path,kind,name,sha,date,pr:number,branch:string}>>}
 */
async function pendingPhotos(get, repo) {
  const prs = (await get('/pulls?state=open&per_page=100', 'Offene Pull Requests lesen')).data ?? [];
  const out = [];
  for (const pr of prs) {
    if (pr?.head?.repo?.full_name?.toLowerCase() !== repo.toLowerCase()) continue; // nur Zweige aus diesem Repo
    const files = (await get(`/pulls/${pr.number}/files?per_page=100`, `Pull Request #${pr.number} lesen`)).data ?? [];
    const entries = files.filter((f) => f.status === 'added').map((f) => ({ path: f.filename, type: 'blob', sha: f.sha }));
    for (const p of photosFromTree(entries)) out.push({ ...p, pr: pr.number, branch: pr.head.ref, prUrl: pr.html_url });
  }
  return out;
}

/**
 * Alle Fotos: veröffentlichte (Hauptzweig) und eingereichte (offene Pull Requests), jeweils neueste zuerst.
 * Ein eingereichtes Foto, das schon auf dem Hauptzweig liegt, erscheint nur einmal (als veröffentlicht).
 * @returns {Promise<{ branch:string, head:string, photos:Array<{path,kind,name,sha,size,date,state:'published'|'pending',pr?,branch?}> }>}
 */
export async function listPhotos({ token, repo, fetch, sleep }) {
  const { get } = client({ token, repo, fetch, sleep });
  const h = await head(get);
  const published = photosFromTree(h.entries).map((p) => ({ ...p, state: 'published' }));
  const known = new Set(published.map((p) => p.path));
  const pending = (await pendingPhotos(get, parseRepo(repo))).filter((p) => !known.has(p.path)).map((p) => ({ ...p, state: 'pending' }));
  return { branch: h.branch, head: h.sha, photos: [...pending, ...published] };
}

/** Bytes eines Fotos (Blob nach SHA), für die Vorschau. */
export async function photoBytes({ token, repo, sha, fetch, sleep }) {
  if (!/^[0-9a-f]{40}$/.test(sha ?? '')) throw new SubmitError('Ungültige Datei-Kennung.');
  const { get } = client({ token, repo, fetch, sleep });
  return (await get(`/git/blobs/${sha}`, 'Foto laden', { raw: true })).data;
}

function checkPaths(paths) {
  if (!Array.isArray(paths) || !paths.length) throw new SubmitError('Keine Fotos ausgewählt.');
  for (const p of paths) {
    const m = PHOTO_RE.exec(p ?? '');
    if (!m || !KINDS.includes(m[1])) throw new SubmitError(`Ungültiger Pfad "${p}"`);
  }
}

/**
 * Entfernt Dateien mit einem Commit auf einem Zweig, nur vorwärts. Hat sich der Zweig zwischendurch bewegt,
 * wird einmal neu auf dem aktuellen Stand aufgesetzt (kein erzwungenes Überschreiben).
 */
async function removeOnBranch({ api, apiRetry, get }, branch, paths) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const h = await head(get, branch);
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
    const moved = await api('PATCH', `/git/refs/heads/${encodeURIComponent(h.branch)}`, { sha: commit.data.sha, force: false }, 'Zweig aktualisieren');
    if (moved.ok) return { deleted, missing, commit: commit.data.sha, branch: h.branch };
    if (moved.status !== 422 || attempt === 1) throw moved.fail();
  }
  throw new SubmitError('Löschen fehlgeschlagen.'); // nicht erreichbar
}

/**
 * Löscht veröffentlichte Fotos mit einem Commit direkt auf dem Hauptzweig.
 * Fotos, die inzwischen schon fehlen, werden übersprungen.
 * @param {{ token:string, repo:string, paths:string[], fetch?:typeof fetch, sleep?:Function }} o
 * @returns {Promise<{ deleted:string[], missing:string[], commit:string|null, branch:string }>}
 */
export async function deletePhotos({ token, repo, paths, fetch, sleep }) {
  checkPaths(paths);
  const c = client({ token, repo, fetch, sleep });
  return removeOnBranch(c, await defaultBranch(c.get), paths);
}

/**
 * Nimmt eingereichte Fotos aus ihrem offenen Pull Request. Bleibt dort kein neues Foto übrig, wird der
 * Pull Request geschlossen und sein Zweig gelöscht.
 * @param {{ token:string, repo:string, pr:number, paths:string[], fetch?:typeof fetch, sleep?:Function }} o
 * @returns {Promise<{ deleted:string[], missing:string[], closed:boolean }>}
 */
export async function withdrawPhotos({ token, repo, pr, paths, fetch, sleep }) {
  checkPaths(paths);
  if (!Number.isInteger(pr) || pr < 1) throw new SubmitError('Ungültiger Pull Request.');
  const c = client({ token, repo, fetch, sleep });
  const info = (await c.get(`/pulls/${pr}`, `Pull Request #${pr} lesen`)).data;
  if (info?.state !== 'open') return { deleted: [], missing: paths, closed: true };
  if (info.head?.repo?.full_name?.toLowerCase() !== parseRepo(repo).toLowerCase()) throw new SubmitError('Dieser Pull Request kommt nicht aus dem Quell-Repo.');
  const files = (await c.get(`/pulls/${pr}/files?per_page=100`, `Pull Request #${pr} lesen`)).data ?? [];
  const added = photosFromTree(files.filter((f) => f.status === 'added').map((f) => ({ path: f.filename, type: 'blob', sha: f.sha }))).map((p) => p.path);
  const deleted = paths.filter((p) => added.includes(p));
  const missing = paths.filter((p) => !added.includes(p));
  if (!deleted.length) return { deleted, missing, closed: false };

  if (added.every((p) => deleted.includes(p))) {
    // Nichts bleibt übrig: Pull Request schließen und Zweig löschen (kein Commit nötig)
    const closed = await c.api('PATCH', `/pulls/${pr}`, { state: 'closed' }, `Pull Request #${pr} schließen`);
    if (!closed.ok) throw closed.fail();
    const gone = await c.api('DELETE', `/git/refs/heads/${encodeURIComponent(info.head.ref)}`, null, 'Zweig löschen');
    if (!gone.ok && gone.status !== 422 && gone.status !== 404) throw gone.fail();
    return { deleted, missing, closed: true };
  }
  const r = await removeOnBranch(c, info.head.ref, deleted);
  return { deleted: r.deleted, missing: [...missing, ...r.missing], closed: false };
}
