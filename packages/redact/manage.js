/**
 * Seite „Meine Fotos“: Fotos im Quell-Repo auflisten und löschen.
 *
 * Gezeigt werden veröffentlichte Fotos (Hauptzweig) und eingereichte, die in offenen Pull Requests auf Freigabe warten.
 *
 * Löschen läuft immer über einen Lösch-Pull-Request (Zweig `loeschen/…`, ein Commit, der nur die gewählten Fotos
 * entfernt). Die Seite versucht, ihn sofort zu mergen: Ohne Schutzregel auf dem Hauptzweig ist das Foto damit so schnell
 * weg wie früher mit dem Direkt-Commit. Verlangt eine Schutzregel (Branch Ruleset/Protection) eine Freigabe, bleibt der
 * Pull Request offen und eine zweite Person mergt ihn. Kein direkter Push auf den Hauptzweig nötig, jede Löschung ist
 * als Pull Request nachvollziehbar. Die Freigabe-Prüfung beim Veröffentlichen betrifft nur vorhandene Fotos; gelöschte
 * fallen einfach heraus. Der Job „Veröffentlichen“ läuft nach dem Merge von selbst; im öffentlichen Repo ist das Foto
 * dann wirklich weg (ohne Geschichte). Im privaten Quell-Repo bleibt es in der Git-Geschichte.
 * Eingereichte Fotos: Löschen entfernt sie aus ihrem Pull Request (Commit auf dessen Zweig). Bleibt dort kein Foto
 * übrig, wird der Pull Request geschlossen und sein Zweig gelöscht.
 * Reine Logik ohne DOM; fetch wird übergeben (testbar).
 */
import { objectPositionProblem, readJpegMetadata } from '../core/jpeg-exif.js';
import { GENERAL_KIND, isKind, KINDS } from '../core/constants.js';
import { extractSourceInfo, finalizeJpeg, parseRepo, suggestFileName } from './core.js';
import { labelFor, publisherKinds } from './kinds.js';
import { isValidLatLon, parseCellKey } from '../core/geo.js';
import { cleanPlace, formatOverrides, OVERRIDES_FILE, parseOverrides } from '../core/place-overrides.js';
import { bytesToBase64, githubApi, parseToken, SubmitError } from './github.js';

const PHOTO_RE = /^photos\/([a-z][a-z0-9_]*)\/([A-Za-z0-9_-]+\.jpe?g)$/i;
/** Präfix der Zweige von Lösch-Pull-Requests. */
export const DELETE_BRANCH_PREFIX = 'loeschen/';
/** Wartezeiten, wenn GitHub einen frischen Pull Request noch nicht mergen kann (Prüfung läuft noch). */
export const MERGE_RETRY_DELAYS_MS = Object.freeze([1000, 2000, 4000]);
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

/** Arten des Herausgebers auf dem Stand h; ohne lesbare publisher.json nur die eingebauten. */
async function readKinds(get, h) {
  const entry = h.entries.find((e) => e.type === 'blob' && e.path === 'publisher.json');
  if (!entry) return publisherKinds(null);
  try {
    const bytes = (await get(`/git/blobs/${entry.sha}`, 'publisher.json lesen', { raw: true })).data;
    return publisherKinds(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return publisherKinds(null);
  }
}

/** Fotos aus einer Dateiliste (Git-Baum): nur photos/<art>/<name>.jpg bekannter Arten. */
export function photosFromTree(entries, kinds = [...KINDS, GENERAL_KIND]) {
  const out = [];
  for (const e of entries) {
    if (e?.type !== 'blob') continue;
    const m = PHOTO_RE.exec(e.path ?? '');
    if (!m || !kinds.includes(m[1])) continue;
    out.push({ path: e.path, kind: m[1], name: m[2], sha: e.sha, size: e.size ?? null, date: DATE_RE.exec(m[2])?.[1] ?? null });
  }
  return out.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.path.localeCompare(b.path));
}

/**
 * Eingereichte Fotos aus offenen Pull Requests dieses Repos (nur neu hinzugefügte Fotodateien).
 * @returns {Promise<Array<{path,kind,name,sha,date,pr:number,branch:string}>>}
 */
