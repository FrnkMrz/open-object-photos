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
 * Zusätzlich je Foto: scanOverride (Plan 4.6.3). Eine Bewertung im Pull Request mit dem Text „Erkennung geprüft“,
 * abgegeben für den letzten Stand, erklärt Befunde der Inhaltsprüfung zum Fehlalarm. Zählt nur von einer Person aus
 * `reviewers`, die nicht eingereicht hat, oder bei Selbstfreigabe von der einreichenden Person selbst.
 */

/** Fester Text, mit dem eine Prüferin Befunde der Inhaltsprüfung als Fehlalarm freigibt. */
export const SCAN_OVERRIDE_RE = /erkennung\s+geprüft/i;

export class ApprovalError extends Error {}

/** Prüft reviewers.json und liefert eine bereinigte Fassung. */
export function parseReviewers(json) {
  if (!json || !Array.isArray(json.reviewers)) throw new ApprovalError('reviewers.json: "reviewers" fehlt');
  const reviewers = json.reviewers.filter((r) => typeof r === 'string' && r.trim()).map((r) => r.trim().toLowerCase());
  const selfApproval = {};
  for (const [login, info] of Object.entries(json.selfApproval ?? {})) {
    if (typeof login === 'string' && login.trim()) selfApproval[login.trim().toLowerCase()] = info ?? {};
  }
  return { reviewers, selfApproval };
}

/**
 * Kleiner GitHub-Client (nur lesend).
 * @param {{ token?:string, fetch?:typeof fetch, apiUrl?:string }} o
 */
export function githubClient({ token, fetch: fetchImpl = globalThis.fetch, apiUrl = 'https://api.github.com' } = {}) {
  return async function get(path) {
    const res = await fetchImpl(`${apiUrl}${path}`, {
      headers: {
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        ...(token ? { authorization: `Bearer ${token}` } : {})
      }
    });
    if (!res.ok) throw new ApprovalError(`GitHub-API ${res.status} für ${path}`);
    return res.json();
  };
}

/**
 * @param {object} o
 * @param {string} o.repo                      "owner/name"
 * @param {string} [o.branch='main']
 * @param {Record<string,string>} o.lastCommitByFile  Datei → SHA des letzten Commits, der sie geändert hat (aus git log)
 * @param {{reviewers:string[], selfApproval:Record<string,object>}} o.reviewers  Ergebnis von parseReviewers
 * @param {(path:string)=>Promise<any>} o.get  githubClient()
 * @returns {Promise<{approved:Array<{file:string, pr:number, author:string, by:string, mode:'review'|'self', scanOverride:boolean}>, rejected:Array<{file:string, reason:string, pr?:number}>}>}
 */
export async function checkApprovals({ repo, branch = 'main', lastCommitByFile, reviewers, get }) {
  if (!/^[A-Za-z0-9-]+\/(?!\.\.?$)[A-Za-z0-9_.-]+$/.test(repo)) throw new ApprovalError(`Ungültiges Repo: ${repo}`);
  const prsByCommit = new Map();
  const prDetails = new Map();

  const pullsForCommit = (sha) => {
    if (!prsByCommit.has(sha)) prsByCommit.set(sha, get(`/repos/${repo}/commits/${sha}/pulls`));
    return prsByCommit.get(sha);
  };
  const details = (n) => {
    if (!prDetails.has(n)) {
      prDetails.set(
        n,
        Promise.all([get(`/repos/${repo}/pulls/${n}`), get(`/repos/${repo}/pulls/${n}/reviews?per_page=100`)]).then(([pr, reviews]) => ({ pr, reviews }))
      );
    }
    return prDetails.get(n);
  };

  const approved = [];
  const rejected = [];
  for (const [file, sha] of Object.entries(lastCommitByFile).sort(([a], [b]) => a.localeCompare(b))) {
    if (!/^[0-9a-f]{40}$/.test(sha)) {
      rejected.push({ file, reason: 'kein Commit gefunden' });
      continue;
    }
    const pulls = (await pullsForCommit(sha)).filter((p) => p.merged_at && p.base?.ref === branch);
    if (!pulls.length) {
      rejected.push({ file, reason: 'nicht über einen gemergten Pull Request hinzugekommen (direkt gepusht?)' });
      continue;
    }
    pulls.sort((a, b) => String(b.merged_at).localeCompare(String(a.merged_at)));
    const { pr, reviews } = await details(pulls[0].number);
    const author = String(pr.user?.login ?? '').toLowerCase();
    const mergedBy = String(pr.merged_by?.login ?? '').toLowerCase();

    // Letzte maßgebliche Bewertung je Person (Kommentare zählen nicht)
    const latest = new Map();
    for (const r of reviews) {
      if (!['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(r.state)) continue;
      latest.set(String(r.user?.login ?? '').toLowerCase(), r);
    }
    const approver = [...latest.entries()].find(
      ([login, r]) => r.state === 'APPROVED' && login !== author && reviewers.reviewers.includes(login) && r.commit_id === pr.head?.sha
    );
    const blocked = [...latest.values()].some((r) => r.state === 'CHANGES_REQUESTED');

    const self = !blocked && !approver && Boolean(reviewers.selfApproval[author]) && mergedBy === author;
    // Prüfvermerk „Erkennung geprüft“: jede Bewertung (auch Kommentar-Bewertung), für den letzten Stand
    const scanOverride = reviews.some((r) => {
      const login = String(r.user?.login ?? '').toLowerCase();
      const allowed = (login !== author && reviewers.reviewers.includes(login)) || (self && login === author);
      return allowed && r.commit_id === pr.head?.sha && SCAN_OVERRIDE_RE.test(String(r.body ?? ''));
    });

    if (approver && !blocked) {
      approved.push({ file, pr: pr.number, author, by: approver[0], mode: 'review', scanOverride });
    } else if (self) {
      approved.push({ file, pr: pr.number, author, by: author, mode: 'self', scanOverride });
    } else {
      rejected.push({
        file,
        pr: pr.number,
        reason: blocked
          ? 'Änderungen angefordert'
          : 'keine Freigabe durch eine zweite prüfende Person (für den letzten Stand des Pull Requests)'
      });
    }
  }
  return { approved, rejected };
}
