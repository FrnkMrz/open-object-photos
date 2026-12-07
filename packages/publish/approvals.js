/**
 * Freigabe-Prüfung vor dem Veröffentlichen (Plan 4.4.1).
 *
 * Ein Foto gilt als freigegeben, wenn der letzte Commit, der die Datei verändert hat, zu einem
 * gemergten Pull Request auf den Hauptzweig gehört und
 *   a) eine Person aus `reviewers` (nicht die einreichende) den Pull Request freigegeben hat,
 *      und zwar für den letzten Stand (review.commit_id = head.sha) und ohne spätere Ablehnung, oder
 *   b) die einreichende Person in `selfApproval` steht und den Pull Request selbst gemergt hat
 *      (befristete Ausnahme; GitHub erlaubt kein Approve des eigenen Pull Requests).
 * Direkt gepushte oder nachträglich ohne Pull Request geänderte Fotos sind nicht freigegeben.
 *
 * Zeitliche Gültigkeit: Prüferinnen und Ausnahmen können `since`/`until` (JJJJ-MM-TT, beide Tage eingeschlossen,
 * Datum in UTC) tragen. Maßgeblich ist der Zeitpunkt der Freigabe (review.submitted_at) bzw. bei Selbstfreigabe
 * der Merge (pr.merged_at), nicht der Tag des Laufs. Wer ausscheidet, bekommt ein `until`, statt gelöscht zu
 * werden: Seine früheren Freigaben bleiben gültig, neue zählen nicht mehr.
 *
 * Zusätzlich je Foto: scanOverride (Plan 4.6.3). Eine Bewertung im Pull Request mit dem Text „Erkennung geprüft“,
 * abgegeben für den letzten Stand, erklärt Befunde der Inhaltsprüfung zum Fehlalarm. Zählt nur von einer Person aus
 * `reviewers` (zum Zeitpunkt der Bewertung gültig), die nicht eingereicht hat, oder bei Selbstfreigabe von der
 * einreichenden Person selbst.
 *
 * GitHub-Abfragen (Rate-Limit, Plan 4.4.1): Die Fakten zu gemergten Pull Requests (Autor, Merge, Bewertungen)
 * ändern sich nach dem Merge praktisch nicht mehr. Sie können in einem Cache (approval-cache.json) zwischen den
 * Läufen liegen; die Regeln oben werden trotzdem bei jedem Lauf neu angewendet, gegen die aktuelle reviewers.json.
 */

/** Fester Text, mit dem eine Prüferin Befunde der Inhaltsprüfung als Fehlalarm freigibt. */
export const SCAN_OVERRIDE_RE = /erkennung\s+geprüft/i;

/** Version des Cache-Formats; bei inhaltlichen Änderungen erhöhen (alte Caches werden dann verworfen). */
export const APPROVAL_CACHE_VERSION = 1;

export class ApprovalError extends Error {}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function checkDate(value, where) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string' || !DATE_RE.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`)) ||
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) {
    throw new ApprovalError(`reviewers.json: ${where} muss ein Datum JJJJ-MM-TT sein (ist ${JSON.stringify(value)})`);
  }
  return value;
}

function window(info, where) {
  const since = checkDate(info.since, `${where}.since`);
  const until = checkDate(info.until, `${where}.until`);
  if (since && until && until < since) throw new ApprovalError(`reviewers.json: ${where}: until liegt vor since`);
  return { since, until };
}

/**
 * Liegt der Zeitpunkt (ISO-Zeitstempel) im Fenster? Ohne since/until immer. Fehlt der Zeitstempel, zählt ein
 * befristeter Eintrag nicht (lieber ablehnen als eine Frist übersehen).
 */
export function withinWindow({ since, until }, timestamp) {
  if (!since && !until) return true;
  if (typeof timestamp !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(timestamp)) return false;
  const day = new Date(timestamp).toISOString().slice(0, 10); // UTC-Tag
  return (!since || day >= since) && (!until || day <= until);
}

