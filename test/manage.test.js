import { describe, expect, it } from 'vitest';
import { deletePhotos, listPhotos, photoBytes, photosFromTree, withdrawPhotos } from '../packages/redact/manage.js';

const TOKEN = 'github_pat_' + 'A'.repeat(40);
const REPO = 'ff-rollhofen/fotos-quelle';
const H = 'fire_hydrant-2026-12-06-0b7defc0.jpg';
const S = 'fire_station-2026-12-05-de9c65cf.jpg';

/** Falsche GitHub-API. heads: Folge von Hauptzweig-Ständen (der nächste gilt nach einem abgelehnten PATCH). */
const P1 = 'photos/suction_point/suction_point-2026-12-06-2a734155.jpg';
const P2 = 'photos/fire_hydrant/fire_hydrant-2026-12-07-11112222.jpg';
const PR = (number, ref, fullName = REPO) => ({ number, state: 'open', html_url: `https://github.com/${REPO}/pull/${number}`, head: { ref, repo: { full_name: fullName } } });

function fakeGitHub({ files = [`photos/fire_hydrant/${H}`, `photos/fire_station/${S}`], patch = [200], prs = [], prFiles = {} } = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const path = url.replace(`https://api.github.com/repos/${REPO}`, '');
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method, path, body, accept: init.headers?.accept });
    const reply = (status, data) => ({ status, ok: status < 300, json: async () => data, arrayBuffer: async () => data });
    if (method === 'GET' && path === '') return reply(200, { default_branch: 'main' });
    if (method === 'GET' && /^\/git\/ref\/heads\/[^/]+$/.test(path)) return reply(200, { object: { sha: 'b'.repeat(40) } });
    if (method === 'GET' && path.startsWith('/pulls?')) return reply(200, prs);
    const pf = /^\/pulls\/(\d+)\/files/.exec(path);
    if (method === 'GET' && pf) return reply(200, (prFiles[pf[1]] ?? []).map((f) => ({ filename: f, status: 'added', sha: 'e'.repeat(40) })));
    const pn = /^\/pulls\/(\d+)$/.exec(path);
    if (method === 'GET' && pn) return reply(200, prs.find((p) => p.number === Number(pn[1])) ?? { state: 'closed' });
    if (method === 'PATCH' && pn) return reply(200, {});
    if (method === 'DELETE' && path.startsWith('/git/refs/heads/')) return reply(204, null);
    if (method === 'GET' && path === `/git/commits/${'b'.repeat(40)}`) return reply(200, { tree: { sha: 't'.repeat(40) } });
    if (method === 'GET' && path.startsWith(`/git/trees/${'t'.repeat(40)}`)) {
      return reply(200, {
        tree: [
          { path: 'README.md', type: 'blob', sha: '1'.repeat(40) },
          { path: 'photos', type: 'tree', sha: '2'.repeat(40) },
          { path: 'photos/unknown/x.jpg', type: 'blob', sha: '3'.repeat(40) },
          ...files.map((p, i) => ({ path: p, type: 'blob', sha: String(i + 4).repeat(40), size: 1000 }))
        ]
      });
    }
    if (method === 'GET' && path.startsWith('/git/blobs/')) return reply(200, new Uint8Array([0xff, 0xd8]).buffer);
    if (method === 'POST' && path === '/git/trees') return reply(201, { sha: 'n'.repeat(40) });
    if (method === 'POST' && path === '/git/commits') return reply(201, { sha: 'c'.repeat(40) });
    if (method === 'PATCH' && path.startsWith('/git/refs/heads/')) {
      const s = patch.shift() ?? 200;
      return reply(s, s < 300 ? {} : { message: 'Update is not a fast forward' });
    }
    throw new Error(`unerwartet: ${method} ${path}`);
  };
  fetch.calls = calls;
  return fetch;
}

describe('photosFromTree', () => {
  it('nur Fotos bekannter Arten, neueste zuerst, mit Datum aus dem Namen', () => {
    const list = photosFromTree([
      { path: `photos/fire_station/${S}`, type: 'blob', sha: 'a' },
      { path: `photos/fire_hydrant/${H}`, type: 'blob', sha: 'b' },
      { path: 'photos/fire_hydrant/notiz.txt', type: 'blob', sha: 'c' },
      { path: 'photos/auto/x.jpg', type: 'blob', sha: 'd' },
      { path: 'photos/fire_hydrant', type: 'tree', sha: 'e' }
    ]);
    expect(list.map((p) => [p.kind, p.date])).toEqual([
      ['fire_hydrant', '2026-12-06'],
      ['fire_station', '2026-12-05']
    ]);
  });
});

describe('listPhotos / photoBytes', () => {
  it('liest die Fotos des Hauptzweigs', async () => {
    const r = await listPhotos({ token: TOKEN, repo: REPO, fetch: fakeGitHub() });
    expect(r.branch).toBe('main');
    expect(r.photos.map((p) => [p.name, p.state])).toEqual([
      [H, 'published'],
      [S, 'published']
    ]);
  });
  it('zeigt eingereichte Fotos offener Pull Requests aus diesem Repo zuerst, Fremd-Zweige nicht', async () => {
    const fetch = fakeGitHub({
      prs: [PR(11, 'foto/a'), PR(12, 'x', 'someone/fork')],
      prFiles: { 11: [P1, 'README.md', `photos/fire_hydrant/${H}`], 12: [P2] }
    });
    const r = await listPhotos({ token: TOKEN, repo: REPO, fetch });
    expect(r.photos.map((p) => [p.path, p.state, p.pr ?? null])).toEqual([
      [P1, 'pending', 11],
      [`photos/fire_hydrant/${H}`, 'published', null],
      [`photos/fire_station/${S}`, 'published', null]
    ]);
  });
  it('lädt ein Foto roh', async () => {
    const fetch = fakeGitHub();
    const bytes = await photoBytes({ token: TOKEN, repo: REPO, fetch, sha: '4'.repeat(40) });
    expect([...bytes]).toEqual([0xff, 0xd8]);
    expect(fetch.calls[0].accept).toBe('application/vnd.github.raw+json');
  });
});