async function pendingPhotos(get, repo, known) {
  const prs = (await get('/pulls?state=open&per_page=100', 'Offene Pull Requests lesen')).data ?? [];
  const out = [];
  const removals = new Map(); // Pfad → offener Lösch-Pull-Request
  const moves = new Map(); // Pfad → offene Positionskorrektur
  const kinds = new Map(); // Pfad → offene Änderung der Art
  for (const pr of prs) {
    if (pr?.head?.repo?.full_name?.toLowerCase() !== repo.toLowerCase()) continue; // nur Zweige aus diesem Repo
    const files = (await get(`/pulls/${pr.number}/files?per_page=100`, `Pull Request #${pr.number} lesen`)).data ?? [];
    const entries = files.filter((f) => f.status === 'added').map((f) => ({ path: f.filename, type: 'blob', sha: f.sha }));
    for (const p of photosFromTree(entries, known)) out.push({ ...p, pr: pr.number, branch: pr.head.ref, prUrl: pr.html_url });
    const ref = String(pr.head.ref ?? '');
    // Pfade, die der Pull Request vom Hauptzweig nimmt. Alte und neue Datei sind bei einer Korrektur fast gleich, GitHub
    // meldet sie darum als eine umbenannte Datei (renamed mit previous_filename), nicht als removed + added.
    const gone = files.map((f) => (f.status === 'removed' ? f.filename : f.status === 'renamed' ? f.previous_filename : null)).filter(Boolean);
    const mark = (map) => gone.forEach((path) => map.set(path, { pr: pr.number, prUrl: pr.html_url }));
    if (ref.startsWith(DELETE_BRANCH_PREFIX)) mark(removals);
    // Offene Positionskorrektur: das Foto nicht ein zweites Mal verschieben (jede Korrektur legt eine neue Datei an,
    // zwei offene Korrekturen hinterließen nach dem Mergen zwei Kopien; Rollhofen 11.12.2026)
    if (ref.startsWith(MOVE_BRANCH_PREFIX)) mark(moves);
    if (ref.startsWith(KIND_BRANCH_PREFIX)) mark(kinds);
  }
  return { added: out, removals, moves, kinds };
}

/**
 * Alle Fotos: veröffentlichte (Hauptzweig) und eingereichte (offene Pull Requests), jeweils neueste zuerst.
 * Ein eingereichtes Foto, das schon auf dem Hauptzweig liegt, erscheint nur einmal (als veröffentlicht).
 * kinds: erlaubte Arten des Herausgebers (siehe kinds.js).
 * @returns {Promise<{ branch:string, head:string, kinds:ReturnType<typeof publisherKinds>, photos:Array<{path,kind,name,sha,size,date,state:'published'|'pending',pr?,branch?,deletePending?:{pr:number,prUrl:string},movePending?:{pr:number,prUrl:string},kindPending?:{pr:number,prUrl:string}}> }>}
 */
