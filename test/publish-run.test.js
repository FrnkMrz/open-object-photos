// Veröffentlichung: gesperrte Fotos und Fotos ohne Freigabe werden ausgelassen, der Rest erscheint.
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collectSkipped, runPublish, skippedLines, skippedSummary } from '../packages/publish/run.js';
import { gpsJpeg } from './helpers.js';

const REPO = 'ff-rollhofen/fotos-quelle';
const MERGED = '2026-12-06T10:00:00Z';
const reviewersJson = { reviewers: ['FrnkMrz', 'Pruefer'] };

let dir;
let src;
let out;
let commits; // rel → Commit, der das Foto hinzugefügt hat
let bytesOf; // rel → Bytes

const git = (...args) => execFileSync('git', ['-C', src, ...args], { encoding: 'utf8' }).trim();

async function addPhoto(rel, bytes) {
  await mkdir(path.dirname(path.join(src, rel)), { recursive: true });
  await writeFile(path.join(src, rel), bytes);
  git('add', rel);
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-q', '-m', `add ${rel}`);
  commits[rel] = git('rev-parse', 'HEAD');
  bytesOf[rel] = bytes;
}

/** Falsche GitHub-API: jedes Foto in `approvedFiles` kam über einen eigenen, von „Pruefer“ freigegebenen Pull Request. */
function fakeGet(approvedFiles) {
  const prs = new Map(approvedFiles.map((rel, i) => [i + 1, commits[rel]]));
  const prOf = (sha) => [...prs].find(([, s]) => s === sha)?.[0];
  const pr = (n) => ({ number: n, user: { login: 'helfer' }, merged_by: { login: 'helfer' }, merged_at: MERGED, base: { ref: 'main' }, head: { sha: prs.get(n) } });
  return async (p) => {
    let m;
    if (/\/pulls\?state=closed/.test(p)) return [];
    if ((m = /\/commits\/([0-9a-f]{40})\/pulls/.exec(p))) return prOf(m[1]) ? [pr(prOf(m[1]))] : [];
    if ((m = /\/pulls\/(\d+)\/reviews/.exec(p))) {
      return [{ user: { login: 'Pruefer' }, state: 'APPROVED', commit_id: prs.get(Number(m[1])), submitted_at: MERGED, body: '' }];
    }
    if ((m = /\/pulls\/(\d+)$/.exec(p))) return pr(Number(m[1]));
    throw new Error(`unerwartet: ${p}`);
  };
}

/** Falscher Scanner: sperrt die Fotos in `blockedFiles` (Kennzeichen). */
function fakeScan(blockedFiles) {
  const blocked = blockedFiles.map((rel) => Buffer.from(bytesOf[rel]));
  return async (bytes) => {
    const hit = blocked.some((b) => b.equals(Buffer.from(bytes)));
    const findings = hit ? [{ type: 'plate', level: 'block', score: 0.8, text: 'Kennzeichen (80 %)' }] : [];
    return { findings, blocked: hit };
  };
}

const noNetwork = async () => ({ ok: false, status: 403, json: async () => ({}) });

async function publish({ approved, blocked = [], env = {} }) {
  const lines = [];
  const errors = [];
  const r = await runPublish({
    sourceDir: src,
    outDir: out,
    repo: REPO,
    get: fakeGet(approved),
    scan: fakeScan(blocked),
    fetch: noNetwork,
    env,
    out: (l) => lines.push(l),
    err: (l) => errors.push(l)
  });
  return { ...r, lines, errors };
}

