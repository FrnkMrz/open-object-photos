import { describe, expect, it } from 'vitest';
import {
  ApprovalError,
  checkApprovals,
  githubClient,
  loadApprovalCache,
  nextLink,
  parseReviewers,
  serializeApprovalCache
} from '../packages/publish/approvals.js';

const REPO = 'ff-rollhofen/fotos-quelle';
const sha = (c) => c.repeat(40);
const HEAD = sha('e');

/** Falsche GitHub-API: commits → PR-Liste, PR-Nummer → { pr, reviews }, list = Seiten der PR-Liste. */
function fakeGet({ commits = {}, prs = {}, list = [] }) {
  const calls = [];
  const get = async (path) => {
    calls.push(path);
    let m;
    if ((m = /^\/repos\/[^/]+\/[^/]+\/pulls\?state=closed.*&page=(\d+)$/.exec(path))) return list[Number(m[1]) - 1] ?? [];
    if ((m = /^\/repos\/[^/]+\/[^/]+\/commits\/([0-9a-f]{40})\/pulls(\?.*)?$/.exec(path))) return commits[m[1]] ?? [];
    if ((m = /^\/repos\/[^/]+\/[^/]+\/pulls\/(\d+)\/reviews/.exec(path))) return prs[m[1]].reviews;
    if ((m = /^\/repos\/[^/]+\/[^/]+\/pulls\/(\d+)$/.exec(path))) return prs[m[1]].pr;
    throw new Error(`unerwartet: ${path}`);
  };
  get.calls = calls;
  return get;
}

const MERGED = '2026-12-06T10:00:00Z';
const mergedPr = (number, author, mergedBy = author, mergedAt = MERGED) => ({
  number,
  user: { login: author },
  merged_by: { login: mergedBy },
  merged_at: mergedAt,
  base: { ref: 'main' },
  head: { sha: HEAD }
});
const listed = (number, merged = true, base = 'main') => ({ number, merged_at: merged ? MERGED : null, base: { ref: base } });
const review = (login, state, commit = HEAD, submitted = MERGED) => ({ user: { login }, state, commit_id: commit, submitted_at: submitted });

const reviewers = parseReviewers({ reviewers: ['FrnkMrz', 'Pruefer'], selfApproval: { FrnkMrz: { reason: 'Aufbau' } } });

async function run(prSetup, file = 'photos/fire_hydrant/a.jpg', rv = reviewers) {
  const get = fakeGet({ commits: { [sha('a')]: [{ ...listed(7), merged_at: prSetup.pr.merged_at ?? MERGED }] }, prs: { 7: prSetup } });
  return checkApprovals({ repo: REPO, lastCommitByFile: { [file]: sha('a') }, reviewers: rv, get });
}

describe('parseReviewers', () => {
  it('normalisiert Logins klein', () => {
    expect(reviewers.reviewers).toEqual(['frnkmrz', 'pruefer']);
    expect(Object.keys(reviewers.selfApproval)).toEqual(['frnkmrz']);
  });
  it('lehnt fehlende Liste ab', () => {
    expect(() => parseReviewers({})).toThrow(ApprovalError);
  });
});