export async function listPhotos({ token, repo, fetch, sleep }) {
  const { get } = client({ token, repo, fetch, sleep });
  const h = await head(get);
  const allowed = await readKinds(get, h);
  const published = photosFromTree(h.entries, allowed.known).map((p) => ({ ...p, state: 'published' }));
  const known = new Set(published.map((p) => p.path));
  const { added, removals, moves, kinds } = await pendingPhotos(get, parseRepo(repo), allowed.known);
  const pending = added.filter((p) => !known.has(p.path)).map((p) => ({ ...p, state: 'pending' }));
  // Veröffentlichte Fotos mit offenem Lösch-Pull-Request markieren (warten auf Freigabe der Löschung)
  for (const p of published) if (removals.has(p.path)) p.deletePending = removals.get(p.path);
  for (const p of published) if (moves.has(p.path)) p.movePending = moves.get(p.path);
  for (const p of published) if (kinds.has(p.path)) p.kindPending = kinds.get(p.path);
  return { branch: h.branch, head: h.sha, kinds: allowed, photos: [...pending, ...published] };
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
    if (!m || !isKind(m[1])) throw new SubmitError(`Ungültiger Pfad "${p}"`);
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

/** Name des Zweigs für einen Lösch-Pull-Request, z. B. loeschen/20261207-191530-3fa2. */
export function deleteBranchName(now = new Date(), rand = Math.random) {
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}-${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}`;
  return `${DELETE_BRANCH_PREFIX}${stamp}-${Math.floor(rand() * 0x10000).toString(16).padStart(4, '0')}`;
}

/** Lehnt GitHub den Merge wegen einer Schutzregel ab (Freigabe nötig, Checks, Regeln)? Dann nicht erneut versuchen. */
const blockedByRule = (data) =>
  /approv|rule violation|ruleset|protected branch|status check|is required|must be made through/i.test(`${data?.message ?? ''} ${JSON.stringify(data?.errors ?? '')}`);

/**
 * Löscht veröffentlichte Fotos über einen Lösch-Pull-Request (Zweig loeschen/…, ein Commit auf dem aktuellen Stand
 * des Hauptzweigs) und versucht, ihn gleich zu mergen. Fotos, die inzwischen schon fehlen, werden übersprungen.
 * Lässt eine Schutzregel den Merge nicht zu, bleibt der Pull Request offen (merged: false, mit Grund).
 * @param {{ token:string, repo:string, paths:string[], fetch?:typeof fetch, sleep?:Function, now?:Date }} o
 * @returns {Promise<{ deleted:string[], missing:string[], pr:number|null, prUrl:string|null, merged:boolean, reason:string|null }>}
 */
export async function deletePhotos({ token, repo, paths, fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = new Date() }) {
  checkPaths(paths);
  const { api, apiRetry, get } = client({ token, repo, fetch, sleep });
  const base = await defaultBranch(get);
  const h = await head(get, base);
  const present = new Set(h.entries.filter((e) => e.type === 'blob').map((e) => e.path));
  const deleted = paths.filter((p) => present.has(p));
  const missing = paths.filter((p) => !present.has(p));
  if (!deleted.length) return { deleted, missing, pr: null, prUrl: null, merged: false, reason: null };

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
  const branch = deleteBranchName(now);
  const ref = await api('POST', '/git/refs', { ref: `refs/heads/${branch}`, sha: commit.data.sha }, 'Lösch-Zweig anlegen');
  if (!ref.ok) throw ref.fail();

  const { pr: number, prUrl } = await openPullRequest(
    { api, get },
    {
      title: deleted.length === 1 ? 'Löschen: 1 Foto' : `Löschen: ${deleted.length} Fotos`,
      branch,
      base,
      body:
        'Löschung über die Seite „Meine Fotos“ von open-object-photos.\n\n' +
        deleted.map((p) => `- \`${p}\``).join('\n') +
        '\n\nNach dem Merge verschwinden die Fotos mit dem nächsten Lauf „Veröffentlichen“ aus dem öffentlichen Verzeichnis.'
    },
    'Lösch-Pull-Request anlegen'
  );

  // Sofort mergen, wenn die Regeln es erlauben (gleicher Stand wie angelegt: sha)
  let reason = null;
  for (let attempt = 0; ; attempt++) {
    const merge = await api('PUT', `/pulls/${number}/merge`, { merge_method: 'merge', sha: commit.data.sha }, `Lösch-Pull-Request #${number} mergen`);
    if (merge.ok) {
      const gone = await api('DELETE', `/git/refs/heads/${encodeURIComponent(branch)}`, null, 'Lösch-Zweig löschen');
      void gone; // schon gelöscht (automatisch) oder nicht: egal
      return { deleted, missing, pr: number, prUrl, merged: true, reason: null };
    }
    const transient = (merge.status === 405 || merge.status === 409) && !blockedByRule(merge.data);
    if (!transient || attempt >= MERGE_RETRY_DELAYS_MS.length) {
      reason = merge.data?.message ? String(merge.data.message).split('\n')[0].slice(0, 200) : `HTTP ${merge.status}`;
      break;
    }
    await sleep(MERGE_RETRY_DELAYS_MS[attempt]);
  }
  return { deleted, missing, pr: number, prUrl, merged: false, reason };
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
  const added = photosFromTree(files.filter((f) => f.status === 'added').map((f) => ({ path: f.filename, type: 'blob', sha: f.sha })), [...new Set(paths.map((p) => PHOTO_RE.exec(p)[1])), ...KINDS, GENERAL_KIND]).map((p) => p.path);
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

