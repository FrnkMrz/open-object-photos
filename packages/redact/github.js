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
export const UPLOAD_CONCURRENCY = 4;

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

function messageFor(status, what) {
  if (status === 401) return 'GitHub kennt diesen Zugang nicht (Token falsch, abgelaufen oder widerrufen). Bitte neu anlegen und eintragen.';
  if (status === 403 || status === 404) {
    return `Kein Zugriff (${what}). Der Token braucht Zugriff auf genau dieses Repo mit „Contents“ und „Pull requests“: Read and write. Bei einer Organisation muss sie Fine-grained-Tokens erlauben bzw. den Token freigeben.`;
  }
  return `GitHub meldet Fehler ${status} (${what}).`;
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
 * @returns {Promise<{ url:string, number:number, branch:string, added:string[], existing:string[] }>}
 */
export async function submitPhotos({ token, repo, files, fetch: fetchImpl = globalThis.fetch, now = new Date(), progress = () => {} }) {
  const tok = parseToken(token);
  if (!tok) throw new SubmitError('Kein gültiger GitHub-Token eingetragen.');
  const r = parseRepo(repo);
  if (!r) throw new SubmitError('Quell-Repo bitte in der Form konto/repo angeben.');
  if (!files?.length) throw new SubmitError('Keine Fotos zum Einreichen.');
  for (const f of files) {
    if (!KINDS.includes(f.kind)) throw new SubmitError(`Unbekannte Art "${f.kind}"`);
    if (!/^[A-Za-z0-9_-]+\.jpg$/.test(f.name)) throw new SubmitError(`Ungültiger Dateiname "${f.name}"`);
  }

  const api = async (method, path, body, what) => {
    let res;
    try {
      res = await fetchImpl(`https://api.github.com/repos/${r}${path}`, {
        method,
        headers: {
          accept: 'application/vnd.github+json',
          authorization: `Bearer ${tok}`,
          'x-github-api-version': '2022-11-28',
          ...(body ? { 'content-type': 'application/json' } : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {})
      });
    } catch {
      throw new SubmitError('Keine Verbindung zu GitHub. Netz prüfen und erneut versuchen.');
    }
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    return { status: res.status, ok: res.ok, data, fail: () => new SubmitError(messageFor(res.status, what)) };
  };

  progress('Verbinde mit GitHub …');
  const info = await api('GET', '', null, 'Repo lesen');
  if (!info.ok) throw info.fail();
  const base = info.data?.default_branch || 'main';
  const ref = await api('GET', `/git/ref/heads/${encodeURIComponent(base)}`, null, 'Hauptzweig lesen');
  if (!ref.ok) throw ref.fail();
  const baseSha = ref.data.object.sha;
  const commit = await api('GET', `/git/commits/${baseSha}`, null, 'Stand lesen');
  if (!commit.ok) throw commit.fail();
  const baseTree = commit.data.tree.sha;

  // Schon vorhandene Dateien (gleicher Name = gleicher Inhalt, der Name enthält eine Prüfsumme) auslassen
  const tree = await api('GET', `/git/trees/${baseTree}?recursive=1`, null, 'Dateiliste lesen');
  if (!tree.ok) throw tree.fail();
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
      const blob = await api('POST', '/git/blobs', { content: bytesToBase64(sent[i].bytes), encoding: 'base64' }, 'Foto hochladen');
      if (!blob.ok) throw blob.fail();
      shas[i] = blob.data.sha;
      progress(`Lade Fotos hoch: ${++finished} von ${sent.length} …`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(UPLOAD_CONCURRENCY, sent.length) }, worker));

  progress('Lege Zweig an …');
  const newTree = await api(
    'POST',
    '/git/trees',
    { base_tree: baseTree, tree: sent.map((f, i) => ({ path: `photos/${f.kind}/${f.name}`, mode: '100644', type: 'blob', sha: shas[i] })) },
    'Dateien zusammenstellen'
  );
  if (!newTree.ok) throw newTree.fail();
  const added = sent.map((f) => f.name);
  const newCommit = await api(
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