describe('checkApprovals', () => {
  it('Freigabe durch zweite Person', async () => {
    const r = await run({ pr: mergedPr(7, 'helfer', 'Pruefer'), reviews: [review('Pruefer', 'APPROVED')] });
    expect(r.rejected).toEqual([]);
    expect(r.approved[0]).toMatchObject({ pr: 7, author: 'helfer', by: 'pruefer', mode: 'review' });
  });

  it('Freigabe für einen älteren Stand zählt nicht', async () => {
    const r = await run({ pr: mergedPr(7, 'helfer', 'Pruefer'), reviews: [review('Pruefer', 'APPROVED', sha('d'))] });
    expect(r.approved).toEqual([]);
    expect(r.rejected[0].reason).toMatch(/zweite prüfende Person/);
  });

  it('Freigabe durch jemanden, der nicht in reviewers steht, zählt nicht', async () => {
    const r = await run({ pr: mergedPr(7, 'helfer', 'helfer'), reviews: [review('Fremder', 'APPROVED')] });
    expect(r.approved).toEqual([]);
  });

  it('eigene Freigabe zählt nicht (außer Ausnahme)', async () => {
    const r = await run({ pr: mergedPr(7, 'Pruefer'), reviews: [review('Pruefer', 'APPROVED')] });
    expect(r.approved).toEqual([]);
  });

  it('spätere Ablehnung blockiert', async () => {
    const r = await run({
      pr: mergedPr(7, 'helfer', 'Pruefer'),
      reviews: [review('Pruefer', 'APPROVED'), review('FrnkMrz', 'CHANGES_REQUESTED')]
    });
    expect(r.approved).toEqual([]);
    expect(r.rejected[0].reason).toMatch(/Änderungen angefordert/);
  });

  it('Ablehnung, danach Freigabe derselben Person zählt', async () => {
    const r = await run({
      pr: mergedPr(7, 'helfer', 'Pruefer'),
      reviews: [review('Pruefer', 'CHANGES_REQUESTED'), review('Pruefer', 'COMMENTED'), review('Pruefer', 'APPROVED')]
    });
    expect(r.approved).toHaveLength(1);
  });

  it('Selbstfreigabe nur für die Ausnahme und nur, wenn selbst gemergt', async () => {
    const self = await run({ pr: mergedPr(7, 'FrnkMrz'), reviews: [] });
    expect(self.approved[0]).toMatchObject({ mode: 'self', by: 'frnkmrz' });

    const mergedByOther = await run({ pr: mergedPr(7, 'FrnkMrz', 'helfer'), reviews: [] });
    expect(mergedByOther.approved).toEqual([]);

    const notListed = await run({ pr: mergedPr(7, 'Pruefer'), reviews: [] });
    expect(notListed.approved).toEqual([]);
  });

  it('direkt gepusht oder nicht gemergt: abgelehnt', async () => {
    const get = fakeGet({ commits: { [sha('b')]: [], [sha('c')]: [listed(8, false)], [sha('f')]: [listed(9, true, 'test')] } });
    const r = await checkApprovals({
      repo: REPO,
      lastCommitByFile: { 'photos/x/b.jpg': sha('b'), 'photos/x/c.jpg': sha('c'), 'photos/x/f.jpg': sha('f'), 'photos/x/g.jpg': '' },
      reviewers,
      get
    });
    expect(r.approved).toEqual([]);
    expect(r.rejected.map((x) => x.reason)).toEqual([
      expect.stringMatching(/direkt gepusht/),
      expect.stringMatching(/direkt gepusht/),
      expect.stringMatching(/direkt gepusht/),
      'kein Commit gefunden'
    ]);
  });

  it('fragt jeden Pull Request nur einmal ab', async () => {
    const get = fakeGet({
      commits: { [sha('a')]: [listed(7)], [sha('b')]: [listed(7)] },
      prs: { 7: { pr: mergedPr(7, 'helfer', 'Pruefer'), reviews: [review('Pruefer', 'APPROVED')] } }
    });
    const r = await checkApprovals({ repo: REPO, lastCommitByFile: { 'p/a.jpg': sha('a'), 'p/b.jpg': sha('b') }, reviewers, get });
    expect(r.approved).toHaveLength(2);
    expect(get.calls.filter((c) => c.includes('/pulls/7'))).toHaveLength(2); // PR + Reviews, je einmal
  });

  it('lehnt ungültigen Repo-Namen ab', async () => {
    await expect(checkApprovals({ repo: '../x', lastCommitByFile: {}, reviewers, get: fakeGet({}) })).rejects.toThrow(ApprovalError);
  });
});