/** Läuft für dieses Foto schon eine Korrektur oder Löschung? Dann keine zweite (sonst zwei Kopien nach dem Mergen). */
async function assertNoOpenChange(get, repo, path) {
  const open = await pendingPhotos(get, parseRepo(repo));
  const busy = open.moves.get(path) ?? open.kinds.get(path) ?? open.removals.get(path);
  if (busy) {
    throw new SubmitError(
      `Für dieses Foto wartet schon eine Änderung auf Freigabe (Pull Request #${busy.pr}). Erst mergen oder schließen, dann erneut korrigieren.`
    );
  }
}

/** Präfix der Zweige von Positions-Pull-Requests. */
export const MOVE_BRANCH_PREFIX = 'position/';

/** Name des Zweigs für einen Positions-Pull-Request, z. B. position/20261211-151530-3fa2. */
export function moveBranchName(now = new Date(), rand = Math.random) {
  return deleteBranchName(now, rand).replace(DELETE_BRANCH_PREFIX, MOVE_BRANCH_PREFIX);
}

/**
 * Korrigiert die Aufnahmeposition eines veröffentlichten Fotos.
 *
 * Die Position steckt im GPS-Feld des JPEG. Darum geht es so:
 *  1. Das Foto aus dem Hauptzweig laden.
 *  2. Alte Werte (Blickrichtung, Genauigkeit, Datum) auslesen und das EXIF-Segment mit der neuen Position neu schreiben.
 *     Die Bildpunkte bleiben unverändert (kein erneutes Komprimieren).
 *  3. Weil sich die Datei ändert, ändert sich auch ihr Name (der enthält eine Prüfsumme) und ihre Kennung.
 *     Der Commit löscht darum die alte Datei und legt die neue an.
 *  4. Der Commit kommt in einen Pull Request (Zweig position/…). Er wird NICHT automatisch gemergt:
 *     Eine geänderte Datei braucht wie jedes neue Foto die Freigabe einer zweiten Person.
 * @param {{ token:string, repo:string, path:string, lat:number, lon:number, fetch?:typeof fetch, sleep?:Function, now?:Date }} o
 * @returns {Promise<{ pr:number, prUrl:string, oldPath:string, newPath:string }>}
 */
export async function movePhoto({ lat, lon, ...o }) {
  if (!isValidLatLon(lat, lon)) throw new SubmitError('Ungültige Position.');
  return rewritePhoto(o, {
    title: 'Position korrigieren: 1 Foto',
    what: 'Positionskorrektur',
    changed: 'nur die GPS-Position ist neu',
    // Nur die Kamera wird verschoben: Eine Objektposition im Foto bleibt, wie sie ist
    change: (old) => {
      const problem = old.object ? objectPositionProblem({ lat, lon }, old.object) : null;
      if (problem) throw new SubmitError(`${problem}. Bitte zuerst die Objektposition korrigieren oder entfernen.`);
      return { ...old, lat, lon };
    }
  });
}

/**
 * Setzt, ändert oder entfernt (object: null) die Position des fotografierten Objekts. Wie movePhoto über einen Pull
 * Request (Zweig position/…), der auf Freigabe wartet; die Kameraposition bleibt gleich.
 * Setzen geht nur, wenn der Herausgeber Objektpositionen zulässt (siehe kinds.js).
 * @param {{ token:string, repo:string, path:string, object:{lat:number, lon:number}|null, fetch?:typeof fetch, sleep?:Function, now?:Date }} o
 * @returns {Promise<{ pr:number, prUrl:string, oldPath:string, newPath:string }>}
 */
export async function setObjectPosition({ object, ...o }) {
  if (object !== null && !isValidLatLon(object?.lat, object?.lon)) throw new SubmitError('Ungültige Objektposition.');
  return rewritePhoto(o, {
    title: `Objektposition ${object ? 'setzen' : 'entfernen'}: 1 Foto`,
    what: 'Objektposition geändert',
    changed: object ? 'nur die Position des fotografierten Objekts ist neu' : 'nur die Position des fotografierten Objekts ist entfernt',
    check: async (get, h) => {
      if (object && !(await readKinds(get, h)).open) throw new SubmitError('Dieses Quell-Repo nimmt noch keine Objektposition an (in publisher.json fehlt "kinds").');
    },
    change: (old) => {
      const problem = object ? objectPositionProblem(old, object) : null;
      if (problem) throw new SubmitError(`${problem}.`);
      if (!object && !old.object) throw new SubmitError('Das Foto hat keine Objektposition.');
      return { ...old, object };
    }
  });
}

