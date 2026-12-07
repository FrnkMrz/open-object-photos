/**
 * Einreichen direkt aus der Bearbeiten-Seite: bereinigte Fotos als Pull Request ins Quell-Repo.
 *
 * Ablauf (GitHub-REST-API, api.github.com erlaubt Abrufe aus dem Browser):
 *   1. Stand und Dateiliste des Hauptzweigs lesen (schon vorhandene Fotos fallen weg)
 *   2. Fotos parallel als Blobs hochladen (UPLOAD_CONCURRENCY gleichzeitig)
 *   3. ein Commit mit allen Dateien unter photos/<art>/<name>, darauf neuer Zweig foto/<zeit>-<zufall>
 *   4. Pull Request auf den Hauptzweig öffnen
 * Der Zweig entsteht erst am Ende: Scheitert vorher etwas, bleibt im Repo nichts zurück.
 * Angemeldet wird mit einem Fine-grained-Token der einreichenden Person (nur dieses Repo,
 * Contents und Pull requests: Read and write). Der Pull Request gehört damit dieser Person,
 * die Freigabe-Prüfung beim Veröffentlichen bleibt unverändert.
 * Reine Logik ohne DOM; fetch wird übergeben (testbar).
 */
import { KIND_LABELS_DE, KINDS, parseRepo } from './core.js';

export class SubmitError extends Error {}

/** So viele Fotos gleichzeitig hochladen (25 Fotos: wenige Sekunden statt einer Minute). */
export const UPLOAD_CONCURRENCY = 3;

/**
 * Wartezeiten (ms) vor erneuten Versuchen, wenn GitHub einen Schreibschritt vorübergehend ablehnt
 * (422 beim Anlegen von Git-Objekten, 429, 5xx, Ratenlimit, Netzfehler). Blobs, Bäume und Commits sind
 * inhaltsadressiert: ein wiederholter Versuch legt nichts doppelt an.
 */
export const RETRY_DELAYS_MS = Object.freeze([1000, 3000, 8000]);

/** Token grob prüfen (Fine-grained „github_pat_…“ oder klassisch „ghp_…“); liefert den bereinigten Token oder null. */
export function parseToken(text) {
  if (typeof text !== 'string') return null;
  const t = text.trim();
  return /^(github_pat_[A-Za-z0-9_]{20,255}|ghp_[A-Za-z0-9]{30,255})$/.test(t) ? t : null;
}

/** Bytes → Base64 (ohne Buffer, läuft im Browser und in Node). */
export function bytesToBase64(bytes) {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(bin);
}

/** Titel des Pull Requests, z. B. „Fotos: 3 × Hydrant, 1 × Feuerwache“. */
export function pullRequestTitle(files) {
  const counts = KINDS.map((k) => [k, files.filter((f) => f.kind === k).length]).filter(([, n]) => n);
  const parts = counts.map(([k, n]) => `${n} × ${KIND_LABELS_DE[k]}`);
  return `${files.length === 1 ? 'Foto' : 'Fotos'}: ${parts.join(', ')}`;
}

