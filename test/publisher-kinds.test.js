/** Arten des Herausgebers und Objektposition beim Einreichen und auf „Meine Fotos“ (Module ohne Oberfläche). */
import { describe, expect, it } from 'vitest';
import { GENERAL_KIND, KINDS } from '../packages/core/constants.js';
import { readJpegMetadata } from '../packages/core/jpeg-exif.js';
import { githubUploadUrl, kindsInOrder, objectLimitMessage, summarizeBatch, validateBeforeSave } from '../packages/redact/core.js';
import { loadPublisherKinds, pullRequestTitle, submitPhotos } from '../packages/redact/github.js';
import { groupBySameObject } from '../packages/redact/grouping.js';
import { labelFor, publisherKinds, startKind } from '../packages/redact/kinds.js';
import { changePhotoKind, deletePhotos, listPhotos, movePhoto, setObjectPosition } from '../packages/redact/manage.js';
import { gpsJpeg } from './helpers.js';

const TOKEN = 'github_pat_' + 'A'.repeat(40);
const REPO = 'verein/fotos-quelle';
const OWN = { license: 'CC0-1.0', kinds: { viewpoint: { label: 'Aussichtspunkt' }, bench2: { label: 'Sitzbank', radiusM: 20 } } };
const OPEN = { license: 'CC0-1.0', kinds: {} };
const CLOSED = { license: 'CC0-1.0' };
const CAM = { lat: 49.4539, lon: 11.0775, bearingDeg: 209.5, date: '2026-12-06' };
const OBJ = { lat: 49.4549, lon: 11.0775 };
const sleep = async () => {};

/** Falsche GitHub-API: ein Hauptzweig mit publisher.json und Fotos (Pfad → Bytes). */
function fake({ publisher = OWN, photos = {}, publisherStatus = 200 } = {}) {
  const calls = [];
  const text = typeof publisher === 'string' ? publisher : JSON.stringify(publisher);
  const files = { 'publisher.json': new TextEncoder().encode(text), ...photos };
  const paths = Object.keys(files);
  const sha = (i) => (i + 1).toString(16).padStart(40, '0');
  const fetch = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const path = url.replace(`https://api.github.com/repos/${REPO}`, '');
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method, path, body });
    const reply = (status, data) => ({ status, ok: status < 300, json: async () => data, arrayBuffer: async () => data });
    const blob = /^\/git\/blobs\/([0-9a-f]{40})$/.exec(path);
    if (method === 'GET') {
      if (path === '') return reply(200, { default_branch: 'main' });
      if (path.startsWith('/contents/publisher.json')) return reply(publisherStatus, { content: Buffer.from(text).toString('base64') });
      if (path.startsWith('/git/ref/heads/')) return reply(200, { object: { sha: 'b'.repeat(40) } });
      if (path.startsWith('/git/commits/')) return reply(200, { tree: { sha: 't'.repeat(40) } });
      if (path.startsWith('/git/trees/')) return reply(200, { tree: paths.map((p, i) => ({ path: p, type: 'blob', sha: sha(i) })) });
      if (path.startsWith('/pulls?')) return reply(200, []);
      if (blob) return reply(200, files[paths[parseInt(blob[1], 16) - 1]].slice().buffer);
    }
    if (method === 'POST' && path === '/pulls') return reply(201, { number: 21, html_url: `https://github.com/${REPO}/pull/21` });
    if (method === 'POST') return reply(201, { sha: 'd'.repeat(40) });
    if (method === 'PUT') return reply(200, { merged: true });
    if (method === 'DELETE') return reply(204, null);
    throw new Error(`unerwartet: ${method} ${path}`);
  };
  fetch.calls = calls;
  fetch.writes = () => calls.filter((c) => c.method !== 'GET');
  fetch.pull = () => calls.find((c) => c.method === 'POST' && c.path === '/pulls')?.body;
  fetch.uploaded = () => readJpegMetadata(Uint8Array.from(Buffer.from(calls.find((c) => c.method === 'POST' && c.path === '/git/blobs').body.content, 'base64')));
  return fetch;
}

describe('publisherKinds', () => {
  it('ohne "kinds" bleibt alles wie bisher', () => {
    for (const p of [null, CLOSED, { kinds: [] }, { kinds: 'x' }]) {
      const k = publisherKinds(p);
      expect(k).toMatchObject({ open: false, offered: [...KINDS] });
      expect(startKind(k)).toBe('fire_hydrant');
    }
  });
  it('"kinds": {} schaltet nur „Foto“ und die Objektposition frei', () => {
    const k = publisherKinds(OPEN);
    expect(k).toMatchObject({ open: true, offered: [...KINDS, GENERAL_KIND] });
    expect(startKind(k)).toBe('fire_hydrant');
  });
  it('eigene Arten zuerst, nach Anzeigename, ohne Vorauswahl; Ungültiges fällt weg', () => {
    const k = publisherKinds({ kinds: { ...OWN.kinds, all: { label: 'X' }, fire_hydrant: { label: 'Umbenannt' }, leer: {} } });
    expect(k.offered).toEqual(['viewpoint', 'bench2', GENERAL_KIND, ...KINDS]);
    expect(startKind(k)).toBeNull();
    expect([labelFor(k, 'bench2'), labelFor(k, 'photo'), labelFor(k, 'fire_hydrant')]).toEqual(['Sitzbank', 'Foto', 'Hydrant']);
  });
  it('loadPublisherKinds: null ohne Token oder lesbare Datei', async () => {
    expect((await loadPublisherKinds({ token: TOKEN, repo: REPO, fetch: fake() })).open).toBe(true);
    expect(await loadPublisherKinds({ token: 'x', repo: REPO, fetch: fake() })).toBeNull();
    expect(await loadPublisherKinds({ token: TOKEN, repo: REPO, fetch: fake({ publisherStatus: 404 }) })).toBeNull();
    expect(await loadPublisherKinds({ token: TOKEN, repo: REPO, fetch: fake({ publisher: '{kaputt' }) })).toBeNull();
  });
});