/** Gemeinsamer Ablauf für movePhoto und setObjectPosition (Schritte siehe dort). */
async function rewritePhoto(
  { token, repo, path, fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = new Date() },
  { title, what, changed, check = async () => {}, change }
) {
  checkPaths([path]);
  const c = client({ token, repo, fetch, sleep });
  const { apiRetry, get } = c;
  const h = await head(get);
  const entry = h.entries.find((e) => e.type === 'blob' && e.path === path);
  if (!entry) throw new SubmitError('Dieses Foto liegt nicht (mehr) im Hauptzweig.');
  await check(get, h);
  await assertNoOpenChange(get, repo, path);

  // 1. Foto laden
  const raw = (await get(`/git/blobs/${entry.sha}`, 'Foto laden', { raw: true })).data;
  const bytes = new Uint8Array(raw);
  // 2. Alte Werte lesen, GPS neu schreiben. finalizeJpeg setzt nur die erlaubten Felder und prüft das Ergebnis.
  const old = extractSourceInfo(bytes);
  if (!old.hasGps) throw new SubmitError('Das Foto hat keine lesbare Position.');
  const { object } = readJpegMetadata(bytes);
  const out = finalizeJpeg(bytes, change({ lat: old.lat, lon: old.lon, object, accuracyM: old.accuracyM, bearingDeg: old.bearingDeg, date: old.date }));
  // 3. Neuer Name aus Art, Datum und Prüfsumme der neuen Datei
  const kind = PHOTO_RE.exec(path)[1];
  const newPath = `photos/${kind}/${suggestFileName(kind, old.date, out)}`;
  if (h.entries.some((e) => e.path === newPath)) throw new SubmitError('Ein Foto mit dieser Position gibt es schon.');

  const blob = await apiRetry('POST', '/git/blobs', { content: bytesToBase64(out), encoding: 'base64' }, 'Foto hochladen');
  if (!blob.ok) throw blob.fail();
  const pull = await renameViaPullRequest(c, h, {
    path,
    newPath,
    sha: blob.data.sha,
    branch: moveBranchName(now),
    title,
    body:
      `${what} über die Seite „Meine Fotos“ von open-object-photos.\n\n` +
      `- alt: \`${path}\`\n- neu: \`${newPath}\`\n\nDie Bildpunkte sind gleich geblieben, ${changed}. ` +
      'Wie jedes geänderte Foto braucht es die Freigabe einer zweiten Person.'
  });
  return { ...pull, oldPath: path, newPath };
}

/** Commit auf dem Stand h, der eine Datei gegen eine andere tauscht (alter Pfad weg, neuer Pfad mit Blob sha). */
async function renameCommit({ apiRetry }, h, { path, newPath, sha }) {
  const tree = await apiRetry(
    'POST',
    '/git/trees',
    {
      base_tree: h.treeSha,
      tree: [
        { path, mode: '100644', type: 'blob', sha: null },
        { path: newPath, mode: '100644', type: 'blob', sha }
      ]
    },
    'Dateiliste anlegen'
  );
  if (!tree.ok) throw tree.fail();
  const commit = await apiRetry('POST', '/git/commits', { message: `Move ${path}\n\n-> ${newPath}`, tree: tree.data.sha, parents: [h.sha] }, 'Commit anlegen');
  if (!commit.ok) throw commit.fail();
  return commit.data.sha;
}

/**
 * Pull Request für einen frisch angelegten Zweig öffnen. Lehnt GitHub ab (4xx), wird der Zweig aufgeräumt. Ist der Ausgang
 * unklar (keine Antwort, 5xx), kann der Pull Request trotzdem entstanden sein: dann nachsehen und ihn übernehmen. Findet
 * sich keiner, bleibt der Zweig stehen; ihn zu löschen würde einen doch angelegten Pull Request schließen.
 */