/**
 * Prüft reviewers.json und liefert eine bereinigte Fassung.
 * `reviewers`: Strings (unbefristet) oder { login, since?, until? }. Dieselbe Person darf mehrfach stehen
 * (mehrere Zeiträume). `selfApproval`: { <login>: { reason?, since?, until? } }.
 * @returns {{ reviewers: string[], windows: Record<string, Array<{since?:string, until?:string}>>, selfApproval: Record<string, {reason?:string, since?:string, until?:string}> }}
 */
export function parseReviewers(json) {
  if (!json || !Array.isArray(json.reviewers)) throw new ApprovalError('reviewers.json: "reviewers" fehlt');
  const windows = {};
  json.reviewers.forEach((r, i) => {
    let login;
    let w = {};
    if (typeof r === 'string') {
      login = r;
    } else if (r && typeof r === 'object') {
      if (typeof r.login !== 'string' || !r.login.trim()) throw new ApprovalError(`reviewers.json: reviewers[${i}] ohne "login"`);
      login = r.login;
      w = window(r, `reviewers[${i}]`);
    } else {
      return;
    }
    login = login.trim().toLowerCase();
    if (!login) return;
    (windows[login] ??= []).push(w);
  });
  const selfApproval = {};
  for (const [login, info] of Object.entries(json.selfApproval ?? {})) {
    if (typeof login !== 'string' || !login.trim()) continue;
    const i = info && typeof info === 'object' ? info : {};
    selfApproval[login.trim().toLowerCase()] = { ...i, ...window(i, `selfApproval.${login}`) };
  }
  return { reviewers: Object.keys(windows), windows, selfApproval };
}

/** Darf `login` zum Zeitpunkt `timestamp` freigeben? */
export function isReviewerAt(reviewers, login, timestamp) {
  return (reviewers.windows?.[login] ?? (reviewers.reviewers.includes(login) ? [{}] : [])).some((w) => withinWindow(w, timestamp));
}

/** Gilt die Selbstfreigabe-Ausnahme für `login` zum Zeitpunkt `timestamp`? */
export function selfApprovalAt(reviewers, login, timestamp) {
  const info = reviewers.selfApproval[login];
  return Boolean(info) && withinWindow(info, timestamp);
}

/**
 * Kleiner GitHub-Client (nur lesend). `get(path)` liefert JSON; `get(path, { all: true })` folgt bei Listen dem
 * Link-Header über alle Seiten. `get.count` zählt die Anfragen.
 * @param {{ token?:string, fetch?:typeof fetch, apiUrl?:string }} o
 */
export function githubClient({ token, fetch: fetchImpl = globalThis.fetch, apiUrl = 'https://api.github.com' } = {}) {
  const headers = {
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    ...(token ? { authorization: `Bearer ${token}` } : {})
  };
  async function request(url, label) {
    get.count++;
    const res = await fetchImpl(url, { headers });
    if (!res.ok) {
      const remaining = res.headers?.get?.('x-ratelimit-remaining');
      if ((res.status === 403 || res.status === 429) && remaining === '0') {
        const reset = Number(res.headers.get('x-ratelimit-reset'));
        const at = Number.isFinite(reset) && reset > 0 ? new Date(reset * 1000).toISOString() : 'unbekannt';
        throw new ApprovalError(`GitHub-API-Limit erreicht (${label}), wieder frei ab ${at}. Später erneut starten.`);
      }
      throw new ApprovalError(`GitHub-API ${res.status} für ${label}`);
    }
    return res;
  }
  async function get(path, { all = false } = {}) {
    const res = await request(`${apiUrl}${path}`, path);
    let body = await res.json();
    if (!all) return body;
    if (!Array.isArray(body)) throw new ApprovalError(`GitHub-API: Liste erwartet für ${path}`);
    let next = nextLink(res.headers?.get?.('link'));
    for (let page = 2; next; page++) {
      if (page > 100) throw new ApprovalError(`GitHub-API: zu viele Seiten für ${path}`);
      if (!next.startsWith(`${apiUrl}/`)) throw new ApprovalError(`GitHub-API: fremder Folgelink für ${path}`);
      const r = await request(next, `${path} (Seite ${page})`);
      const more = await r.json();
      if (!Array.isArray(more)) throw new ApprovalError(`GitHub-API: Liste erwartet für ${path}`);
      body = body.concat(more);
      next = nextLink(r.headers?.get?.('link'));
    }
    return body;
  }
  get.count = 0;
  return get;
}