describe('Prüfvermerk „Erkennung geprüft“ (Fehlalarm der Inhaltsprüfung)', () => {
  const withBody = (login, state, body, commit = HEAD) => ({ ...review(login, state, commit), body });

  it('von der Prüferin für den letzten Stand zählt', async () => {
    const r = await run({ pr: mergedPr(7, 'helfer', 'Pruefer'), reviews: [withBody('Pruefer', 'APPROVED', 'Erkennung geprüft: Kappe, kein Gesicht')] });
    expect(r.approved[0].scanOverride).toBe(true);
  });
  it('auch als Kommentar-Bewertung neben der Freigabe', async () => {
    const r = await run({
      pr: mergedPr(7, 'helfer', 'Pruefer'),
      reviews: [review('Pruefer', 'APPROVED'), withBody('Pruefer', 'COMMENTED', 'erkennung  geprüft')]
    });
    expect(r.approved[0].scanOverride).toBe(true);
  });
  it('nicht von der einreichenden Person, nicht für einen älteren Stand, nicht von Fremden', async () => {
    for (const reviews of [
      [review('Pruefer', 'APPROVED'), withBody('helfer', 'COMMENTED', 'Erkennung geprüft')],
      [review('Pruefer', 'APPROVED'), withBody('Pruefer', 'COMMENTED', 'Erkennung geprüft', sha('d'))],
      [review('Pruefer', 'APPROVED'), withBody('fremd', 'COMMENTED', 'Erkennung geprüft')]
    ]) {
      const r = await run({ pr: mergedPr(7, 'helfer', 'Pruefer'), reviews });
      expect(r.approved[0].scanOverride).toBe(false);
    }
  });
  it('Vermerk zählt auch am Ende eines langen Bewertungstexts (auch aus dem Cache)', async () => {
    const body = `${'Lange Begründung. '.repeat(200)}Erkennung geprüft`;
    const cache = loadApprovalCache(null, { repo: REPO });
    const get = fakeGet({ commits: { [sha('a')]: [listed(7)] }, prs: { 7: { pr: mergedPr(7, 'helfer', 'Pruefer'), reviews: [withBody('Pruefer', 'APPROVED', body)] } } });
    const r = await checkApprovals({ repo: REPO, lastCommitByFile: { 'p/a.jpg': sha('a') }, reviewers, get, cache });
    expect(r.approved[0].scanOverride).toBe(true);
    const json = JSON.parse(JSON.stringify(serializeApprovalCache(cache, { repo: REPO, used: r.stats.usedCommits })));
    const again = await checkApprovals({ repo: REPO, lastCommitByFile: { 'p/a.jpg': sha('a') }, reviewers, get: fakeGet({}), cache: loadApprovalCache(json, { repo: REPO }) });
    expect(again.approved[0].scanOverride).toBe(true);
  });
  it('bei Selbstfreigabe darf die einreichende Person den Vermerk selbst setzen', async () => {
    const r = await run({ pr: mergedPr(7, 'FrnkMrz'), reviews: [withBody('FrnkMrz', 'COMMENTED', 'Erkennung geprüft')] });
    expect(r.approved[0]).toMatchObject({ mode: 'self', scanOverride: true });
  });
});

