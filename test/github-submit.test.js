import { describe, expect, it, vi } from 'vitest';
import {
  branchName,
  bytesToBase64,
  githubDetail,
  parseToken,
  pullRequestTitle,
  RETRY_DELAYS_MS,
  submitPhotos,
  SubmitError,
  TOKEN_EXPIRED_DE,
  UPLOAD_CONCURRENCY
} from '../packages/redact/github.js';

const TOKEN = 'github_pat_' + 'A'.repeat(40);
const REPO = 'ff-rollhofen/fotos-quelle';
const NOW = new Date('2026-12-06T14:15:30Z');

/** Falsche GitHub-API (Git-Data-API), protokolliert alle Aufrufe. existing: Dateinamen, die schon im Repo liegen. */
function fakeGitHub({ existing = [], status = {}, flaky = {}, publisher = { license: 'CC0-1.0' }, existingBranch = false, priorPull = null, lostPullResponse = false } = {}) {
  const calls = [];
  let currentPull = priorPull;
  let branchExists = existingBranch;
  let blobs = 0;
  let active = 0;
  const fetch = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const path = url.replace(`https://api.github.com/repos/${REPO}`, '');
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method, path, body, auth: init.headers?.authorization });
    const reply = (code, data) => ({ status: code, ok: code >= 200 && code < 300, json: async () => data });
    const key = `${method} ${path.split('?')[0].split('/').slice(0, 3).join('/')}`;
    if (status[key]) return reply(status[key], { message: 'nope' });
    if (flaky[key]?.length) return reply(flaky[key].shift(), { message: 'Validation Failed', errors: [{ resource: 'Blob', code: 'custom', message: 'busy' }] });
    if (method === 'GET' && path === '') return reply(200, { default_branch: 'main' });
    if (method === 'GET' && path === '/git/ref/heads/main') return reply(200, { object: { sha: 'b'.repeat(40) } });
    if (method === 'GET' && path.startsWith('/pulls?')) {
      const query = new URLSearchParams(path.split('?')[1]);
      return reply(200, currentPull && query.get('head') === `${REPO.split('/')[0]}:${currentPull.head.ref}` ? [currentPull] : []);
    }
    if (method === 'GET' && path.startsWith('/pulls/12/files?')) return reply(200, currentPull?.files ?? []);
    if (method === 'GET' && path.startsWith('/git/ref/heads/foto%2F')) return branchExists ? reply(200, { object: { sha: 'c'.repeat(40) } }) : reply(404, { message: 'Not Found' });
    if (method === 'GET' && path === `/git/commits/${'b'.repeat(40)}`) return reply(200, { tree: { sha: 't'.repeat(40) } });
    if (method === 'GET' && path === `/git/trees/${'t'.repeat(40)}?recursive=1`) {
      return reply(200, { tree: [{ path: 'README.md' }, ...existing.map((n) => ({ path: `photos/fire_hydrant/${n}` }))] });
    }
    if (method === 'POST' && path === '/git/blobs') {
      active++;
      fetch.maxActive = Math.max(fetch.maxActive, active);
      await new Promise((r) => setTimeout(r, 1));
      active--;
      return reply(201, { sha: `blob${++blobs}` });
    }
    if (method === 'GET' && path === '/contents/publisher.json?ref=main') {
      if (!publisher) return reply(404, { message: 'Not Found' });
      return reply(200, { content: Buffer.from(JSON.stringify(publisher)).toString('base64').replace(/(.{60})/g, '$1\n') });
    }
    if (method === 'POST' && path === '/git/trees') return reply(201, { sha: 'n'.repeat(40) });
    if (method === 'POST' && path === '/git/commits') return reply(201, { sha: 'c'.repeat(40) });
    if (method === 'POST' && path === '/git/refs') { branchExists = true; return reply(201, {}); }
    if (method === 'POST' && path === '/pulls') {
      const paths = [...body.body.matchAll(/^- \`(photos\/[^\`]+)\`$/gm)].map(([, filename]) => ({ filename }));
      currentPull = { ...body, number: 12, html_url: `https://github.com/${REPO}/pull/12`, state: 'open', merged_at: null, head: { ref: body.head }, files: paths };
      return lostPullResponse ? reply(503, { message: 'connection lost' }) : reply(201, currentPull);
    }
    throw new Error(`unerwartet: ${method} ${path}`);
  };
  fetch.calls = calls;
  fetch.maxActive = 0;
  return fetch;
}