/** URL mit rel="next" aus einem Link-Header. */
export function nextLink(header) {
  if (!header) return null;
  for (const part of String(header).split(',')) {
    const m = /<([^>]+)>\s*;\s*rel="?next"?/.exec(part);
    if (m) return m[1];
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Cache der GitHub-Fakten

const SHA_RE = /^[0-9a-f]{40}$/;
const str = (v) => (typeof v === 'string' ? v : null);

/** Bewertung auf die nötigen Felder kürzen. */
function slimReview(r) {
  return {
    login: String(r.user?.login ?? r.login ?? '').toLowerCase(),
    state: String(r.state ?? ''),
    commit_id: str(r.commit_id),
    submitted_at: str(r.submitted_at),
    body: typeof r.body === 'string' ? r.body : '' // ungekürzt: der Prüfvermerk kann irgendwo im Text stehen
  };
}

function validPrFacts(n, p) {
  return (
    p && typeof p === 'object' && p.number === n && typeof p.author === 'string' && typeof p.merged_at === 'string' &&
    (p.head_sha === null || SHA_RE.test(String(p.head_sha))) && (p.merged_by === undefined || p.merged_by === null || typeof p.merged_by === 'string') &&
    Array.isArray(p.reviews) &&
    p.reviews.every((r) => r && typeof r.login === 'string' && typeof r.state === 'string' && (r.commit_id === null || typeof r.commit_id === 'string') &&
      (r.submitted_at === null || typeof r.submitted_at === 'string') && typeof r.body === 'string')
  );
}

/**
 * Liest einen Cache (JSON-Objekt oder null). Passt Version, Repo oder Zweig nicht, oder ist ein Eintrag
 * unvollständig, wird er verworfen (der Lauf fragt dann GitHub).
 * @returns {{ commits: Map<string, number>, prs: Map<number, object>, dropped: number }}
 */
export function loadApprovalCache(json, { repo, branch = 'main' }) {
  const cache = { commits: new Map(), prs: new Map(), dropped: 0 };
  if (!json || typeof json !== 'object') return cache;
  if (json.version !== APPROVAL_CACHE_VERSION || json.repo !== repo || json.branch !== branch) {
    cache.dropped = -1;
    return cache;
  }
  for (const [k, p] of Object.entries(json.prs ?? {})) {
    const n = Number(k);
    if (Number.isInteger(n) && n > 0 && validPrFacts(n, p)) cache.prs.set(n, p);
    else cache.dropped++;
  }
  for (const [sha, n] of Object.entries(json.commits ?? {})) {
    if (SHA_RE.test(sha) && cache.prs.has(n)) cache.commits.set(sha, n);
    else cache.dropped++;
  }
  return cache;
}

/** Cache als JSON-Objekt, nur mit den Einträgen, die dieser Lauf gebraucht hat (wächst nicht endlos). */
export function serializeApprovalCache(cache, { repo, branch = 'main', used }) {
  const commits = {};
  const prs = {};
  for (const sha of [...(used ?? cache.commits.keys())].sort()) {
    const n = cache.commits.get(sha);
    if (n === undefined || !cache.prs.has(n)) continue;
    commits[sha] = n;
    prs[n] = cache.prs.get(n);
  }
  return { version: APPROVAL_CACHE_VERSION, repo, branch, commits, prs };
}

// ---------------------------------------------------------------------------------------------------------------

/**
 * @param {object} o
 * @param {string} o.repo                      "owner/name"
 * @param {string} [o.branch='main']
 * @param {Record<string,string>} o.lastCommitByFile  Datei → SHA des letzten Commits, der sie geändert hat (aus git log)
 * @param {ReturnType<typeof parseReviewers>} o.reviewers
 * @param {(path:string, o?:{all?:boolean})=>Promise<any>} o.get  githubClient()
 * @param {ReturnType<typeof loadApprovalCache>} [o.cache]  wird um neue Fakten ergänzt
 * @returns {Promise<{approved:Array<{file:string, pr:number, author:string, by:string, mode:'review'|'self', scanOverride:boolean}>, rejected:Array<{file:string, reason:string, pr?:number}>, stats:{fromCache:number, fetched:number, usedCommits:string[]}}>}
 */
export async function checkApprovals({ repo, branch = 'main', lastCommitByFile, reviewers, get, cache = loadApprovalCache(null, { repo, branch }) }) {
  if (!/^[A-Za-z0-9-]+\/(?!\.\.?$)[A-Za-z0-9_.-]+$/.test(repo)) throw new ApprovalError(`Ungültiges Repo: ${repo}`);
  const entries = Object.entries(lastCommitByFile).sort(([a], [b]) => a.localeCompare(b));
  const shas = [...new Set(entries.map(([, s]) => s).filter((s) => SHA_RE.test(s)))];
  const stats = { fromCache: 0, fetched: 0, usedCommits: [] };

  // 1. Commit → gemergter Pull Request. Erst Cache, dann die Liste der geschlossenen Pull Requests (seitenweise,
  //    neueste zuerst, nur bis alle fehlenden gefunden sind; trifft Kopf- und Squash-Commits), zuletzt je Commit.
  const prByCommit = new Map();
  const listItems = new Map(); // Nummer → Eintrag aus einer Liste (ohne merged_by)
  const missing = new Set();
  for (const sha of shas) {
    if (cache.commits.has(sha)) prByCommit.set(sha, cache.commits.get(sha));
    else missing.add(sha);
  }
  const isMerged = (p) => p && p.merged_at && p.base?.ref === branch;
  const pickLatest = (list) => [...list].sort((a, b) => String(b.merged_at).localeCompare(String(a.merged_at)))[0];

  if (missing.size) {
    const found = new Map(); // sha → [PR]
    let page = 1;
    while (missing.size > [...found.keys()].length) {
      const list = await get(`/repos/${repo}/pulls?state=closed&base=${encodeURIComponent(branch)}&sort=created&direction=desc&per_page=100&page=${page}`);
      if (!Array.isArray(list)) throw new ApprovalError('GitHub-API: Liste der Pull Requests erwartet');
      for (const p of list.filter(isMerged)) {
        for (const s of [p.head?.sha, p.merge_commit_sha]) {
          if (missing.has(s)) {
            if (!found.has(s)) found.set(s, []);
            found.get(s).push(p);
          }
        }
      }
      if (list.length < 100) break;
      page++;
      if (page > 100) break;
    }
    for (const [s, list] of found) {
      const p = pickLatest(list);
      prByCommit.set(s, p.number);
      listItems.set(p.number, p);
      missing.delete(s);
    }
    for (const s of missing) {
      const list = (await get(`/repos/${repo}/commits/${s}/pulls?per_page=100`, { all: true })).filter(isMerged);
      if (!list.length) continue;
      const p = pickLatest(list);
      prByCommit.set(s, p.number);
      if (!listItems.has(p.number)) listItems.set(p.number, p);
    }
  }

  // 2. Fakten je Pull Request (Cache oder GitHub); merged_by wird nur bei Bedarf (Selbstfreigabe) nachgeladen
  const memo = new Map();
  const facts = (n) => {
    if (!memo.has(n)) memo.set(n, loadFacts(n));
    return memo.get(n);
  };
  const loadFacts = async (n) => {
    if (cache.prs.has(n)) {
      stats.fromCache++;
      return cache.prs.get(n);
    }
    let item = listItems.get(n);
    if (!item?.user || !item?.head) item = await get(`/repos/${repo}/pulls/${n}`);
    if (!isMerged(item)) return null;
    const reviews = await get(`/repos/${repo}/pulls/${n}/reviews?per_page=100`, { all: true });
    const f = {
      number: n,
      author: String(item.user?.login ?? '').toLowerCase(),
      merged_at: String(item.merged_at),
      ...(item.merged_by !== undefined ? { merged_by: item.merged_by?.login ? String(item.merged_by.login).toLowerCase() : null } : {}),
      head_sha: SHA_RE.test(String(item.head?.sha)) ? item.head.sha : null,
      reviews: (Array.isArray(reviews) ? reviews : []).map(slimReview)
    };
    stats.fetched++;
    cache.prs.set(n, f);
    return f;
  };
  const mergedBy = async (f) => {
    if (f.merged_by === undefined) {
      const pr = await get(`/repos/${repo}/pulls/${f.number}`);
      f.merged_by = pr.merged_by?.login ? String(pr.merged_by.login).toLowerCase() : null;
    }
    return f.merged_by;
  };

  const approved = [];
  const rejected = [];
  for (const [file, sha] of entries) {
    if (!SHA_RE.test(sha)) {
      rejected.push({ file, reason: 'kein Commit gefunden' });
      continue;
    }
    const n = prByCommit.get(sha);
    const f = n === undefined ? null : await facts(n);
    if (!f) {
      rejected.push({ file, reason: 'nicht über einen gemergten Pull Request hinzugekommen (direkt gepusht?)' });
      continue;
    }
    cache.commits.set(sha, n);
    stats.usedCommits.push(sha);
    const { author } = f;

    // Letzte maßgebliche Bewertung je Person (Kommentare zählen nicht)
    const latest = new Map();
    for (const r of f.reviews) {
      if (!['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(r.state)) continue;
      latest.set(r.login, r);
    }
    const approver = [...latest.entries()].find(
      ([login, r]) => r.state === 'APPROVED' && login !== author && r.commit_id === f.head_sha && isReviewerAt(reviewers, login, r.submitted_at)
    );
    const blocked = [...latest.values()].some((r) => r.state === 'CHANGES_REQUESTED');

    const selfAllowed = !blocked && !approver && selfApprovalAt(reviewers, author, f.merged_at);
    const self = selfAllowed && (await mergedBy(f)) === author;
    // Prüfvermerk „Erkennung geprüft“: jede Bewertung (auch Kommentar-Bewertung), für den letzten Stand
    const scanOverride = f.reviews.some((r) => {
      const allowed = (r.login !== author && isReviewerAt(reviewers, r.login, r.submitted_at)) || (self && r.login === author);
      return allowed && r.commit_id === f.head_sha && SCAN_OVERRIDE_RE.test(r.body);
    });

    if (approver && !blocked) {
      approved.push({ file, pr: n, author, by: approver[0], mode: 'review', scanOverride });
    } else if (self) {
      approved.push({ file, pr: n, author, by: author, mode: 'self', scanOverride });
    } else {
      const expired = !blocked && reviewers.selfApproval[author] && !selfApprovalAt(reviewers, author, f.merged_at);
      rejected.push({
        file,
        pr: n,
        reason: blocked
          ? 'Änderungen angefordert'
          : expired
            ? 'Selbstfreigabe galt zum Zeitpunkt des Merges nicht (since/until in reviewers.json); Freigabe durch eine zweite Person nötig'
            : 'keine Freigabe durch eine zweite prüfende Person (für den letzten Stand des Pull Requests)'
      });
    }
  }
  return { approved, rejected, stats };
}