/** Zweigname aus Zeitpunkt und Zufall, z. B. foto/20261206-141530-a1b2. */
export function branchName(now = new Date(), rand = Math.random) {
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}-${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}`;
  const suffix = Math.floor(rand() * 0x10000).toString(16).padStart(4, '0');
  return `foto/${stamp}-${suffix}`;
}

/** GitHubs eigene Begründung aus der Antwort (message und errors), kurz. */
export function githubDetail(data) {
  if (!data || typeof data !== 'object') return '';
  const parts = [];
  if (typeof data.message === 'string' && data.message) parts.push(data.message);
  for (const e of Array.isArray(data.errors) ? data.errors : []) {
    const t = typeof e === 'string' ? e : e?.message || [e?.resource, e?.field, e?.code].filter(Boolean).join(' ');
    if (t) parts.push(t);
  }
  return parts.join(' – ').slice(0, 300);
}

const isRateLimit = (status, data) => (status === 403 || status === 429) && /rate limit|abuse|secondary/i.test(data?.message ?? '');

/** Lohnt ein erneuter Versuch? (vorübergehende Ablehnung, nicht fehlende Rechte) */
export function isRetryable(status, data) {
  return status === 0 || status === 422 || status === 429 || status >= 500 || isRateLimit(status, data);
}

function messageFor(status, what, data) {
  const detail = githubDetail(data);
  const tail = detail ? ` GitHub: „${detail}“` : '';
  if (isRateLimit(status, data)) return `GitHub bremst gerade (zu viele Anfragen, ${what}). Bitte einige Minuten warten und erneut einreichen.${tail}`;
  if (status === 401) return 'GitHub kennt diesen Zugang nicht (Token falsch, abgelaufen oder widerrufen). Bitte neu anlegen und eintragen.';
  if (status === 403 || status === 404) {
    return `Kein Zugriff (${what}). Der Token braucht Zugriff auf genau dieses Repo mit „Contents“ und „Pull requests“: Read and write. Bei einer Organisation muss sie Fine-grained-Tokens erlauben bzw. den Token freigeben.${tail}`;
  }
  return `GitHub meldet Fehler ${status} (${what}).${tail}`;
}

/**
 * Kleiner Zugang zur GitHub-REST-API eines Repos (auch für die Seite „Meine Fotos“).
 * api: ein Abruf; apiRetry: bei vorübergehender Ablehnung erneut; get: lesend, wirft bei Fehler.
 * Option raw: Dateiinhalt als Bytes statt JSON (z. B. /git/blobs/<sha>).
 * @param {{ token:string, repo:string, fetch?:typeof fetch, sleep?:(ms:number)=>Promise<void> }} o  token und repo schon geprüft
 */
export function githubApi({ token: tok, repo, fetch: fetchImpl = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const api = async (method, path, body, what, { raw = false } = {}) => {
    let res;
    try {
      res = await fetchImpl(`https://api.github.com/repos/${repo}${path}`, {
        method,
        headers: {
          accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
          authorization: `Bearer ${tok}`,
          'x-github-api-version': '2022-11-28',
          ...(body ? { 'content-type': 'application/json' } : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {})
      });
    } catch {
      const fail = () => new SubmitError(`Keine Verbindung zu GitHub (${what}). Netz prüfen und erneut versuchen.`);
      return { status: 0, ok: false, data: null, retryAfterS: null, fail };
    }
    const data = res.status === 204 ? null : raw && res.ok ? new Uint8Array(await res.arrayBuffer()) : await res.json().catch(() => null);
    const retryAfterS = Number(res.headers?.get?.('retry-after')) || null;
    if (!res.ok) console.warn(`GitHub ${method} ${path}: ${res.status}`, data); // Einzelheiten für die Fehlersuche
    return { status: res.status, ok: res.ok, data, retryAfterS, fail: () => new SubmitError(messageFor(res.status, what, data)) };
  };
  /** Wie api, aber bei vorübergehender Ablehnung bis zu RETRY_DELAYS_MS.length-mal erneut (nur inhaltsadressierte Schritte). */
  const apiRetry = async (method, path, body, what, opts) => {
    for (let attempt = 0; ; attempt++) {
      const res = await api(method, path, body, what, opts);
      if (res.ok || attempt >= RETRY_DELAYS_MS.length || !isRetryable(res.status, res.data)) return res;
      await sleep(Math.min(Math.max(RETRY_DELAYS_MS[attempt], (res.retryAfterS ?? 0) * 1000), 60000));
    }
  };
  /** Lesender Abruf: Netzfehler als Meldung statt still. */
  const get = async (path, what, opts) => {
    const res = await apiRetry('GET', path, null, what, opts);
    if (!res.ok) throw res.fail();
    return res;
  };
  return { api, apiRetry, get };
}

/**
 * Reicht Dateien als Pull Request ein.
 * @param {object} o
 * @param {string} o.token
 * @param {string} o.repo                 "konto/repo"
 * @param {Array<{kind:string, name:string, bytes:Uint8Array}>} o.files
 * @param {typeof fetch} [o.fetch]
 * @param {Date} [o.now]
 * @param {(msg:string)=>void} [o.progress]
 * @param {(ms:number)=>Promise<void>} [o.sleep]  Warten vor erneuten Versuchen (testbar)
 * @returns {Promise<{ url:string, number:number, branch:string, added:string[], existing:string[] }>}
 */