const publishedJpegs = async () => {
  const found = [];
  const walk = async (d) => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      if (e.isDirectory()) await walk(path.join(d, e.name));
      else if (e.name.endsWith('.jpg')) found.push(await readFile(path.join(d, e.name)));
    }
  };
  await walk(out);
  return found;
};
const isPublished = (jpegs, rel) => jpegs.some((b) => b.equals(Buffer.from(bytesOf[rel])));

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'oop-publish-'));
  src = path.join(dir, 'src');
  out = path.join(dir, 'out');
  commits = {};
  bytesOf = {};
  await mkdir(path.join(src, 'photos'), { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'main', src]);
  await writeFile(path.join(src, 'publisher.json'), JSON.stringify({ publisher: 'FF Test', contact: 'test@example.org', license: 'CC0-1.0' }));
  await writeFile(path.join(src, 'reviewers.json'), JSON.stringify(reviewersJson));
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-q', '-m', 'init');
  await addPhoto('photos/fire_hydrant/ok.jpg', await gpsJpeg({ lat: 49.4539, lon: 11.0775 }, [800, 600], { r: 200, g: 40, b: 40 }));
  await addPhoto('photos/fire_hydrant/plate.jpg', await gpsJpeg({ lat: 49.45401, lon: 11.0776 }, [800, 600], { r: 10, g: 200, b: 10 }));
  await addPhoto('photos/fire_hydrant/pushed.jpg', await gpsJpeg({ lat: 49.4541, lon: 11.0777 }, [800, 600], { r: 10, g: 10, b: 200 }));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('runPublish', () => {
  it('gesperrtes und nicht freigegebenes Foto werden ausgelassen, das unbedenkliche veröffentlicht, Lauf grün', async () => {
    const summary = path.join(dir, 'summary.md');
    const r = await publish({
      approved: ['photos/fire_hydrant/ok.jpg', 'photos/fire_hydrant/plate.jpg'],
      blocked: ['photos/fire_hydrant/plate.jpg'],
      env: { GITHUB_ACTIONS: 'true', GITHUB_STEP_SUMMARY: summary }
    });
    expect(r.exitCode).toBe(0);
    expect(r.errors).toEqual([]);
    expect(r.photoCount).toBe(1);
    expect(r.skipped.map((s) => [s.file, s.cause])).toEqual([
      ['photos/fire_hydrant/plate.jpg', 'scan'],
      ['photos/fire_hydrant/pushed.jpg', 'approval']
    ]);

    const jpegs = await publishedJpegs();
    expect(jpegs).toHaveLength(1);
    expect(isPublished(jpegs, 'photos/fire_hydrant/ok.jpg')).toBe(true);
    const manifest = JSON.parse(await readFile(path.join(out, 'manifest.json'), 'utf8'));
    const license = await readFile(path.join(out, 'LICENSE'), 'utf8');
    expect(license).toContain('CC0 1.0');
    expect(license).toContain('BSD-2-Clause');
    expect(license).toContain('ODbL 1.0');
    expect(Object.values(manifest.cells).reduce((n, c) => n + c.fire_hydrant, 0)).toBe(1);

    // Warnung an der Datei im Protokoll
    expect(r.lines).toContain('::warning file=photos/fire_hydrant/plate.jpg,title=Nicht veröffentlicht::Inhaltsprüfung gesperrt: Kennzeichen (80 %25)');
    expect(r.lines.some((l) => l.startsWith('::warning file=photos/fire_hydrant/pushed.jpg,title=Nicht veröffentlicht::Keine Freigabe'))).toBe(true);

    // Bericht in der Zusammenfassung
    const md = await readFile(summary, 'utf8');
    expect(md).toContain('## Veröffentlicht: 1 Foto(s), 2 ausgelassen');
    expect(md).toContain('| photos/fire_hydrant/plate.jpg | Inhaltsprüfung gesperrt: Kennzeichen (80 %) |');
    expect(md).toMatch(/\| photos\/fire_hydrant\/pushed\.jpg \| Keine Freigabe: nicht über einen gemergten Pull Request/);
    expect(md).toContain('Erkennung geprüft');
  });

  it('zu kleines Foto wird ausgelassen, die anderen erscheinen (10.12.: ein Defi-Foto 360×480 hielt alles auf)', async () => {
    await addPhoto('photos/defibrillator/small.jpg', await gpsJpeg({ lat: 49.4542, lon: 11.0778 }, [360, 480], { r: 90, g: 90, b: 90 }));
    const summary = path.join(dir, 'summary.md');
    const r = await publish({
      approved: ['photos/fire_hydrant/ok.jpg', 'photos/defibrillator/small.jpg'],
      env: { GITHUB_ACTIONS: 'true', GITHUB_STEP_SUMMARY: summary }
    });
    expect(r.exitCode).toBe(0);
    expect(r.photoCount).toBe(1);
    expect(r.skipped.find((s) => s.file === 'photos/defibrillator/small.jpg')).toMatchObject({ cause: 'file' });
    expect(r.lines.some((l) => l.startsWith('::warning file=photos/defibrillator/small.jpg,title=Nicht veröffentlicht::Datei: Bild zu klein'))).toBe(true);
    expect(await readFile(summary, 'utf8')).toContain('mindestens 640 px');
  });

  it('ein früher veröffentlichtes Foto verschwindet, sobald es gesperrt ist', async () => {
    const approved = ['photos/fire_hydrant/ok.jpg', 'photos/fire_hydrant/plate.jpg', 'photos/fire_hydrant/pushed.jpg'];
    const first = await publish({ approved });
    expect(first.exitCode).toBe(0);
    expect(first.photoCount).toBe(3);
    expect(isPublished(await publishedJpegs(), 'photos/fire_hydrant/plate.jpg')).toBe(true);

    const second = await publish({ approved, blocked: ['photos/fire_hydrant/plate.jpg'] });
    expect(second.exitCode).toBe(0);
    expect(second.photoCount).toBe(2);
    const jpegs = await publishedJpegs();
    expect(jpegs).toHaveLength(2);
    expect(isPublished(jpegs, 'photos/fire_hydrant/plate.jpg')).toBe(false);
  });

  it('ohne ausgelassene Fotos: keine Warnung, Zusammenfassung meldet nichts ausgelassen', async () => {
    const summary = path.join(dir, 'summary.md');
    const r = await publish({
      approved: ['photos/fire_hydrant/ok.jpg', 'photos/fire_hydrant/plate.jpg', 'photos/fire_hydrant/pushed.jpg'],
      env: { GITHUB_ACTIONS: 'true', GITHUB_STEP_SUMMARY: summary }
    });
    expect(r.exitCode).toBe(0);
    expect(r.skipped).toEqual([]);
    expect(r.lines.some((l) => l.includes('Nicht veröffentlicht'))).toBe(false);
    expect(await readFile(summary, 'utf8')).toContain('Kein Foto ausgelassen.');
  });

  it('kein einziges Foto freigegeben: Abbruch, nichts gebaut (z. B. kaputtes reviewers.json)', async () => {
    const r = await publish({ approved: [] });
    expect(r.exitCode).toBe(1);
    expect(r.errors[0]).toMatch(/Kein Foto hat eine nachweisbare Freigabe/);
    await expect(readdir(out)).rejects.toThrow();
  });

  it('Fehler, die nicht ein einzelnes Foto betreffen, brechen weiter ab (unsauberer Quellordner)', async () => {
    await writeFile(path.join(src, 'photos/fire_hydrant/notiz.txt'), 'x');
    const r = await publish({ approved: ['photos/fire_hydrant/ok.jpg'] });
    expect(r.exitCode).toBe(1);
    expect(r.errors[0]).toMatch(/Quellordner unsauber/);
    await expect(readdir(out)).rejects.toThrow();
  });

  it('GitHub-API-Fehler bricht ab', async () => {
    const r = await runPublish({
      sourceDir: src,
      outDir: out,
      repo: REPO,
      get: async () => 'kein Array',
      scan: fakeScan([]),
      fetch: noNetwork,
      env: {},
      out: () => {},
      err: () => {}
    });
    expect(r.exitCode).toBe(1);
    await expect(readdir(out)).rejects.toThrow();
  });

  it('nicht freigegebene Fotos werden gar nicht erst geprüft', async () => {
    const seen = [];
    const scan = async (bytes) => {
      seen.push(Buffer.from(bytes));
      return { findings: [], blocked: false };
    };
    await runPublish({ sourceDir: src, outDir: out, repo: REPO, get: fakeGet(['photos/fire_hydrant/ok.jpg']), scan, fetch: noNetwork, env: {}, out: () => {}, err: () => {} });
    expect(seen).toHaveLength(1);
    expect(seen[0].equals(Buffer.from(bytesOf['photos/fire_hydrant/ok.jpg']))).toBe(true);
  });
});