const photo = (kind, name) => ({ kind, name, bytes: new Uint8Array([0xff, 0xd8, 1, 2, 3]) });

describe('Hilfen', () => {
  it('parseToken nimmt Fine-grained- und klassische Tokens', () => {
    expect(parseToken(`  ${TOKEN} `)).toBe(TOKEN);
    expect(parseToken('ghp_' + 'a'.repeat(36))).toBeTruthy();
    for (const bad of ['', 'abc', 'github_pat_kurz', `${TOKEN} x`, null]) expect(parseToken(bad)).toBeNull();
  });
  it('bytesToBase64', () => {
    expect(bytesToBase64(new Uint8Array([0, 255, 16]))).toBe('AP8Q');
    const big = new Uint8Array(100000).fill(65);
    expect(atob(bytesToBase64(big)).length).toBe(100000);
  });
  it('Titel und Zweigname', () => {
    expect(pullRequestTitle([photo('fire_station', 'a.jpg'), photo('fire_hydrant', 'b.jpg'), photo('fire_hydrant', 'c.jpg')])).toBe('Fotos: 2 × Hydrant, 1 × Feuerwache');
    expect(pullRequestTitle([photo('defibrillator', 'a.jpg')])).toBe('Foto: 1 × Defibrillator');
    expect(branchName(NOW, () => 0.5)).toBe('foto/20261206-141530-8000');
  });
});