export async function submitPhotos({
  token,
  repo,
  files,
  fetch: fetchImpl = globalThis.fetch,
  now = new Date(),
  progress = () => {},
  sleep = (ms) => new Promise((r) => setTimeout(r, ms))
}) {
  const tok = parseToken(token);
  if (!tok) throw new SubmitError('Kein gültiger GitHub-Token eingetragen.');
  const r = parseRepo(repo);
  if (!r) throw new SubmitError('Quell-Repo bitte in der Form konto/repo angeben.');
  if (!files?.length) throw new SubmitError('Keine Fotos zum Einreichen.');
  for (const f of files) {
    if (!KINDS.includes(f.kind)) throw new SubmitError(`Unbekannte Art "${f.kind}"`);
    if (!/^[A-Za-z0-9_-]+\.jpg$/.test(f.name)) throw new SubmitError(`Ungültiger Dateiname "${f.name}"`);
  }

  const { api, apiRetry, get } = githubApi({ token: tok, repo: r, fetch: fetchImpl, sleep });

  progress('Verbinde mit GitHub …');
  const info = await get('', 'Repo lesen');
  const base = info.data?.default_branch || 'main';
  const ref = await get(`/git/ref/heads/${encodeURIComponent(base)}`, 'Hauptzweig lesen');
  const baseSha = ref.data.object.sha;
  const commit = await get(`/git/commits/${baseSha}`, 'Stand lesen');
  const baseTree = commit.data.tree.sha;

  // Schon vorhandene Dateien (gleicher Name = gleicher Inhalt, der Name enthält eine Prüfsumme) auslassen
  const tree = await get(`/git/trees/${baseTree}?recursive=1`, 'Dateiliste lesen');
  const present = new Set((tree.data?.tree ?? []).map((t) => t.path));
  const existing = files.filter((f) => present.has(`photos/${f.kind}/${f.name}`)).map((f) => f.name);
  const sent = files.filter((f) => !existing.includes(f.name));
  if (!sent.length) throw new SubmitError('Diese Fotos sind schon im Repo, es wurde nichts eingereicht.');

  // Dateien parallel hochladen (Blobs), danach ein einziger Commit auf einem neuen Zweig
  const shas = new Array(sent.length);
  let next = 0;
  let finished = 0;
  progress(`Lade Fotos hoch: 0 von ${sent.length} …`);
  const worker = async () => {
    while (next < sent.length) {
      const i = next++;
      const blob = await apiRetry('POST', '/git/blobs', { content: bytesToBase64(sent[i].bytes), encoding: 'base64' }, `Foto ${sent[i].name} hochladen`);
      if (!blob.ok) throw blob.fail();
      shas[i] = blob.data.sha;
      progress(`Lade Fotos hoch: ${++finished} von ${sent.length} …`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(UPLOAD_CONCURRENCY, sent.length) }, worker));

  progress('Lege Zweig an …');
  const newTree = await apiRetry(
    'POST',
    '/git/trees',
    { base_tree: baseTree, tree: sent.map((f, i) => ({ path: `photos/${f.kind}/${f.name}`, mode: '100644', type: 'blob', sha: shas[i] })) },
    'Dateien zusammenstellen'
  );
  if (!newTree.ok) throw newTree.fail();
  const added = sent.map((f) => f.name);
  const newCommit = await apiRetry(
    'POST',
    '/git/commits',
    { message: sent.length === 1 ? `Add photos/${sent[0].kind}/${sent[0].name}` : `Add ${sent.length} photos`, tree: newTree.data.sha, parents: [baseSha] },
    'Commit anlegen'
  );
  if (!newCommit.ok) throw newCommit.fail();
  const branch = branchName(now);
  const created = await api('POST', '/git/refs', { ref: `refs/heads/${branch}`, sha: newCommit.data.sha }, 'Zweig anlegen');
  if (!created.ok) throw created.fail();

  progress('Lege Pull Request an …');
  const pr = await api(
    'POST',
    '/pulls',
    {
      title: pullRequestTitle(sent),
      head: branch,
      base,
      body:
        'Eingereicht über die Bearbeiten-Seite von open-object-photos (bereinigt, geschwärzt, Checkliste abgehakt).\n\n' +
        sent.map((f) => `- \`photos/${f.kind}/${f.name}\``).join('\n') +
        (existing.length ? `\n\nSchon vorhanden, nicht erneut eingereicht: ${existing.join(', ')}` : '') +
        '\n\nBitte unter „Files changed“ jedes Foto ansehen (auch den Hintergrund), dann freigeben und mergen.'
    },
    'Pull Request anlegen'
  );
  if (!pr.ok) throw pr.fail();
  return { url: pr.data.html_url, number: pr.data.number, branch, added, existing };
}