async function openPullRequest({ api, get }, { title, branch, base, body }, what) {
  const pull = await api('POST', '/pulls', { title, head: branch, base, body }, what);
  if (pull.ok) return { pr: pull.data.number, prUrl: pull.data.html_url };
  if (pull.status !== 0 && pull.status < 500) {
    await api('DELETE', `/git/refs/heads/${encodeURIComponent(branch)}`, null, 'Zweig aufräumen');
    throw pull.fail();
  }
  let found = null;
  try {
    const prs = (await get('/pulls?state=open&per_page=100', 'Offene Pull Requests lesen')).data ?? [];
    found = prs.find((pr) => pr?.head?.ref === branch) ?? null;
  } catch {
    /* auch das Nachsehen scheitert: Ausgang bleibt unklar */
  }
  if (found) return { pr: found.number, prUrl: found.html_url };
  throw new SubmitError(`${pull.fail().message} Ob der Pull Request angelegt wurde, ist unklar: bitte die Seite neu laden und nachsehen, bevor du es erneut versuchst.`);
}

/** Tauscht eine Datei des Hauptzweigs (Stand h) über einen neuen Zweig mit Pull Request. Wird nicht gemergt. */
async function renameViaPullRequest(c, h, { path, newPath, sha, branch, title, body }) {
  const commit = await renameCommit(c, h, { path, newPath, sha });
  const ref = await c.api('POST', '/git/refs', { ref: `refs/heads/${branch}`, sha: commit }, 'Zweig anlegen');
  if (!ref.ok) throw ref.fail();
  return openPullRequest(c, { title, branch, base: h.branch, body }, 'Pull Request anlegen');
}

/** Präfix der Zweige von Pull Requests, die die Art eines Fotos ändern. */
export const KIND_BRANCH_PREFIX = 'art/';

/** Pfad des Fotos unter einer anderen Art: anderer Ordner, im Dateinamen wird nur die Art vorne getauscht. */
export function pathForKind(path, kind) {
  const [, oldKind, name] = PHOTO_RE.exec(path);
  return `photos/${kind}/${name.startsWith(`${oldKind}-`) ? kind + name.slice(oldKind.length) : name}`;
}

/**
 * Ändert die Art eines Fotos (z. B. Hydrant → Feuerwache). Die Art steckt nur im Ordner und im Dateinamen, die Datei
 * selbst (Bild, Position, Kennung) bleibt byteweise gleich.
 *  - Veröffentlichtes Foto: Pull Request (Zweig art/…), der wie eine Positionskorrektur auf Freigabe wartet.
 *  - Eingereichtes Foto (pr gesetzt): Commit auf dem Zweig seines offenen Pull Requests, kein zweiter Pull Request.
 * @param {{ token:string, repo:string, path:string, kind:string, pr?:number|null, fetch?:typeof fetch, sleep?:Function, now?:Date }} o
 * @returns {Promise<{ pr:number, prUrl:string, oldPath:string, newPath:string, pending:boolean }>}  pending: im schon offenen Pull Request geändert
 */
