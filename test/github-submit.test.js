import { describe, expect, it } from 'vitest';
import { branchName, bytesToBase64, parseToken, pullRequestTitle, submitPhotos, SubmitError } from '../packages/redact/github.js';

const TOKEN = 'github_pat_' + 'A'.repeat(40);
const REPO = 'ff-rollhofen/fotos-quelle';
const NOW = new Date('2026-12-06T14:15:30Z');

/** Falsche GitHub-API, protokolliert alle Aufrufe. */
function fakeGitHub({ existing = [], status = {} } = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const path = url.replace(`https://api.github.com/repos/${REPO}`, '');
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method, path, body, auth: init.headers?.authorization });
    const reply = (code, data) => ({ status: code, ok: code >= 200 && code < 300, json: async () => data });
    const key = `${method} ${path.split('/').slice(0, 3).join('/')}`;
    if (status[key]) return reply(status[key], { message: 'nope' });
    if (method === 'GET' && path === '') return reply(200, { default_branch: 'main' });
    if (method === 'GET' && path === '/git/ref/heads/main') return reply(200, { object: { sha: 'b'.repeat(40) } });
    if (method === 'POST' && path === '/git/refs') return reply(201, {});
    if (method === 'PUT' && path.startsWith('/contents/')) {
      return existing.includes(path.split('/').pop()) ? reply(422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' }) : reply(201, {});
    }
    if (method === 'DELETE') return reply(204, null);
    if (method === 'POST' && path === '/pulls') return reply(201, { number: 12, html_url: `https://github.com/${REPO}/pull/12` });
    throw new Error(`unerwartet: ${method} ${path}`);
  };
  fetch.calls = calls;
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
  it('legt Zweig an, schreibt alle Dateien in den Ordner der Art und öffnet den Pull Request', async () => {
    const fetch = fakeGitHub();
    const r = await submitPhotos({ token: TOKEN, repo: REPO, now: NOW, fetch, files: [photo('fire_hydrant', 'fire_hydrant-x.jpg'), photo('fire_station', 'fire_station-y.jpg')] });
    expect(r).toMatchObject({ number: 12, url: `https://github.com/${REPO}/pull/12`, added: ['fire_hydrant-x.jpg', 'fire_station-y.jpg'], existing: [] });
    const puts = fetch.calls.filter((c) => c.method === 'PUT');
    expect(puts.map((c) => c.path)).toEqual(['/contents/photos/fire_hydrant/fire_hydrant-x.jpg', '/contents/photos/fire_station/fire_station-y.jpg']);
    expect(puts.every((c) => c.body.branch === r.branch && c.body.content === bytesToBase64(photo('x', 'y').bytes))).toBe(true);
    expect(fetch.calls.find((c) => c.path === '/git/refs').body).toEqual({ ref: `refs/heads/${r.branch}`, sha: 'b'.repeat(40) });
    const pr = fetch.calls.find((c) => c.path === '/pulls').body;
    expect(pr).toMatchObject({ head: r.branch, base: 'main', title: 'Fotos: 1 × Hydrant, 1 × Feuerwache' });
    expect(fetch.calls.every((c) => c.auth === `Bearer ${TOKEN}`)).toBe(true);
  });

  it('schon vorhandene Fotos werden ausgelassen; sind es alle, wird der Zweig wieder gelöscht', async () => {
    const some = await submitPhotos({ token: TOKEN, repo: REPO, fetch: fakeGitHub({ existing: ['a.jpg'] }), files: [photo('fire_hydrant', 'a.jpg'), photo('fire_hydrant', 'b.jpg')] });
    expect(some).toMatchObject({ added: ['b.jpg'], existing: ['a.jpg'] });

    const fetch = fakeGitHub({ existing: ['a.jpg'] });
    await expect(submitPhotos({ token: TOKEN, repo: REPO, fetch, files: [photo('fire_hydrant', 'a.jpg')] })).rejects.toThrow(/schon im Repo/);
    expect(fetch.calls.some((c) => c.method === 'DELETE')).toBe(true);
    expect(fetch.calls.some((c) => c.path === '/pulls')).toBe(false);
  });

  it('verständliche Fehler bei falschem Token oder fehlendem Zugriff', async () => {
    await expect(submitPhotos({ token: TOKEN, repo: REPO, fetch: fakeGitHub({ status: { 'GET ': 401 } }), files: [photo('fire_hydrant', 'a.jpg')] })).rejects.toThrow(/kennt diesen Zugang nicht/);
    await expect(submitPhotos({ token: TOKEN, repo: REPO, fetch: fakeGitHub({ status: { 'POST /git/refs': 403 } }), files: [photo('fire_hydrant', 'a.jpg')] })).rejects.toThrow(/Kein Zugriff/);
  });

  it('prüft Eingaben vor jedem Abruf', async () => {
    const fetch = fakeGitHub();
    const files = [photo('fire_hydrant', 'a.jpg')];
    await expect(submitPhotos({ token: 'x', repo: REPO, fetch, files })).rejects.toThrow(SubmitError);
    await expect(submitPhotos({ token: TOKEN, repo: '../x', fetch, files })).rejects.toThrow(SubmitError);
    await expect(submitPhotos({ token: TOKEN, repo: REPO, fetch, files: [] })).rejects.toThrow(SubmitError);
    await expect(submitPhotos({ token: TOKEN, repo: REPO, fetch, files: [photo('auto', 'a.jpg')] })).rejects.toThrow(SubmitError);
    await expect(submitPhotos({ token: TOKEN, repo: REPO, fetch, files: [photo('fire_hydrant', '../a.jpg')] })).rejects.toThrow(SubmitError);
    expect(fetch.calls).toEqual([]);
  });
});
