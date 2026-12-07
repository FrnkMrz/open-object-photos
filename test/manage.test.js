import { describe, expect, it } from 'vitest';
import { deletePhotos, listPhotos, photoBytes, photosFromTree } from '../packages/redact/manage.js';

const TOKEN = 'github_pat_' + 'A'.repeat(40);
const REPO = 'ff-rollhofen/fotos-quelle';
const H = 'fire_hydrant-2026-12-06-0b7defc0.jpg';
const S = 'fire_station-2026-12-05-de9c65cf.jpg';

/** Falsche GitHub-API. heads: Folge von Hauptzweig-Ständen (der nächste gilt nach einem abgelehnten PATCH). */
function fakeGitHub({ files = [`photos/fire_hydrant/${H}`, `photos/fire_station/${S}`], patch = [200] } = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const path = url.replace(`https://api.github.com/repos/${REPO}`, '');
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method, path, body, accept: init.headers?.accept });
    const reply = (status, data) => ({ status, ok: status < 300, json: async () => data, arrayBuffer: async () => data });
    if (method === 'GET' && path === '') return reply(200, { default_branch: 'main' });
    if (method === 'GET' && path === '/git/ref/heads/main') return reply(200, { object: { sha: 'b'.repeat(40) } });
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
    if (method === 'PATCH' && path === '/git/refs/heads/main') {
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
    expect(r.photos.map((p) => p.name)).toEqual([H, S]);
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