describe('Zeitliche Gültigkeit (since/until)', () => {
  it('bisherige reviewers.json (nur Strings, selfApproval mit since/reason) bleibt gültig', async () => {
    const legacy = parseReviewers({
      reviewers: ['FrnkMrz'],
      selfApproval: { FrnkMrz: { reason: 'Aufbauphase', since: '2026-12-06' } }
    });
    expect(legacy.reviewers).toEqual(['frnkmrz']);
    expect(legacy.selfApproval.frnkmrz).toMatchObject({ reason: 'Aufbauphase', since: '2026-12-06' });
    const r = await run({ pr: mergedPr(7, 'FrnkMrz'), reviews: [] }, undefined, legacy);
    expect(r.approved[0]).toMatchObject({ mode: 'self' });
  });

  it('Einträge mit login/since/until, gemischt mit Strings', () => {
    const r = parseReviewers({ reviewers: ['A', { login: 'B', since: '2026-01-01', until: '2026-12-31' }, { login: 'b', since: '2027-03-01' }] });
    expect(r.reviewers).toEqual(['a', 'b']);
    expect(r.windows.b).toEqual([
      { since: '2026-01-01', until: '2026-12-31' },
      { since: '2027-03-01', until: undefined }
    ]);
  });

  it('ungültige Daten und Einträge werden abgelehnt', () => {
    expect(() => parseReviewers({ reviewers: [{ login: 'x', until: '31.12.2026' }] })).toThrow(/JJJJ-MM-TT/);
    expect(() => parseReviewers({ reviewers: [{ login: 'x', until: '2026-02-30' }] })).toThrow(/JJJJ-MM-TT/);
    expect(() => parseReviewers({ reviewers: [{ since: '2026-01-01' }] })).toThrow(/login/);
    expect(() => parseReviewers({ reviewers: [{ login: 'x', since: '2026-05-01', until: '2026-04-01' }] })).toThrow(/vor since/);
    expect(() => parseReviewers({ reviewers: [], selfApproval: { x: { until: 'bald' } } })).toThrow(/selfApproval\.x\.until/);
  });

  it('abgelaufene Selbstfreigabe: alte Merges bleiben gültig, neue werden abgelehnt', async () => {
    const rv = parseReviewers({ reviewers: [], selfApproval: { FrnkMrz: { since: '2026-12-06', until: '2026-12-31' } } });
    const old = await run({ pr: mergedPr(7, 'FrnkMrz', 'FrnkMrz', '2026-12-31T23:59:00Z'), reviews: [] }, undefined, rv);
    expect(old.approved[0]).toMatchObject({ mode: 'self' });
    const neu = await run({ pr: mergedPr(7, 'FrnkMrz', 'FrnkMrz', '2027-01-01T00:00:01Z'), reviews: [] }, undefined, rv);
    expect(neu.approved).toEqual([]);
    expect(neu.rejected[0].reason).toMatch(/Selbstfreigabe galt zum Zeitpunkt des Merges nicht/);
    const before = await run({ pr: mergedPr(7, 'FrnkMrz', 'FrnkMrz', '2026-12-05T12:00:00Z'), reviews: [] }, undefined, rv);
    expect(before.approved).toEqual([]);
  });

  it('ausgeschiedene Prüferin: alte Freigaben bleiben gültig, neue zählen nicht', async () => {
    const rv = parseReviewers({ reviewers: [{ login: 'Pruefer', since: '2026-12-01', until: '2026-12-31' }] });
    const old = await run({ pr: mergedPr(7, 'helfer', 'Pruefer'), reviews: [review('Pruefer', 'APPROVED', HEAD, '2026-12-31T20:00:00Z')] }, undefined, rv);
    expect(old.approved[0]).toMatchObject({ mode: 'review', by: 'pruefer' });
    const neu = await run({ pr: mergedPr(7, 'helfer', 'Pruefer'), reviews: [review('Pruefer', 'APPROVED', HEAD, '2027-01-02T08:00:00Z')] }, undefined, rv);
    expect(neu.approved).toEqual([]);
    const early = await run({ pr: mergedPr(7, 'helfer', 'Pruefer'), reviews: [review('Pruefer', 'APPROVED', HEAD, '2026-11-30T08:00:00Z')] }, undefined, rv);
    expect(early.approved).toEqual([]);
    const noTime = await run({ pr: mergedPr(7, 'helfer', 'Pruefer'), reviews: [review('Pruefer', 'APPROVED', HEAD, null)] }, undefined, rv);
    expect(noTime.approved).toEqual([]);
  });

  it('Prüfvermerk zählt nur aus der Zeit, in der die Person Prüferin war', async () => {
    const rv = parseReviewers({ reviewers: ['Neu', { login: 'Alt', until: '2026-12-31' }] });
    const reviews = [review('Neu', 'APPROVED', HEAD, '2027-02-01T10:00:00Z'), { ...review('Alt', 'COMMENTED', HEAD, '2027-02-01T09:00:00Z'), body: 'Erkennung geprüft' }];
    const r = await run({ pr: mergedPr(7, 'helfer', 'Neu', '2027-02-01T11:00:00Z'), reviews }, undefined, rv);
    expect(r.approved[0]).toMatchObject({ by: 'neu', scanOverride: false });
  });
});