describe('Hilfen mit eigenen Arten', () => {
  const custom = publisherKinds(OWN).custom;
  it('Reihenfolge, Zusammenfassung und Titel', () => {
    expect(kindsInOrder(['viewpoint', 'bench2', 'fire_station', null, 'photo'], custom)).toEqual(['fire_station', 'viewpoint', 'photo', 'bench2']);
    const items = [{ status: 'done', kind: 'bench2', savedName: 'a.jpg' }, { status: 'done', kind: 'fire_hydrant', savedName: 'b.jpg' }, { status: 'open', kind: null }];
    expect(summarizeBatch(items, custom).byKind.map((g) => g.label)).toEqual(['Hydrant', 'Sitzbank']);
    expect(pullRequestTitle([{ kind: 'bench2' }, { kind: 'bench2' }, { kind: 'photo' }], custom)).toBe('Fotos: 1 × Foto, 2 × Sitzbank');
    expect(githubUploadUrl(REPO, 'bench2')).toMatch(/photos\/bench2$/);
    expect(objectLimitMessage('bench2', 50, 50)).toBeNull(); // die 3-Fotos-Grenze gilt nur für Feuerwehr-Arten
  });
  it('validateBeforeSave: erlaubte Arten und Objektposition', () => {
    const ok = { lat: CAM.lat, lon: CAM.lon, checklist: { persons: true, plates: true, addresses: true, object: true, rights: true } };
    expect(validateBeforeSave({ ...ok, kind: 'bench2' })).toEqual(['Bitte die Art wählen.']);
    expect(validateBeforeSave({ ...ok, kind: null, kinds: ['bench2'] })).toEqual(['Bitte die Art wählen.']);
    expect(validateBeforeSave({ ...ok, kind: 'bench2', kinds: ['bench2'], object: OBJ })).toEqual([]);
    expect(validateBeforeSave({ ...ok, kind: 'bench2', kinds: ['bench2'], object: { lat: 50, lon: 11 } }).join()).toMatch(/höchstens 5000 m/);
  });
  it('„Am selben Objekt“ gruppiert nach dem Objekt, nicht nach der Kamera', () => {
    const files = { a: { cell: '1/2', lat: 49.45, lon: 11, object: OBJ }, b: { cell: '1/3', lat: 49.46, lon: 11, object: OBJ } };
    const groups = groupBySameObject([{ sha: 'a', kind: 'bench2' }, { sha: 'b', kind: 'bench2' }], { cells: {}, files }, undefined, custom);
    expect(groups.map((g) => [g.label, g.count])).toEqual([['Sitzbank', 2]]);
  });
});

describe('submitPhotos mit eigenen Arten und Objektposition', () => {
  const send = async (fetch, kind, info = CAM) =>
    submitPhotos({ token: TOKEN, repo: REPO, rightsConfirmed: true, fetch, sleep, files: [{ kind, name: 'a.jpg', bytes: await gpsJpeg(info) }] });

  it('reicht eine festgelegte Art mit Objektposition ein, Titel mit Anzeigename', async () => {
    const fetch = fake();
    await send(fetch, 'bench2', { ...CAM, object: OBJ });
    expect(fetch.pull().title).toBe('Foto: 1 × Sitzbank');
    expect(fetch.pull().body).toContain('photos/bench2/a.jpg');
  });
  it('lehnt vor jedem Schreiben ab, was der Herausgeber nicht zulässt', async () => {
    for (const [publisher, kind, info, message] of [
      [OWN, 'auto', CAM, /nicht vorgesehen/],
      [CLOSED, 'photo', CAM, /nicht vorgesehen/],
      [CLOSED, 'fire_hydrant', { ...CAM, object: OBJ }, /noch keine Objektposition/]
    ]) {
      const fetch = fake({ publisher });
      await expect(send(fetch, kind, info)).rejects.toThrow(message);
      expect(fetch.writes()).toEqual([]);
    }
    const unreadable = fake({ publisherStatus: 500 });
    await expect(send(unreadable, 'bench2')).rejects.toThrow(/nicht prüfen/);
    expect(unreadable.writes()).toEqual([]);
  });
  it('Feuerwehr-Fotos gehen auch ohne lesbare publisher.json weiter', async () => {
    const fetch = fake({ publisherStatus: 404 });
    expect((await send(fetch, 'fire_hydrant')).number).toBe(21);
  });
});