describe('submitPhotos', () => {
  it('lädt alle Dateien hoch, ein Commit im Ordner der Art, neuer Zweig, Pull Request', async () => {
    const fetch = fakeGitHub();
    const r = await submitPhotos({ rightsConfirmed: true, via: 'die Hydrantenjäger-App', token: TOKEN, repo: REPO, now: NOW, fetch, files: [photo('fire_hydrant', 'fire_hydrant-x.jpg'), photo('suction_point', 'suction_point-y.jpg')] });
    expect(r).toMatchObject({ number: 12, url: `https://github.com/${REPO}/pull/12`, added: ['fire_hydrant-x.jpg', 'suction_point-y.jpg'], existing: [] });
    const blobs = fetch.calls.filter((c) => c.path === '/git/blobs');
    expect(blobs.every((c) => c.body.encoding === 'base64' && c.body.content === bytesToBase64(photo('x', 'y').bytes))).toBe(true);
    const tree = fetch.calls.find((c) => c.method === 'POST' && c.path === '/git/trees').body;
    expect(tree.base_tree).toBe('t'.repeat(40));
    expect(tree.tree.map((t) => t.path).sort()).toEqual(['photos/fire_hydrant/fire_hydrant-x.jpg', 'photos/suction_point/suction_point-y.jpg']);
    expect(tree.tree.every((t) => t.mode === '100644' && t.type === 'blob' && /^blob\d$/.test(t.sha))).toBe(true);
    expect(fetch.calls.find((c) => c.path === '/git/commits').body).toMatchObject({ parents: ['b'.repeat(40)], tree: 'n'.repeat(40) });
    expect(fetch.calls.find((c) => c.path === '/git/refs').body).toEqual({ ref: `refs/heads/${r.branch}`, sha: 'c'.repeat(40) });
    const pr = fetch.calls.find((c) => c.path === '/pulls').body;
    expect(pr).toMatchObject({ head: r.branch, base: 'main', title: 'Fotos: 1 × Hydrant, 1 × Ansaugpunkt' });
    expect(pr.body).toContain('Eingereicht über die Hydrantenjäger-App');
    expect(fetch.calls.every((c) => c.auth === `Bearer ${TOKEN}`)).toBe(true);
  });



  it('uses the request id as a stable branch and resumes a branch created before interruption', async () => {
    const requestId = 'a'.repeat(32);
    const fetch = fakeGitHub();
    const beforeUpload = vi.fn(async () => {});
    const first = await submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, requestId, fetch, beforeUpload, files: [photo('fire_hydrant', 'hydrant-a.jpg')] });
    expect(first.branch).toBe(`foto/${requestId}`);
    expect(fetch.calls.filter((call) => call.path === '/git/blobs')).toHaveLength(1);

    const second = await submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, requestId, fetch, beforeUpload, files: [photo('fire_hydrant', 'hydrant-a.jpg')] });
    expect(second).toMatchObject({ number: 12, resumed: true, state: 'open' });
    expect(beforeUpload).toHaveBeenCalledTimes(1);
    expect(fetch.calls.filter((call) => call.path === '/git/blobs')).toHaveLength(1);
    expect(fetch.calls.filter((call) => call.path === '/pulls' && call.method === 'POST')).toHaveLength(1);
  });

  it('keeps the original existing and added file partition when resuming a mixed submission', async () => {
    const requestId = 'd'.repeat(32);
    const fetch = fakeGitHub({ existing: ['already.jpg'] });
    const files = [photo('fire_hydrant', 'already.jpg'), photo('fire_hydrant', 'new.jpg')];

    const first = await submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, requestId, fetch, files });
    expect(first).toMatchObject({ added: ['new.jpg'], existing: ['already.jpg'] });

    const resumed = await submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, requestId, fetch, files });
    expect(resumed).toMatchObject({ added: ['new.jpg'], existing: ['already.jpg'], resumed: true });
    expect(fetch.calls.filter((call) => call.path.startsWith('/pulls/12/files?')).map((call) => call.path)).toEqual([
      '/pulls/12/files?per_page=100&page=1'
    ]);
  });

  it('recovers the PR when its create response was lost', async () => {
    const requestId = 'b'.repeat(32);
    const fetch = fakeGitHub({ lostPullResponse: true });
    const result = await submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, requestId, fetch, files: [photo('fire_hydrant', 'hydrant-b.jpg')] });
    expect(result).toMatchObject({ number: 12, resumed: true, state: 'open' });
    expect(fetch.calls.filter((call) => call.path === '/pulls' && call.method === 'POST')).toHaveLength(1);
    expect(fetch.calls.filter((call) => call.path.startsWith('/pulls?'))).toHaveLength(2);
  });

  it('reuses an existing branch when a previous run stopped before creating the PR', async () => {
    const requestId = 'c'.repeat(32);
    const fetch = fakeGitHub({ existingBranch: true });
    const result = await submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, requestId, fetch, files: [photo('fire_hydrant', 'hydrant-c.jpg')] });
    expect(result.number).toBe(12);
    expect(fetch.calls.some((call) => call.path === '/git/blobs')).toBe(false);
    expect(fetch.calls.some((call) => call.path === '/git/commits')).toBe(false);
  });

  it('rejects malformed request ids before any GitHub call', async () => {
    const fetch = fakeGitHub();
    await expect(submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, requestId: '../branch', fetch, files: [photo('fire_hydrant', 'hydrant-d.jpg')] })).rejects.toThrow(/Auftrags-ID/);
    expect(fetch.calls).toEqual([]);
  });

  it('lädt 25 Fotos parallel hoch, aber höchstens UPLOAD_CONCURRENCY gleichzeitig, und ordnet die Blobs richtig zu', async () => {
    const fetch = fakeGitHub();
    const files = Array.from({ length: 25 }, (_, i) => photo('fire_hydrant', `h${i}.jpg`));
    const progress = [];
    const r = await submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, fetch, files, progress: (m) => progress.push(m) });
    expect(r.added).toHaveLength(25);
    expect(fetch.maxActive).toBeGreaterThan(1);
    expect(fetch.maxActive).toBeLessThanOrEqual(UPLOAD_CONCURRENCY);
    expect(fetch.calls.filter((c) => c.path === '/git/commits')).toHaveLength(1);
    const tree = fetch.calls.find((c) => c.method === 'POST' && c.path === '/git/trees').body.tree;
    expect(new Set(tree.map((t) => t.sha)).size).toBe(25);
    expect(progress).toContain('Lade Fotos hoch: 25 von 25 …');
  });

  it('schon vorhandene Fotos werden ausgelassen; sind es alle, entsteht gar kein Zweig', async () => {
    const some = await submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, fetch: fakeGitHub({ existing: ['a.jpg'] }), files: [photo('fire_hydrant', 'a.jpg'), photo('fire_hydrant', 'b.jpg')] });
    expect(some).toMatchObject({ added: ['b.jpg'], existing: ['a.jpg'] });

    const fetch = fakeGitHub({ existing: ['a.jpg'] });
    await expect(submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, fetch, files: [photo('fire_hydrant', 'a.jpg')] })).rejects.toThrow(/schon im Repo/);
    expect(fetch.calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('scheitert das Hochladen, bleibt kein Zweig zurück', async () => {
    const fetch = fakeGitHub({ status: { 'POST /git/blobs': 403 } });
    await expect(submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, fetch, files: [photo('fire_hydrant', 'a.jpg')] })).rejects.toThrow(/Kein Zugriff/);
    expect(fetch.calls.some((c) => c.path === '/git/refs')).toBe(false);
  });

  it('verständliche Fehler bei falschem Token oder fehlendem Zugriff', async () => {
    await expect(submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, fetch: fakeGitHub({ status: { 'GET ': 401 } }), files: [photo('fire_hydrant', 'a.jpg')] })).rejects.toThrow(/Token gilt nicht mehr.*Regenerate token/);
    await expect(submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, fetch: fakeGitHub({ status: { 'GET /git/ref': 403 } }), files: [photo('fire_hydrant', 'a.jpg')] })).rejects.toThrow(/Kein Zugriff/);
  });

  it('abgelaufener Token: deutsche Hilfe zum Erneuern, Fehler markiert (Zugang aufklappen)', async () => {
    const err = await submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, fetch: fakeGitHub({ status: { 'GET ': 401 } }), files: [photo('fire_hydrant', 'a.jpg')] }).catch((e) => e);
    expect(err).toBeInstanceOf(SubmitError);
    expect(err.message).toBe(TOKEN_EXPIRED_DE);
    expect(err.message).not.toMatch(/Bad credentials|401/);
    expect(err.tokenInvalid).toBe(true);
    const forbidden = await submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, fetch: fakeGitHub({ status: { 'GET /git/ref': 403 } }), files: [photo('fire_hydrant', 'a.jpg')] }).catch((e) => e);
    expect(forbidden.tokenInvalid).toBe(false);
  });

  it('ohne Rechtebestätigung kein Einreichen, nicht einmal ein Abruf', async () => {
    const fetch = fakeGitHub();
    for (const rightsConfirmed of [undefined, false, 'ja']) {
      await expect(submitPhotos({ rightsConfirmed, token: TOKEN, repo: REPO, fetch, files: [photo('fire_hydrant', 'a.jpg')] })).rejects.toThrow(/selbst aufgenommen/);
    }
    expect(fetch.calls).toEqual([]);
  });

  it('Rechtevermerk mit Lizenz aus publisher.json steht im Pull Request', async () => {
    const fetch = fakeGitHub();
    await submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, fetch, files: [photo('fire_hydrant', 'a.jpg')] });
    const body = fetch.calls.find((c) => c.path === '/pulls').body.body;
    expect(body).toMatch(/\*\*Rechte:\*\* Die einreichende Person hat bestätigt, die Fotos selbst aufgenommen zu haben/);
    expect(body).toMatch(/`CC0-1.0` laut publisher.json/);

    const noFile = fakeGitHub({ publisher: null });
    await submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, fetch: noFile, files: [photo('fire_hydrant', 'a.jpg')] });
    expect(noFile.calls.find((c) => c.path === '/pulls').body.body).toMatch(/Lizenz des Verzeichnisses frei \(siehe publisher.json\)/);

    const odd = fakeGitHub({ publisher: { license: 'CC0 `rm -rf`' } });
    await submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, fetch: odd, files: [photo('fire_hydrant', 'a.jpg')] });
    expect(odd.calls.find((c) => c.path === '/pulls').body.body).toMatch(/siehe publisher.json/);
  });

  it('prüft Eingaben vor jedem Abruf', async () => {
    const fetch = fakeGitHub();
    const files = [photo('fire_hydrant', 'a.jpg')];
    await expect(submitPhotos({ rightsConfirmed: true, token: 'x', repo: REPO, fetch, files })).rejects.toThrow(SubmitError);
    await expect(submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: '../x', fetch, files })).rejects.toThrow(SubmitError);
    await expect(submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, fetch, files: [] })).rejects.toThrow(SubmitError);
    await expect(submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, fetch, files: [photo('Auto/x', 'a.jpg')] })).rejects.toThrow(SubmitError);
    await expect(submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, fetch, files: [photo('fire_hydrant', '../a.jpg')] })).rejects.toThrow(SubmitError);
    expect(fetch.calls).toEqual([]);
  });

  it('wiederholt vorübergehend abgelehnte Uploads (422) und reicht dann ein', async () => {
    const fetch = fakeGitHub({ flaky: { 'POST /git/blobs': [422, 422] } });
    const waits = [];
    const r = await submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, fetch, sleep: async (ms) => waits.push(ms), files: [photo('fire_hydrant', 'a.jpg')] });
    expect(r.number).toBe(12);
    expect(fetch.calls.filter((c) => c.path === '/git/blobs')).toHaveLength(3);
    expect(waits).toEqual(RETRY_DELAYS_MS.slice(0, 2));
  });

  it('gibt nach den Wiederholungen auf und nennt GitHubs Begründung; kein Zweig', async () => {
    const fetch = fakeGitHub({ flaky: { 'POST /git/blobs': Array(10).fill(422) } });
    const err = await submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, fetch, sleep: async () => {}, files: [photo('fire_hydrant', 'a.jpg')] }).catch((e) => e);
    expect(err).toBeInstanceOf(SubmitError);
    expect(err.message).toMatch(/Fehler 422 \(Foto a\.jpg hochladen\)\. GitHub: „Validation Failed – busy“/);
    expect(fetch.calls.filter((c) => c.path === '/git/blobs')).toHaveLength(RETRY_DELAYS_MS.length + 1);
    expect(fetch.calls.some((c) => c.path === '/git/refs')).toBe(false);
  });

  it('fehlende Rechte (403) werden nicht wiederholt', async () => {
    const fetch = fakeGitHub({ status: { 'POST /git/blobs': 403 } });
    let waited = false;
    await expect(
      submitPhotos({ rightsConfirmed: true, token: TOKEN, repo: REPO, fetch, sleep: async () => (waited = true), files: [photo('fire_hydrant', 'a.jpg')] })
    ).rejects.toThrow(/Kein Zugriff/);
    expect(waited).toBe(false);
  });

  it('githubDetail fasst message und errors zusammen', () => {
    expect(githubDetail({ message: 'Validation Failed', errors: [{ resource: 'Tree', field: 'sha', code: 'invalid' }, 'x'] })).toBe('Validation Failed – Tree sha invalid – x');
    expect(githubDetail(null)).toBe('');
  });
});