export async function changePhotoKind({ token, repo, path, kind, pr = null, fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = new Date() }) {
  checkPaths([path]);
  if (!isKind(kind)) throw new SubmitError('Ungültige Art.');
  if (PHOTO_RE.exec(path)[1] === kind) throw new SubmitError('Das Foto hat diese Art schon.');
  const newPath = pathForKind(path, kind);
  const c = client({ token, repo, fetch, sleep });
  let allowed = null;
  const find = async (h) => {
    // Andere als die Feuerwehr-Arten nur, wenn der Herausgeber sie vorsieht
    allowed ??= [PHOTO_RE.exec(path)[1], kind].every((k) => KINDS.includes(k)) ? publisherKinds(null) : await readKinds(c.get, h);
    if (!allowed.offered.includes(kind)) throw new SubmitError('Ungültige Art: in publisher.json des Quell-Repos nicht vorgesehen.');
    const entry = h.entries.find((e) => e.type === 'blob' && e.path === path);
    if (entry && h.entries.some((e) => e.path === newPath)) throw new SubmitError('Dieses Foto gibt es unter der neuen Art schon.');
    return entry;
  };

  if (pr !== null) {
    if (!Number.isInteger(pr) || pr < 1) throw new SubmitError('Ungültiger Pull Request.');
    const info = (await c.get(`/pulls/${pr}`, `Pull Request #${pr} lesen`)).data;
    if (info?.state !== 'open') throw new SubmitError(`Pull Request #${pr} ist nicht mehr offen. Bitte die Seite neu laden.`);
    if (info.head?.repo?.full_name?.toLowerCase() !== parseRepo(repo).toLowerCase()) throw new SubmitError('Dieser Pull Request kommt nicht aus dem Quell-Repo.');
    for (let attempt = 0; ; attempt++) {
      const h = await head(c.get, info.head.ref);
      const entry = await find(h);
      if (!entry) throw new SubmitError(`Dieses Foto liegt nicht (mehr) in Pull Request #${pr}.`);
      const commit = await renameCommit(c, h, { path, newPath, sha: entry.sha });
      // Nur vorwärts: Hat sich der Zweig inzwischen bewegt (422), einmal auf dem neuen Stand wiederholen
      const moved = await c.api('PATCH', `/git/refs/heads/${encodeURIComponent(h.branch)}`, { sha: commit, force: false }, 'Zweig aktualisieren');
      if (moved.ok) return { pr, prUrl: info.html_url, oldPath: path, newPath, pending: true };
      if (moved.status !== 422 || attempt === 1) throw moved.fail();
    }
  }

  const h = await head(c.get);
  const entry = await find(h);
  if (!entry) throw new SubmitError('Dieses Foto liegt nicht (mehr) im Hauptzweig.');
  await assertNoOpenChange(c.get, repo, path);
  const label = (k) => labelFor(allowed, k);
  const pull = await renameViaPullRequest(c, h, {
    path,
    newPath,
    sha: entry.sha,
    branch: deleteBranchName(now).replace(DELETE_BRANCH_PREFIX, KIND_BRANCH_PREFIX),
    title: `Art ändern: 1 Foto (${label(PHOTO_RE.exec(path)[1])} → ${label(kind)})`,
    body:
      'Art geändert über die Seite „Meine Fotos“ von open-object-photos.\n\n' +
      `- alt: \`${path}\`\n- neu: \`${newPath}\`\n\nDie Datei selbst ist gleich geblieben, nur die Zuordnung ist neu. ` +
      'Wie jedes geänderte Foto braucht es die Freigabe einer zweiten Person.'
  });
  return { ...pull, oldPath: path, newPath, pending: false };
}

/** Präfix der Zweige von Pull Requests, die den Ort von Fotos ändern. */
export const PLACE_BRANCH_PREFIX = 'ort/';

/** Von Hand gewählte Orte auf dem Stand h ({} ohne Datei). Wirft bei kaputter Datei, damit niemand sie überschreibt. */
async function readOverrides(get, h) {
  const entry = h.entries.find((e) => e.type === 'blob' && e.path === OVERRIDES_FILE);
  if (!entry) return {};
  const bytes = (await get(`/git/blobs/${entry.sha}`, `${OVERRIDES_FILE} lesen`, { raw: true })).data;
  try {
    return parseOverrides(new TextDecoder().decode(bytes));
  } catch (e) {
    throw new SubmitError(`${e.message}. Bitte die Datei im Quell-Repo prüfen.`);
  }
}

/** Offener Pull Request mit Ortsänderungen aus diesem Repo oder null. */
async function openPlacePull(get, repo) {
  const prs = (await get('/pulls?state=open&per_page=100', 'Offene Pull Requests lesen')).data ?? [];
  return prs.find((pr) => pr?.head?.repo?.full_name?.toLowerCase() === parseRepo(repo).toLowerCase() && String(pr.head.ref ?? '').startsWith(PLACE_BRANCH_PREFIX)) ?? null;
}

/**
 * Von Hand gewählte Orte: gültige (Hauptzweig) und die eines offenen Pull Requests, der noch auf Freigabe wartet.
 * @returns {Promise<{ cells:Record<string,object>, pending:{ pr:number, prUrl:string, cells:Record<string,object> }|null }>}
 */