describe('„Meine Fotos“ mit eigenen Arten', () => {
  const BENCH = 'photos/bench2/bench2-2026-12-06-0b7defc0.jpg';
  const HYDRANT = 'photos/fire_hydrant/fire_hydrant-2026-12-06-0b7defc0.jpg';
  const run = (fn, fetch, extra) => fn({ token: TOKEN, repo: REPO, fetch, sleep, ...extra });

  it('listet eigene Arten und „Foto“, nicht festgelegte nicht', async () => {
    const x = new Uint8Array([1]);
    const photos = { [BENCH]: x, [HYDRANT]: x, 'photos/photo/p.jpg': x, 'photos/auto/a.jpg': x };
    const r = await run(listPhotos, fake({ photos }));
    expect(r.photos.map((p) => p.kind).sort()).toEqual(['bench2', 'fire_hydrant', 'photo']);
    expect(r.kinds.open).toBe(true);
    const broken = await run(listPhotos, fake({ photos, publisher: '{kaputt' }));
    expect(broken.photos.map((p) => p.kind).sort()).toEqual(['fire_hydrant', 'photo']);
  });
  it('löscht und ändert Fotos eigener Arten', async () => {
    const photos = { [BENCH]: await gpsJpeg(CAM), [HYDRANT]: await gpsJpeg(CAM) };
    expect((await run(deletePhotos, fake({ photos }), { paths: [BENCH] })).deleted).toEqual([BENCH]);
    const fetch = fake({ photos });
    const r = await run(changePhotoKind, fetch, { path: BENCH, kind: 'viewpoint' });
    expect(r.newPath).toBe('photos/viewpoint/viewpoint-2026-12-06-0b7defc0.jpg');
    expect(fetch.pull().title).toBe('Art ändern: 1 Foto (Sitzbank → Aussichtspunkt)');
    for (const publisher of [OWN, CLOSED]) {
      const no = fake({ photos, publisher });
      await expect(run(changePhotoKind, no, { path: HYDRANT, kind: publisher === OWN ? 'auto' : 'photo' })).rejects.toThrow(/nicht vorgesehen/);
      expect(no.writes()).toEqual([]);
    }
  });

  it('setObjectPosition setzt das Objekt, die Kamera bleibt; Pull Request ohne Merge', async () => {
    const fetch = fake({ photos: { [BENCH]: await gpsJpeg(CAM) } });
    const r = await run(setObjectPosition, fetch, { path: BENCH, object: OBJ });
    const meta = fetch.uploaded();
    expect(meta.object.lat).toBeCloseTo(OBJ.lat, 6);
    expect([meta.lat, meta.bearingDeg, meta.date]).toEqual([expect.closeTo(CAM.lat, 6), expect.closeTo(209.5, 1), '2026-12-06']);
    expect(r.newPath).toMatch(/^photos\/bench2\/bench2-2026-12-06-/);
    expect(fetch.pull()).toMatchObject({ title: 'Objektposition setzen: 1 Foto', head: expect.stringMatching(/^position\//) });
    expect(fetch.calls.some((c) => c.method === 'PUT')).toBe(false);
  });
  it('setObjectPosition entfernt, auch wenn der Herausgeber nichts mehr zulässt', async () => {
    const fetch = fake({ publisher: CLOSED, photos: { [HYDRANT]: await gpsJpeg({ ...CAM, object: OBJ }) } });
    await run(setObjectPosition, fetch, { path: HYDRANT, object: null });
    expect(fetch.uploaded().object).toBeNull();
  });
  it('setObjectPosition lehnt Unzulässiges ab, ohne etwas zu schreiben', async () => {
    const photos = { [HYDRANT]: await gpsJpeg(CAM) };
    for (const [publisher, object, message] of [
      [CLOSED, OBJ, /noch keine Objektposition/],
      [OPEN, { lat: 50, lon: 11 }, /höchstens 5000 m/],
      [OPEN, { lat: 'x', lon: 11 }, /Ungültige/],
      [OPEN, undefined, /Ungültige/],
      [OPEN, null, /keine Objektposition/]
    ]) {
      const fetch = fake({ publisher, photos });
      await expect(run(setObjectPosition, fetch, { path: HYDRANT, object })).rejects.toThrow(message);
      expect(fetch.writes()).toEqual([]);
    }
  });
  it('movePhoto behält das Objekt und meldet, wenn die Kamera zu weit weg rückt', async () => {
    const photos = { [BENCH]: await gpsJpeg({ ...CAM, object: OBJ }) };
    const fetch = fake({ photos });
    await run(movePhoto, fetch, { path: BENCH, lat: 49.4541, lon: 11.078 });
    expect(fetch.uploaded().object.lat).toBeCloseTo(OBJ.lat, 6);
    await expect(run(movePhoto, fake({ photos }), { path: BENCH, lat: 49.6, lon: 11 })).rejects.toThrow(/Objektposition korrigieren oder entfernen/);
  });
});