describe('Bericht ausgelassener Fotos', () => {
  const skipped = collectSkipped({
    rejected: [{ file: 'photos/x/b|c.jpg', pr: 4, reason: 'Änderungen angefordert' }],
    blocked: [
      {
        file: 'photos/x/a.jpg',
        findings: [
          { level: 'block', text: 'Gesicht (90 %)' },
          { level: 'hint', text: 'Person (40 %)' }
        ]
      }
    ]
  });

  it('nennt Datei und Befund, nur Sperren', () => {
    expect(skipped).toEqual([
      { file: 'photos/x/a.jpg', cause: 'scan', reason: 'Inhaltsprüfung gesperrt: Gesicht (90 %)' },
      { file: 'photos/x/b|c.jpg', cause: 'approval', reason: 'Keine Freigabe (PR #4): Änderungen angefordert' }
    ]);
  });

  it('maskiert Tabellenzeichen in der Zusammenfassung', () => {
    expect(skippedSummary(skipped, { published: 3 })).toContain('| photos/x/b\\|c.jpg | Keine Freigabe (PR #4): Änderungen angefordert |');
  });

  it('außerhalb von GitHub Actions Klartext statt Anmerkung', () => {
    expect(skippedLines(skipped, { env: {} })).toEqual([
      '2 Foto(s) nicht veröffentlicht:',
      '  - photos/x/a.jpg: Inhaltsprüfung gesperrt: Gesicht (90 %)',
      '  - photos/x/b|c.jpg: Keine Freigabe (PR #4): Änderungen angefordert'
    ]);
  });
});