describe('Abgleich nach Verbindungsabbruch', () => {
  for (const scenario of [{ lostPullResponse: true }, { existingBranch: true }]) {
    it('bestätigt nur tatsächlich enthaltene Bilder bei ' + Object.keys(scenario)[0], async () => {
      const github = fakeGitHub(scenario);
      const fetch = (url, init) => url.includes('/pulls/12/files?')
        ? Response.json([{ filename: 'photos/fire_hydrant/a.jpg', status: 'added' },
          { filename: 'photos/fire_hydrant/b.jpg', status: 'removed' }])
        : github(url, init);
      const result = await submitPhotos({ repo: REPO, token: TOKEN, rightsConfirmed: true, requestId: '4'.repeat(32),
        fetch, files: ['a.jpg', 'b.jpg', 'c.jpg'].map(name => photo('fire_hydrant', name)) });
      expect(result).toMatchObject({ added: ['a.jpg'], existing: ['b.jpg', 'c.jpg'], resumed: true });
      expect(github.calls.filter(call => call.method === 'POST' && call.path === '/pulls')).toHaveLength(1);
    });
  }
  it('holt nach fehlender Dateiliste denselben Auftrag ohne zweiten PR ab', async () => {
    const github = fakeGitHub({ lostPullResponse: true });
    const options = { repo: REPO, token: TOKEN, rightsConfirmed: true, requestId: '7'.repeat(32),
      files: [photo('fire_hydrant', 'd.jpg')] };
    await expect(submitPhotos({ ...options, fetch: (url, init) => url.includes('/pulls/12/files?')
      ? Response.json({}, { status: 403 }) : github(url, init) })).rejects.toThrow();
    expect((await submitPhotos({ ...options, fetch: github })).added).toEqual(['d.jpg']);
    expect(github.calls.filter(call => call.method === 'POST' && call.path === '/pulls')).toHaveLength(1);
  });
});