export async function loadPlaceOverrides({ token, repo, fetch, sleep }) {
  const { get } = client({ token, repo, fetch, sleep });
  const cells = await readOverrides(get, await head(get));
  const open = await openPlacePull(get, repo);
  if (!open) return { cells, pending: null };
  const wanted = await readOverrides(get, await head(get, open.head.ref));
  const changed = Object.entries(wanted).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(cells[k]));
  return { cells, pending: { pr: open.number, prUrl: open.html_url, cells: Object.fromEntries(changed) } };
}

/**
 * Legt den Ort für Zellen (rund 100 m) fest. Fotodateien bleiben unberührt, geändert wird nur orte.json im Quell-Repo.
 * Es gibt höchstens einen offenen Pull Request dafür (Zweig ort/…): Weitere Änderungen kommen als Commit dazu, sonst
 * kämen sich zwei Pull Requests an derselben Datei in die Quere. Wird nicht automatisch gemergt.
 * @param {{ token:string, repo:string, cells:string[], place:object, fetch?:typeof fetch, sleep?:Function, now?:Date }} o
 * @returns {Promise<{ pr:number, prUrl:string }>}
 */
export async function changePlace({ token, repo, cells, place, fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = new Date() }) {
  if (!Array.isArray(cells) || !cells.length || !cells.every((k) => typeof k === 'string' && parseCellKey(k))) throw new SubmitError('Keine Fotos mit bekanntem Ort ausgewählt.');
  const wanted = cleanPlace(place);
  if (!wanted) throw new SubmitError('Bitte einen Ort auswählen.');
  const c = client({ token, repo, fetch, sleep });
  const open = await openPlacePull(c.get, repo);
  const label = wanted.locality ? `${wanted.locality} (${wanted.municipality})` : wanted.municipality;

  const commitOn = async (h) => {
    const before = await readOverrides(c.get, h);
    const content = formatOverrides({ ...before, ...Object.fromEntries(cells.map((k) => [k, wanted])) });
    if (content === formatOverrides(before)) throw new SubmitError('Dieser Ort ist dort schon eingetragen.');
    const tree = await c.apiRetry('POST', '/git/trees', { base_tree: h.treeSha, tree: [{ path: OVERRIDES_FILE, mode: '100644', type: 'blob', content }] }, 'Ortsliste anlegen');
    if (!tree.ok) throw tree.fail();
    const commit = await c.apiRetry('POST', '/git/commits', { message: `Set place to ${label}\n\n${cells.join('\n')}`, tree: tree.data.sha, parents: [h.sha] }, 'Commit anlegen');
    if (!commit.ok) throw commit.fail();
    return commit.data.sha;
  };

  if (open) {
    for (let attempt = 0; ; attempt++) {
      const h = await head(c.get, open.head.ref);
      // Nur vorwärts: Hat sich der Zweig inzwischen bewegt (422), einmal auf dem neuen Stand wiederholen
      const moved = await c.api('PATCH', `/git/refs/heads/${encodeURIComponent(h.branch)}`, { sha: await commitOn(h), force: false }, 'Zweig aktualisieren');
      if (moved.ok) return { pr: open.number, prUrl: open.html_url };
      if (moved.status !== 422 || attempt === 1) throw moved.fail();
    }
  }

  const h = await head(c.get);
  const commit = await commitOn(h);
  const branch = deleteBranchName(now).replace(DELETE_BRANCH_PREFIX, PLACE_BRANCH_PREFIX);
  const ref = await c.api('POST', '/git/refs', { ref: `refs/heads/${branch}`, sha: commit }, 'Zweig anlegen');
  if (!ref.ok) throw ref.fail();
  return openPullRequest(
    c,
    {
      title: 'Ort von Fotos ändern',
      branch,
      base: h.branch,
      body:
        'Ortsänderung über die Seite „Meine Fotos“ von open-object-photos.\n\n' +
        `Geändert wird nur \`${OVERRIDES_FILE}\`: der angezeigte Ort je Feld von rund 100 m. Fotos und Positionen bleiben gleich. ` +
        'Weitere Ortsänderungen kommen in diesen Pull Request, solange er offen ist.'
    },
    'Pull Request anlegen'
  );
}