describe('Cache der GitHub-Fakten', () => {
  const files = { 'photos/x/a.jpg': sha('a'), 'photos/x/b.jpg': sha('b') };
  const setup = () =>
    fakeGet({
      commits: { [sha('a')]: [listed(7)], [sha('b')]: [listed(8)] },
      prs: {
        7: { pr: mergedPr(7, 'helfer', 'Pruefer'), reviews: [review('Pruefer', 'APPROVED')] },
        8: { pr: mergedPr(8, 'FrnkMrz'), reviews: [] }
      }
    });

  it('Kaltstart füllt den Cache, zweiter Lauf fragt GitHub gar nicht', async () => {
    const cache = loadApprovalCache(null, { repo: REPO });
    const first = await checkApprovals({ repo: REPO, lastCommitByFile: files, reviewers, get: setup(), cache });
    expect(first.approved).toHaveLength(2);
    expect(first.stats).toMatchObject({ fromCache: 0, fetched: 2 });

    const json = JSON.parse(JSON.stringify(serializeApprovalCache(cache, { repo: REPO, used: first.stats.usedCommits })));
    const get = fakeGet({});
    const second = await checkApprovals({ repo: REPO, lastCommitByFile: files, reviewers, get, cache: loadApprovalCache(json, { repo: REPO }) });
    expect(get.calls).toEqual([]);
    expect(second.approved).toEqual(first.approved);
    expect(second.stats).toMatchObject({ fromCache: 2, fetched: 0 });
  });

  it('Regeln gelten trotz Cache neu: ohne Ausnahme in reviewers.json wird abgelehnt', async () => {
    const cache = loadApprovalCache(null, { repo: REPO });
    await checkApprovals({ repo: REPO, lastCommitByFile: files, reviewers, get: setup(), cache });
    const get = fakeGet({});
    const strict = parseReviewers({ reviewers: ['Pruefer'] });
    const r = await checkApprovals({ repo: REPO, lastCommitByFile: files, reviewers: strict, get, cache });
    expect(get.calls).toEqual([]);
    expect(r.approved.map((a) => a.pr)).toEqual([7]);
    expect(r.rejected.map((a) => a.pr)).toEqual([8]);
  });

  it('Teilweise Treffer: nur das neue Foto wird nachgeladen', async () => {
    const cache = loadApprovalCache(null, { repo: REPO });
    await checkApprovals({ repo: REPO, lastCommitByFile: { 'photos/x/a.jpg': sha('a') }, reviewers, get: setup(), cache });
    const get = setup();
    const r = await checkApprovals({ repo: REPO, lastCommitByFile: files, reviewers, get, cache });
    expect(r.stats).toMatchObject({ fromCache: 1, fetched: 1 });
    expect(get.calls.some((c) => c.includes('/pulls/7'))).toBe(false);
  });

  it('fremdes Repo, anderer Zweig, alte Version oder kaputte Einträge: verworfen, GitHub wird gefragt', async () => {
    const cache = loadApprovalCache(null, { repo: REPO });
    const first = await checkApprovals({ repo: REPO, lastCommitByFile: files, reviewers, get: setup(), cache });
    const json = JSON.parse(JSON.stringify(serializeApprovalCache(cache, { repo: REPO, used: first.stats.usedCommits })));

    expect(loadApprovalCache({ ...json, repo: 'x/y' }, { repo: REPO }).prs.size).toBe(0);
    expect(loadApprovalCache({ ...json, branch: 'dev' }, { repo: REPO }).prs.size).toBe(0);
    expect(loadApprovalCache({ ...json, version: 0 }, { repo: REPO }).prs.size).toBe(0);

    const broken = JSON.parse(JSON.stringify(json));
    broken.prs[7].reviews = 'gefälscht';
    broken.commits[sha('c')] = 99; // zeigt auf keinen PR
    const loaded = loadApprovalCache(broken, { repo: REPO });
    expect(loaded.dropped).toBe(3); // PR 7, Commit a → 7, Commit c
    expect([...loaded.commits.keys()]).toEqual([sha('b')]);

    const get = setup();
    const r = await checkApprovals({ repo: REPO, lastCommitByFile: files, reviewers, get, cache: loaded });
    expect(r.approved).toHaveLength(2);
    expect(r.stats).toMatchObject({ fromCache: 1, fetched: 1 });
  });

  it('nicht gemergte oder direkt gepushte Commits landen nicht im Cache', async () => {
    const cache = loadApprovalCache(null, { repo: REPO });
    const get = fakeGet({ commits: { [sha('c')]: [listed(9, false)] } });
    const r = await checkApprovals({ repo: REPO, lastCommitByFile: { 'p/c.jpg': sha('c'), 'p/d.jpg': sha('d') }, reviewers, get, cache });
    expect(r.rejected).toHaveLength(2);
    expect(serializeApprovalCache(cache, { repo: REPO, used: r.stats.usedCommits })).toMatchObject({ commits: {}, prs: {} });
  });

  it('Speichern behält nur die Einträge, die der Lauf gebraucht hat', async () => {
    const cache = loadApprovalCache(null, { repo: REPO });
    await checkApprovals({ repo: REPO, lastCommitByFile: files, reviewers, get: setup(), cache });
    const r = await checkApprovals({ repo: REPO, lastCommitByFile: { 'photos/x/a.jpg': sha('a') }, reviewers, get: fakeGet({}), cache });
    const json = serializeApprovalCache(cache, { repo: REPO, used: r.stats.usedCommits });
    expect(Object.keys(json.commits)).toEqual([sha('a')]);
    expect(Object.keys(json.prs)).toEqual(['7']);
  });

  it('API-Fehler beim Nachladen bricht ab (kein stilles Durchwinken)', async () => {
    const get = async () => {
      throw new ApprovalError('GitHub-API 500');
    };
    await expect(checkApprovals({ repo: REPO, lastCommitByFile: files, reviewers, get })).rejects.toThrow(ApprovalError);
  });
});