describe('deletePhotos', () => {
  it('ein Commit auf main, der nur die gewählten Fotos entfernt, nur vorwärts', async () => {
    const fetch = fakeGitHub();
    const r = await deletePhotos({ token: TOKEN, repo: REPO, fetch, paths: [`photos/fire_hydrant/${H}`, 'photos/fire_hydrant/fire_hydrant-2026-01-01-ffffffff.jpg'] });
    expect(r).toEqual({ deleted: [`photos/fire_hydrant/${H}`], missing: ['photos/fire_hydrant/fire_hydrant-2026-01-01-ffffffff.jpg'], commit: 'c'.repeat(40), branch: 'main' });
    expect(fetch.calls.find((c) => c.path === '/git/trees' && c.method === 'POST').body).toEqual({
      base_tree: 't'.repeat(40),
      tree: [{ path: `photos/fire_hydrant/${H}`, mode: '100644', type: 'blob', sha: null }]
    });
    expect(fetch.calls.find((c) => c.path === '/git/commits').body.parents).toEqual(['b'.repeat(40)]);
    expect(fetch.calls.find((c) => c.method === 'PATCH').body).toEqual({ sha: 'c'.repeat(40), force: false });
  });

  it('hat sich main bewegt, wird einmal neu aufgesetzt', async () => {
    const fetch = fakeGitHub({ patch: [422, 200] });
    const r = await deletePhotos({ token: TOKEN, repo: REPO, fetch, paths: [`photos/fire_station/${S}`] });
    expect(r.commit).toBe('c'.repeat(40));
    expect(fetch.calls.filter((c) => c.method === 'PATCH')).toHaveLength(2);
  });

  it('gibt nach zweimal abgelehnt auf, ohne zu erzwingen', async () => {
    const fetch = fakeGitHub({ patch: [422, 422] });
    await expect(deletePhotos({ token: TOKEN, repo: REPO, fetch, paths: [`photos/fire_station/${S}`] })).rejects.toThrow(/422/);
    expect(fetch.calls.filter((c) => c.method === 'PATCH').every((c) => c.body.force === false)).toBe(true);
  });

  it('nichts mehr da: kein Commit', async () => {
    const fetch = fakeGitHub({ files: [] });
    const r = await deletePhotos({ token: TOKEN, repo: REPO, fetch, paths: [`photos/fire_hydrant/${H}`] });
    expect(r).toMatchObject({ deleted: [], commit: null });
    expect(fetch.calls.some((c) => c.method !== 'GET')).toBe(false);
  });

  it('nur Fotopfade, nichts anderes löschbar', async () => {
    const fetch = fakeGitHub();
    for (const bad of [['README.md'], ['.github/workflows/publish.yml'], ['photos/fire_hydrant/../../reviewers.json'], [], undefined]) {
      await expect(deletePhotos({ token: TOKEN, repo: REPO, fetch, paths: bad })).rejects.toThrow();
    }
    expect(fetch.calls).toEqual([]);
  });
});

describe('withdrawPhotos', () => {
  it('letztes Foto eines Pull Requests: schließen und Zweig löschen, kein Commit', async () => {
    const fetch = fakeGitHub({ prs: [PR(11, 'foto/a')], prFiles: { 11: [P1] } });
    const r = await withdrawPhotos({ token: TOKEN, repo: REPO, fetch, pr: 11, paths: [P1] });
    expect(r).toEqual({ deleted: [P1], missing: [], closed: true });
    expect(fetch.calls.find((c) => c.method === 'PATCH' && c.path === '/pulls/11').body).toEqual({ state: 'closed' });
    expect(fetch.calls.some((c) => c.method === 'DELETE' && c.path === '/git/refs/heads/foto%2Fa')).toBe(true);
    expect(fetch.calls.some((c) => c.path === '/git/commits')).toBe(false);
  });

  it('weitere Fotos bleiben: Commit auf dem Zweig des Pull Requests, nicht auf main', async () => {
    const fetch = fakeGitHub({ files: [P1, P2], prs: [PR(11, 'foto/a')], prFiles: { 11: [P1, P2] } });
    const r = await withdrawPhotos({ token: TOKEN, repo: REPO, fetch, pr: 11, paths: [P1] });
    expect(r).toEqual({ deleted: [P1], missing: [], closed: false });
    expect(fetch.calls.find((c) => c.method === 'POST' && c.path === '/git/trees').body.tree).toEqual([{ path: P1, mode: '100644', type: 'blob', sha: null }]);
    const patch = fetch.calls.find((c) => c.method === 'PATCH');
    expect(patch.path).toBe('/git/refs/heads/foto%2Fa');
    expect(patch.body.force).toBe(false);
    expect(fetch.calls.some((c) => c.path === '/git/ref/heads/main' || c.path.includes('/heads/main'))).toBe(false);
  });

  it('Pull Request aus einem fremden Repo wird nicht angefasst', async () => {
    const fetch = fakeGitHub({ prs: [PR(12, 'x', 'someone/fork')], prFiles: { 12: [P2] } });
    await expect(withdrawPhotos({ token: TOKEN, repo: REPO, fetch, pr: 12, paths: [P2] })).rejects.toThrow(/nicht aus dem Quell-Repo/);
    expect(fetch.calls.some((c) => c.method !== 'GET')).toBe(false);
  });
});
