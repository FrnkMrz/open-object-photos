import { describe, expect, it } from 'vitest';
import { changePhotoKind, changePlace, deleteBranchName, deletePhotos, listPhotos, loadPlaceOverrides, MERGE_RETRY_DELAYS_MS, moveBranchName, movePhoto, photoBytes, photosFromTree, withdrawPhotos } from '../packages/redact/manage.js';
import { readJpegMetadata } from '../packages/core/jpeg-exif.js';
import { formatOverrides, parseOverrides } from '../packages/core/place-overrides.js';
import { gpsJpeg } from './helpers.js';

const TOKEN = 'github_pat_' + 'A'.repeat(40);
const REPO = 'ff-rollhofen/fotos-quelle';
const H = 'fire_hydrant-2026-12-06-0b7defc0.jpg';
const S = 'fire_station-2026-12-05-de9c65cf.jpg';

/** Falsche GitHub-API. heads: Folge von Hauptzweig-Ständen (der nächste gilt nach einem abgelehnten PATCH). */
const P1 = 'photos/suction_point/suction_point-2026-12-06-2a734155.jpg';
const P2 = 'photos/fire_hydrant/fire_hydrant-2026-12-07-11112222.jpg';
const PR = (number, ref, fullName = REPO) => ({ number, state: 'open', html_url: `https://github.com/${REPO}/pull/${number}`, head: { ref, repo: { full_name: fullName } } });