describe('weniger Abfragen beim Kaltstart', () => {
  const full = (n, headSha, extra = {}) => ({ ...mergedPr(n, 'helfer', 'Pruefer'), head: { sha: headSha }, merge_commit_sha: sha('9'), ...extra });

  it('Kopf-Commit aus der PR-Liste: keine Abfrage je Commit, kein Abruf des PR selbst', async () => {
    const get = fakeGet({
      list: [[full(7, sha('a'))]],
      prs: { 7: { pr: full(7, sha('a')), reviews: [review('Pruefer', 'APPROVED', sha('a'))] } }
    });
    const r = await checkApprovals({ repo: REPO, lastCommitByFile: { 'p/a.jpg': sha('a') }, reviewers, get });
    expect(r.approved).toHaveLength(1);
    expect(get.calls).toHaveLength(2); // Liste + Bewertungen
    expect(get.calls.some((c) => /commits\//.test(c))).toBe(false);
  });

  it('Squash-Merge: Treffer über merge_commit_sha', async () => {
    const pr = { ...full(7, sha('e')), merge_commit_sha: sha('a') };
    const get = fakeGet({ list: [[pr]], prs: { 7: { pr, reviews: [review('Pruefer', 'APPROVED', sha('e'))] } } });
    const r = await checkApprovals({ repo: REPO, lastCommitByFile: { 'p/a.jpg': sha('a') }, reviewers, get });
    expect(r.approved).toHaveLength(1);
  });

  it('blättert über mehr als 100 Pull Requests, bis alle gefunden sind', async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => full(300 - i, `${String(300 - i).padStart(4, '0')}`.repeat(10)));
    const page2 = [full(7, sha('a'))];
    const get = fakeGet({ list: [page1, page2, [full(6, sha('b'))]], prs: { 7: { pr: full(7, sha('a')), reviews: [review('Pruefer', 'APPROVED', sha('a'))] } } });
    const r = await checkApprovals({ repo: REPO, lastCommitByFile: { 'p/a.jpg': sha('a') }, reviewers, get });
    expect(r.approved).toHaveLength(1);
    expect(get.calls.filter((c) => c.includes('state=closed'))).toHaveLength(2); // Seite 3 nicht mehr nötig
  });

  it('Selbstfreigabe lädt merged_by einmal nach und merkt es sich im Cache', async () => {
    const pr = { ...mergedPr(8, 'FrnkMrz'), merge_commit_sha: sha('9'), head: { sha: sha('b') } };
    const { merged_by, ...listItem } = pr; // Listen liefern kein merged_by
    expect(merged_by).toBeTruthy();
    const get = fakeGet({ list: [[listItem]], prs: { 8: { pr, reviews: [] } } });
    const cache = loadApprovalCache(null, { repo: REPO });
    const r = await checkApprovals({ repo: REPO, lastCommitByFile: { 'p/b.jpg': sha('b') }, reviewers, get, cache });
    expect(r.approved[0]).toMatchObject({ mode: 'self' });
    expect(get.calls.filter((c) => /\/pulls\/8$/.test(c))).toHaveLength(1);
    expect(cache.prs.get(8).merged_by).toBe('frnkmrz');
  });
});

