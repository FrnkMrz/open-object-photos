import { describe, expect, it } from 'vitest';
import { ApprovalError, checkApprovals, parseReviewers } from '../packages/publish/approvals.js';

const REPO = 'ff-rollhofen/fotos-quelle';
const sha = (c) => c.repeat(40);
const HEAD = sha('e');

/** Falsche GitHub-API: commits → PR-Liste, PR-Nummer → { pr, reviews }. */
function fakeGet({ commits = {}, prs = {} }) {
  const calls = [];
  const get = async (path) => {
    calls.push(path);
    let m;
    if ((m = /^\/repos\/[^/]+\/[^/]+\/commits\/([0-9a-f]{40})\/pulls$/.exec(path))) return commits[m[1]] ?? [];
    if ((m = /^\/repos\/[^/]+\/[^/]+\/pulls\/(\d+)\/reviews/.exec(path))) return prs[m[1]].reviews;
    if ((m = /^\/repos\/[^/]+\/[^/]+\/pulls\/(\d+)$/.exec(path))) return prs[m[1]].pr;
    throw new Error(`unerwartet: ${path}`);
  };
  get.calls = calls;
  return get;
}

const mergedPr = (number, author, mergedBy = author) => ({
  number,
  user: { login: author },
  merged_by: { login: mergedBy },
  head: { sha: HEAD }
});
const listed = (number, merged = true, base = 'main') => ({ number, merged_at: merged ? '2026-12-06T10:00:00Z' : null, base: { ref: base } });
const review = (login, state, commit = HEAD) => ({ user: { login }, state, commit_id: commit });

const reviewers = parseReviewers({ reviewers: ['FrnkMrz', 'Pruefer'], selfApproval: { FrnkMrz: { reason: 'Aufbau' } } });

async function run(prSetup, file = 'photos/fire_hydrant/a.jpg') {
  const get = fakeGet({ commits: { [sha('a')]: [listed(7)] }, prs: { 7: prSetup } });
  return checkApprovals({ repo: REPO, lastCommitByFile: { [file]: sha('a') }, reviewers, get });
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
  it('bei Selbstfreigabe darf die einreichende Person den Vermerk selbst setzen', async () => {
    const r = await run({ pr: mergedPr(7, 'FrnkMrz'), reviews: [withBody('FrnkMrz', 'COMMENTED', 'Erkennung geprüft')] });
    expect(r.approved[0]).toMatchObject({ mode: 'self', scanOverride: true });
  });
});