function fakeGitHub({ files = [`photos/fire_hydrant/${H}`, `photos/fire_station/${S}`], patch = [200], prs = [], prFiles = {}, removed = {}, renamed = {}, merge = [[200, { merged: true }]], pullStatus = 201, blob = new Uint8Array([0xff, 0xd8]) } = {}) {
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
    if (method === 'GET' && pf) {
      return reply(200, [
        ...(prFiles[pf[1]] ?? []).map((f) => ({ filename: f, status: 'added', sha: 'e'.repeat(40) })),
        ...(removed[pf[1]] ?? []).map((f) => ({ filename: f, status: 'removed', sha: 'f'.repeat(40) })),
        ...(renamed[pf[1]] ?? []).map(([from, to]) => ({ filename: to, previous_filename: from, status: 'renamed', sha: 'f'.repeat(40) }))
      ]);
    }
    if (method === 'POST' && path === '/git/refs') return reply(201, { ref: body.ref });
    if (method === 'POST' && path === '/pulls') return reply(pullStatus, pullStatus < 300 ? { number: 21, html_url: `https://github.com/${REPO}/pull/21` } : { message: 'Validation Failed' });
    const pm = /^\/pulls\/(\d+)\/merge$/.exec(path);
    if (method === 'PUT' && pm) {
      const [s, data] = merge.shift() ?? [200, { merged: true }];
      return reply(s, data);
    }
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
    if (method === 'GET' && path.startsWith('/git/blobs/')) return reply(200, (typeof blob === 'function' ? blob() : blob).slice().buffer);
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

describe('deletePhotos (Lösch-Pull-Request)', () => {
  const NOW = new Date('2026-12-07T19:15:30Z');
  const del = (fetch, paths = [`photos/fire_hydrant/${H}`], extra = {}) => deletePhotos({ token: TOKEN, repo: REPO, fetch, paths, now: NOW, sleep: async () => {}, ...extra });

  it('Zweig loeschen/…, ein Commit nur mit den gewählten Fotos, Pull Request, sofort gemergt', async () => {
    const fetch = fakeGitHub();
    const r = await del(fetch, [`photos/fire_hydrant/${H}`, 'photos/fire_hydrant/fire_hydrant-2026-01-01-ffffffff.jpg']);
    expect(r).toEqual({
      deleted: [`photos/fire_hydrant/${H}`],
      missing: ['photos/fire_hydrant/fire_hydrant-2026-01-01-ffffffff.jpg'],
      pr: 21,
      prUrl: `https://github.com/${REPO}/pull/21`,
      merged: true,
      reason: null
    });
    expect(fetch.calls.find((c) => c.path === '/git/trees' && c.method === 'POST').body).toEqual({
      base_tree: 't'.repeat(40),
      tree: [{ path: `photos/fire_hydrant/${H}`, mode: '100644', type: 'blob', sha: null }]
    });
    expect(fetch.calls.find((c) => c.path === '/git/commits').body.parents).toEqual(['b'.repeat(40)]);
    const ref = fetch.calls.find((c) => c.method === 'POST' && c.path === '/git/refs').body;
    expect(ref).toEqual({ ref: `refs/heads/${deleteBranchName(NOW, Math.random).replace(/-[0-9a-f]{4}$/, '')}${ref.ref.slice(-5)}`, sha: 'c'.repeat(40) });
    expect(ref.ref).toMatch(/^refs\/heads\/loeschen\/20261207-191530-[0-9a-f]{4}$/);
    const pull = fetch.calls.find((c) => c.method === 'POST' && c.path === '/pulls').body;
    expect(pull).toMatchObject({ title: 'Löschen: 1 Foto', base: 'main', head: ref.ref.replace('refs/heads/', '') });
    expect(pull.body).toContain(`photos/fire_hydrant/${H}`);
    expect(fetch.calls.find((c) => c.method === 'PUT').body).toEqual({ merge_method: 'merge', sha: 'c'.repeat(40) });
    expect(fetch.calls.some((c) => c.method === 'DELETE' && c.path.startsWith('/git/refs/heads/loeschen%2F'))).toBe(true);
  });

  it('nie ein Commit oder Push direkt auf main', async () => {
    const fetch = fakeGitHub();
    await del(fetch);
    expect(fetch.calls.some((c) => c.method === 'PATCH')).toBe(false); // kein Verschieben eines Zweigs
    expect(fetch.calls.filter((c) => c.method === 'POST' && c.path === '/git/refs').every((c) => c.body.ref.startsWith('refs/heads/loeschen/'))).toBe(true);
  });

  it('Schutzregel verlangt Freigabe: Pull Request bleibt offen, mit Grund, kein Fehler', async () => {
    const fetch = fakeGitHub({ merge: [[405, { message: 'Repository rule violations found\n\nAt least 1 approving review is required by reviewers with write access.' }]] });
    const r = await del(fetch);
    expect(r).toMatchObject({ deleted: [`photos/fire_hydrant/${H}`], pr: 21, merged: false, reason: 'Repository rule violations found' });
    expect(fetch.calls.filter((c) => c.method === 'PUT')).toHaveLength(1); // nicht sinnlos wiederholt
    expect(fetch.calls.some((c) => c.method === 'DELETE')).toBe(false); // Zweig des offenen PR bleibt
  });

  it('frischer Pull Request noch nicht mergebar: wartet und versucht erneut', async () => {
    const waits = [];
    const fetch = fakeGitHub({ merge: [[405, { message: 'Pull Request is not mergeable' }], [405, { message: 'Base branch was modified. Review and try the merge again.' }], [200, { merged: true }]] });
    const r = await del(fetch, undefined, { sleep: async (ms) => waits.push(ms) });
    expect(r.merged).toBe(true);
    expect(waits).toEqual(MERGE_RETRY_DELAYS_MS.slice(0, 2));
  });

  it('bleibt der Merge hängen: nach den Wiederholungen offen lassen', async () => {
    const fetch = fakeGitHub({ merge: Array.from({ length: 10 }, () => [405, { message: 'Pull Request is not mergeable' }]) });
    const r = await del(fetch);
    expect(r).toMatchObject({ merged: false, pr: 21, reason: 'Pull Request is not mergeable' });
    expect(fetch.calls.filter((c) => c.method === 'PUT')).toHaveLength(MERGE_RETRY_DELAYS_MS.length + 1);
  });

  it('kein Recht zum Mergen (403): offen lassen statt Fehler', async () => {
    const fetch = fakeGitHub({ merge: [[403, { message: 'Resource not accessible by personal access token' }]] });
    expect(await del(fetch)).toMatchObject({ merged: false, pr: 21 });
  });

  it('Pull Request lässt sich nicht anlegen: Fehler, Lösch-Zweig wird aufgeräumt', async () => {
    const fetch = fakeGitHub({ pullStatus: 422 });
    await expect(del(fetch)).rejects.toThrow();
    expect(fetch.calls.some((c) => c.method === 'DELETE' && c.path.startsWith('/git/refs/heads/loeschen%2F'))).toBe(true);
  });

  it('nichts mehr da: kein Zweig, kein Pull Request', async () => {
    const fetch = fakeGitHub({ files: [] });
    const r = await del(fetch);
    expect(r).toMatchObject({ deleted: [], pr: null, merged: false });
    expect(fetch.calls.some((c) => c.method !== 'GET')).toBe(false);
  });

  it('nur Fotopfade, nichts anderes löschbar', async () => {
    const fetch = fakeGitHub();
    for (const bad of [['README.md'], ['.github/workflows/publish.yml'], ['photos/fire_hydrant/../../reviewers.json'], [], undefined]) {
      await expect(deletePhotos({ token: TOKEN, repo: REPO, fetch, paths: bad })).rejects.toThrow();
    }
    expect(fetch.calls).toEqual([]);
  });

  it('offene Lösch-Pull-Requests markieren die betroffenen Fotos in der Liste', async () => {
    const fetch = fakeGitHub({ prs: [PR(21, 'loeschen/20261207-191530-abcd'), PR(22, 'foto/x')], removed: { 21: [`photos/fire_hydrant/${H}`], 22: [`photos/fire_station/${S}`] } });
    const r = await listPhotos({ token: TOKEN, repo: REPO, fetch });
    const byName = Object.fromEntries(r.photos.map((p) => [p.name, p]));
    expect(byName[H].deletePending).toEqual({ pr: 21, prUrl: `https://github.com/${REPO}/pull/21` });
    expect(byName[S].deletePending).toBeUndefined(); // nur Zweige loeschen/… zählen als Löschantrag
  });

  it('Zweigname', () => {
    expect(deleteBranchName(NOW, () => 0.5)).toBe('loeschen/20261207-191530-8000');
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

describe('movePhoto (Position korrigieren)', () => {
  /** Falsche API wie oben, nur liefert sie ein echtes JPEG mit GPS und nimmt neue Blobs an. */
  async function setup(opts, extra = {}) {
    const original = await gpsJpeg({ lat: 49.429, lon: 11.039669, bearingDeg: 209.5, date: '2026-12-06', ...extra });
    const inner = fakeGitHub(opts);
    const fetch = async (url, init = {}) => {
      const path = url.replace(`https://api.github.com/repos/${REPO}`, '');
      const reply = (status, data) => ({ status, ok: status < 300, json: async () => data, arrayBuffer: async () => data });
      if ((init.method ?? 'GET') === 'GET' && path.startsWith('/git/blobs/')) {
        fetch.calls.push({ method: 'GET', path });
        return reply(200, original.buffer.slice(original.byteOffset, original.byteOffset + original.byteLength));
      }
      if (init.method === 'POST' && path === '/git/blobs') {
        fetch.calls.push({ method: 'POST', path, body: JSON.parse(init.body) });
        return reply(201, { sha: 'd'.repeat(40) });
      }
      const r = await inner(url, init);
      fetch.calls.push(...inner.calls.splice(0));
      return r;
    };
    fetch.calls = [];
    return fetch;
  }

  it('schreibt die neue Position ins JPEG, tauscht die Datei und legt einen Pull Request an (ohne Merge)', async () => {
    const fetch = await setup();
    const r = await movePhoto({ token: TOKEN, repo: REPO, path: `photos/fire_hydrant/${H}`, lat: 49.4301, lon: 11.04, fetch, now: new Date('2026-12-11T15:00:00Z') });
    expect(r.pr).toBe(21);
    expect(r.oldPath).toBe(`photos/fire_hydrant/${H}`);
    expect(r.newPath).toMatch(/^photos\/fire_hydrant\/fire_hydrant-2026-12-06-[0-9a-f]{8}\.jpg$/);
    // Der hochgeladene Blob trägt die neue Position, aber Blickrichtung und Datum der alten Datei
    const blob = fetch.calls.find((c) => c.path === '/git/blobs' && c.method === 'POST');
    const meta = readJpegMetadata(Uint8Array.from(Buffer.from(blob.body.content, 'base64')));
    expect(meta.lat).toBeCloseTo(49.4301, 5);
    expect(meta.lon).toBeCloseTo(11.04, 5);
    expect(meta.bearingDeg).toBeCloseTo(209.5, 0);
    // Alte Datei fällt weg, neue kommt hinzu
    const tree = fetch.calls.find((c) => c.path === '/git/trees' && c.method === 'POST');
    expect(tree.body.tree).toEqual([
      { path: `photos/fire_hydrant/${H}`, mode: '100644', type: 'blob', sha: null },
      { path: r.newPath, mode: '100644', type: 'blob', sha: 'd'.repeat(40) }
    ]);
    // Eigener Zweig, kein Merge (zweite Person muss freigeben)
    expect(fetch.calls.find((c) => c.path === '/git/refs' && c.method === 'POST').body.ref).toMatch(/^refs\/heads\/position\/20261211-150000-/);
    expect(fetch.calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('verschiebt nur die Kamera, eine Objektposition bleibt erhalten', async () => {
    const fetch = await setup(undefined, { object: { lat: 49.4295, lon: 11.0402 } });
    await movePhoto({ token: TOKEN, repo: REPO, path: `photos/fire_hydrant/${H}`, lat: 49.4301, lon: 11.04, fetch });
    const blob = fetch.calls.find((c) => c.path === '/git/blobs' && c.method === 'POST');
    const meta = readJpegMetadata(Uint8Array.from(Buffer.from(blob.body.content, 'base64')));
    expect(meta.lat).toBeCloseTo(49.4301, 5);
    expect(meta.object.lat).toBeCloseTo(49.4295, 6);
    expect(meta.object.lon).toBeCloseTo(11.0402, 6);
  });

  it('lehnt unbekannte Pfade und ungültige Positionen ab', async () => {
    const fetch = await setup();
    await expect(movePhoto({ token: TOKEN, repo: REPO, path: 'photos/fire_hydrant/nix.jpg', lat: 49, lon: 11, fetch })).rejects.toThrow(/nicht \(mehr\)/);
    await expect(movePhoto({ token: TOKEN, repo: REPO, path: `photos/fire_hydrant/${H}`, lat: 99, lon: 11, fetch })).rejects.toThrow(/Position/);
  });

  it('verschiebt nicht ein zweites Mal, solange eine Korrektur oder Löschung des Fotos offen ist (sonst zwei Kopien)', async () => {
    const path = `photos/fire_hydrant/${H}`;
    for (const ref of ['position/20261211-160000-aaaa', 'loeschen/20261211-160000-bbbb']) {
      const opts = { prs: [{ number: 30, html_url: 'u30', head: { ref, repo: { full_name: REPO } } }], removed: { 30: [path] } };
      const fetch = await setup(opts);
      await expect(movePhoto({ token: TOKEN, repo: REPO, path, lat: 49.4301, lon: 11.04, fetch })).rejects.toThrow(/wartet schon.*#30/);
      expect(fetch.calls.some((c) => c.method === 'POST')).toBe(false);
    }
    const list = await listPhotos({
      token: TOKEN,
      repo: REPO,
      fetch: fakeGitHub({ prs: [{ number: 30, html_url: 'u30', head: { ref: 'position/x', repo: { full_name: REPO } } }], removed: { 30: [path] } })
    });
    expect(list.photos.find((p) => p.path === path).movePending).toEqual({ pr: 30, prUrl: 'u30' });
  });

  it('neue Position gibt einen neuen Dateinamen (Prüfsumme über die ganze Datei)', async () => {
    const fetch = await setup();
    const r = await movePhoto({ token: TOKEN, repo: REPO, path: `photos/fire_hydrant/${H}`, lat: 49.42901, lon: 11.039669, fetch });
    expect(r.newPath).not.toBe(r.oldPath);
  });

  it('Zweigname beginnt mit position/', () => {
    expect(moveBranchName(new Date('2026-12-11T15:00:00Z'), () => 0)).toBe('position/20261211-150000-0000');
  });
});

describe('offene Korrekturen, wie GitHub sie wirklich meldet (renamed statt removed)', () => {
  const path = `photos/fire_hydrant/${H}`;
  const open = (ref) => ({ prs: [PR(30, ref)], renamed: { 30: [[path, 'photos/fire_hydrant/fire_hydrant-2026-12-06-99999999.jpg']] } });

  it('Liste zeigt Positions- und Artänderung am alten Pfad, die neue Datei nicht zusätzlich', async () => {
    for (const [ref, key] of [['position/x', 'movePending'], ['art/x', 'kindPending']]) {
      const { photos } = await listPhotos({ token: TOKEN, repo: REPO, fetch: fakeGitHub(open(ref)) });
      expect(photos).toHaveLength(2);
      expect(photos.find((p) => p.path === path)[key]).toMatchObject({ pr: 30 });
    }
  });
  it('lässt keine zweite Korrektur zu (fotos-quelle #41 und #42 hinterließen sonst zwei Kopien)', async () => {
    for (const ref of ['position/x', 'art/x']) {
      const o = { token: TOKEN, repo: REPO, path };
      for (const run of [(fetch) => movePhoto({ ...o, lat: 49.43, lon: 11.04, fetch }), (fetch) => changePhotoKind({ ...o, kind: 'fire_station', fetch })]) {
        const fetch = fakeGitHub(open(ref));
        await expect(run(fetch)).rejects.toThrow(/wartet schon.*#30/);
        expect(fetch.calls.some((c) => c.method === 'POST')).toBe(false);
      }
    }
  });
});

describe('changePhotoKind (Art ändern)', () => {
  const path = `photos/fire_hydrant/${H}`;
  const newPath = 'photos/fire_station/fire_station-2026-12-06-0b7defc0.jpg';
  const run = (fetch, extra = {}) => changePhotoKind({ token: TOKEN, repo: REPO, path, kind: 'fire_station', fetch, now: new Date('2026-12-22T15:00:00Z'), ...extra });
  const post = (fetch, p) => fetch.calls.find((c) => c.method === 'POST' && c.path === p)?.body;

  it('veröffentlicht: gleicher Dateiinhalt unter neuem Pfad, Pull Request ohne Merge', async () => {
    const fetch = fakeGitHub();
    const r = await run(fetch);
    expect(r).toEqual({ pr: 21, prUrl: `https://github.com/${REPO}/pull/21`, oldPath: path, newPath, pending: false });
    expect(post(fetch, '/git/trees').tree).toEqual([
      { path, mode: '100644', type: 'blob', sha: null },
      { path: newPath, mode: '100644', type: 'blob', sha: '4'.repeat(40) }
    ]);
    expect(post(fetch, '/git/refs').ref).toMatch(/^refs\/heads\/art\/20261222-150000-[0-9a-f]{4}$/);
    expect(post(fetch, '/pulls')).toMatchObject({ base: 'main', title: 'Art ändern: 1 Foto (Hydrant → Feuerwache)' });
    expect(fetch.calls.some((c) => c.method === 'PUT' || c.method === 'PATCH')).toBe(false);
  });
  it('eingereicht: Commit auf dem Zweig des offenen Pull Requests, kein neuer; bei 422 einmal neu aufgesetzt', async () => {
    const fetch = fakeGitHub({ prs: [PR(11, 'foto/a')], patch: [422, 200] });
    const r = await run(fetch, { pr: 11 });
    expect(r).toMatchObject({ pr: 11, newPath, pending: true });
    const patches = fetch.calls.filter((c) => c.method === 'PATCH');
    expect(patches.map((c) => [c.path, c.body.force])).toEqual(Array(2).fill(['/git/refs/heads/foto%2Fa', false]));
    expect(post(fetch, '/pulls')).toBeUndefined();
  });
  it('lehnt gleiche oder unbekannte Art, fehlendes Foto, vorhandenes Ziel und geschlossene oder fremde Pull Requests ab', async () => {
    await expect(run(fakeGitHub(), { kind: 'fire_hydrant' })).rejects.toThrow(/schon/);
    await expect(run(fakeGitHub(), { kind: 'auto' })).rejects.toThrow(/Ungültige Art/);
    await expect(run(fakeGitHub({ files: [] }))).rejects.toThrow(/nicht \(mehr\)/);
    await expect(run(fakeGitHub({ files: [path, newPath] }))).rejects.toThrow(/unter der neuen Art schon/);
    await expect(run(fakeGitHub(), { pr: 11 })).rejects.toThrow(/nicht mehr offen/);
    await expect(run(fakeGitHub({ prs: [PR(11, 'x', 'someone/fork')] }), { pr: 11 })).rejects.toThrow(/nicht aus dem Quell-Repo/);
  });
});

describe('changePlace (Ort ändern)', () => {
  const place = { cc: 'de', country: 'Deutschland', municipality: 'Schnaittach', locality: 'Hedersdorf' };
  const old = { '1/2': { municipality: 'Lauf' } };
  const bytes = (cells) => new TextEncoder().encode(formatOverrides(cells));
  const run = (fetch, extra = {}) => changePlace({ token: TOKEN, repo: REPO, cells: ['139329/89403', '139330/89403'], place, fetch, now: new Date('2026-12-25T15:00:00Z'), ...extra });
  const trees = (fetch) => fetch.calls.filter((c) => c.method === 'POST' && c.path === '/git/trees').map((c) => c.body.tree);
  const both = { '139329/89403': place, '139330/89403': place };

  it('legt orte.json in einem Pull Request an, ohne Merge und ohne Fotos anzufassen', async () => {
    const fetch = fakeGitHub();
    expect(await run(fetch)).toEqual({ pr: 21, prUrl: `https://github.com/${REPO}/pull/21` });
    const [tree] = trees(fetch);
    expect(tree.map((t) => t.path)).toEqual(['orte.json']);
    expect(parseOverrides(tree[0].content)).toEqual(both);
    expect(fetch.calls.find((c) => c.path === '/git/refs').body.ref).toMatch(/^refs\/heads\/ort\/20261225-150000-/);
    expect(fetch.calls.some((c) => c.method === 'PUT' || c.method === 'PATCH')).toBe(false);
  });
  it('behält vorhandene Einträge und lehnt eine Änderung ohne Wirkung ab', async () => {
    const files = ['orte.json'];
    const fetch = fakeGitHub({ files, blob: bytes(old) });
    await run(fetch);
    expect(parseOverrides(trees(fetch)[0][0].content)).toEqual({ ...old, ...both });
    await expect(run(fakeGitHub({ files, blob: bytes(both) }))).rejects.toThrow(/schon eingetragen/);
  });
  it('offener Orts-Pull-Request: Commit dort, kein zweiter; bei 422 einmal neu aufgesetzt', async () => {
    const fetch = fakeGitHub({ prs: [PR(8, 'ort/x', 'someone/fork'), PR(9, 'ort/a')], files: ['orte.json'], blob: bytes(old), patch: [422, 200] });
    expect(await run(fetch)).toMatchObject({ pr: 9 });
    expect(fetch.calls.filter((c) => c.method === 'PATCH').map((c) => [c.path, c.body.force])).toEqual(Array(2).fill(['/git/refs/heads/ort%2Fa', false]));
    expect(fetch.calls.some((c) => c.method === 'POST' && c.path === '/pulls')).toBe(false);
  });
  it('unklarer Ausgang beim Anlegen: vorhandenen Pull Request übernehmen, sonst den Zweig stehen lassen', async () => {
    for (const made of [true, false]) {
      const prs = [];
      const base = fakeGitHub({ prs });
      const fetch = async (url, init) => {
        if (init?.method !== 'POST' || !url.endsWith('/pulls')) return base(url, init);
        if (made) prs.push(PR(33, JSON.parse(init.body).head));
        throw new TypeError('Verbindung weg');
      };
      if (made) expect(await run(fetch)).toEqual({ pr: 33, prUrl: `https://github.com/${REPO}/pull/33` });
      else await expect(run(fetch)).rejects.toThrow(/unklar/);
      expect(base.calls.some((c) => c.method === 'DELETE')).toBe(false);
    }
  });
  it('klare Ablehnung: Zweig wird aufgeräumt', async () => {
    const fetch = fakeGitHub({ pullStatus: 422 });
    await expect(run(fetch)).rejects.toThrow(/422/);
    expect(fetch.calls.at(-1)).toMatchObject({ method: 'DELETE', path: expect.stringContaining('ort%2F') });
  });
  it('überschreibt keine kaputte Datei und prüft die Eingaben', async () => {
    const broken = fakeGitHub({ files: ['orte.json'], blob: new TextEncoder().encode('{') });
    await expect(run(broken)).rejects.toThrow(/kein gültiges JSON/);
    expect(broken.calls.some((c) => c.method === 'POST')).toBe(false);
    await expect(run(fakeGitHub(), { cells: [] })).rejects.toThrow(/Keine Fotos/);
    await expect(run(fakeGitHub(), { cells: ['../x'] })).rejects.toThrow(/Keine Fotos/);
    await expect(run(fakeGitHub(), { place: { locality: 'x' } })).rejects.toThrow(/Ort auswählen/);
  });
  it('loadPlaceOverrides trennt gültige von wartenden Orten', async () => {
    expect(await loadPlaceOverrides({ token: TOKEN, repo: REPO, fetch: fakeGitHub() })).toEqual({ cells: {}, pending: null });
    const blobs = [bytes(old), bytes({ ...old, ...both })];
    const fetch = fakeGitHub({ prs: [PR(9, 'ort/a')], files: ['orte.json'], blob: () => blobs.shift() });
    expect(await loadPlaceOverrides({ token: TOKEN, repo: REPO, fetch })).toEqual({ cells: old, pending: { pr: 9, prUrl: `https://github.com/${REPO}/pull/9`, cells: both } });
  });
});