describe('githubClient', () => {
  const response = (body, { status = 200, headers = {} } = {}) => ({
    ok: status < 400,
    status,
    headers: { get: (k) => headers[k.toLowerCase()] ?? null },
    json: async () => body
  });

  it('folgt dem Link-Header über alle Seiten und zählt die Abfragen', async () => {
    const pages = {
      'https://api.github.com/x?per_page=100': response([1, 2], { headers: { link: '<https://api.github.com/x?per_page=100&page=2>; rel="next", <…>; rel="last"' } }),
      'https://api.github.com/x?per_page=100&page=2': response([3])
    };
    const get = githubClient({ fetch: async (url) => pages[url] });
    expect(await get('/x?per_page=100', { all: true })).toEqual([1, 2, 3]);
    expect(get.count).toBe(2);
  });

  it('fremden Folgelink nicht abrufen', async () => {
    const get = githubClient({ fetch: async () => response([1], { headers: { link: '<https://evil.example/x>; rel="next"' } }) });
    await expect(get('/x', { all: true })).rejects.toThrow(/fremder Folgelink/);
  });

  it('API-Limit: verständliche Meldung', async () => {
    const get = githubClient({ fetch: async () => response({}, { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' } }) });
    await expect(get('/x')).rejects.toThrow(/API-Limit erreicht.*2027-01-15/);
  });

  it('andere Fehler', async () => {
    const get = githubClient({ fetch: async () => response({}, { status: 404 }) });
    await expect(get('/x')).rejects.toThrow('GitHub-API 404 für /x');
  });

  it('nextLink', () => {
    expect(nextLink(null)).toBe(null);
    expect(nextLink('<a>; rel="prev", <b>; rel="next"')).toBe('b');
  });
});
