import Ajv2020 from 'ajv/dist/2020.js';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildDirectory, BuildError } from '../packages/builder/build.js';
import { checkPhotoMetadata } from '../packages/core/jpeg-exif.js';
import { gpsJpeg, plainJpeg } from './helpers.js';

const ajv = new Ajv2020({ allErrors: true, strict: false });
const schema = async (name) => JSON.parse(await readFile(new URL(`../schema/${name}`, import.meta.url), 'utf8'));

let dir;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'oop-build-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function source(photos, publisher = { publisher: 'FF Test', contact: 'test@example.org', license: 'CC0-1.0' }) {
  const src = path.join(dir, 'src');
  await mkdir(src, { recursive: true });
  await writeFile(path.join(src, 'publisher.json'), JSON.stringify(publisher));
  for (const [rel, bytes] of Object.entries(photos)) {
    await mkdir(path.dirname(path.join(src, 'photos', rel)), { recursive: true });
    await writeFile(path.join(src, 'photos', rel), bytes);
  }
  return src;
}

describe('Builder', () => {
  it('baut ein schema-gültiges Verzeichnis', async () => {
    const src = await source({
      'fire_hydrant/a.jpg': await gpsJpeg({ lat: 49.4539, lon: 11.0775, accuracyM: 4, bearingDeg: 200, date: '2027-01-14' }),
      'fire_hydrant/b.jpg': await gpsJpeg({ lat: 49.45401, lon: 11.0776 }, [800, 600], { r: 10, g: 200, b: 10 }),
      'defibrillator/c.jpg': await gpsJpeg({ lat: 49.4560, lon: 11.0800, orientation: 6 }, [800, 600], { r: 10, g: 10, b: 200 })
    });
    const out = path.join(dir, 'out');
    const { manifest, photoCount } = await buildDirectory({ sourceDir: src, outDir: out, now: new Date('2027-01-15T18:00:00Z') });
    expect(photoCount).toBe(3);

    const validManifest = ajv.compile(await schema('manifest.schema.json'));
    expect(validManifest(manifest), JSON.stringify(validManifest.errors)).toBe(true);
    expect(manifest.updated).toBe('2027-01-15T18:00:00Z');

    const validCell = ajv.compile(await schema('cell-index.schema.json'));
    let total = 0;
    for (const key of Object.keys(manifest.cells)) {
      const cellDir = path.join(out, 'z18', ...key.split('/'));
      const index = JSON.parse(await readFile(path.join(cellDir, 'index.json'), 'utf8'));
      expect(validCell(index), JSON.stringify(validCell.errors)).toBe(true);
      for (const p of index.photos) {
        total++;
        const jpg = new Uint8Array(await readFile(path.join(cellDir, `${p.id}.jpg`)));
        expect(checkPhotoMetadata(jpg).ok).toBe(true); // GPS bleibt, sonst nichts
        const files = await readdir(cellDir);
        expect(files).toContain(`${p.id}.thumb.webp`);
        if (p.kind === 'defibrillator') expect([p.w, p.h]).toEqual([600, 800]); // Ausrichtung 6
      }
    }
    expect(total).toBe(3);
  });

  it('bricht bei einem einzigen unsauberen Foto komplett ab und schreibt nichts', async () => {
    const src = await source({
      'fire_hydrant/gut.jpg': await gpsJpeg({ lat: 49.4539, lon: 11.0775 }),
      'fire_hydrant/ohne-gps.jpg': await plainJpeg()
    });
    const out = path.join(dir, 'out');
    await expect(buildDirectory({ sourceDir: src, outDir: out })).rejects.toThrow(BuildError);
    await expect(readdir(out)).rejects.toThrow();
  });

  it('meldet unbekannte Arten und falsche Dateitypen', async () => {
    const same = await gpsJpeg({ lat: 49.4539, lon: 11.0775 });
    const src = await source({
      'hydrant/x.jpg': same,
      'fire_hydrant/a.jpg': same,
      'fire_hydrant/notiz.txt': new TextEncoder().encode('x')
    });
    const err = await buildDirectory({ sourceDir: src, outDir: path.join(dir, 'out') }).catch((e) => e);
    expect(err).toBeInstanceOf(BuildError);
    const all = err.problems.join('\n');
    expect(all).toMatch(/photos\/hydrant: unbekannte Art/);
    expect(all).toMatch(/notiz\.txt: nur JPEG/);
  });

  it('prüft publisher.json', async () => {
    const src = await source({ 'fire_hydrant/a.jpg': await gpsJpeg({ lat: 49.4539, lon: 11.0775 }) }, { publisher: 'X', name: 'y' });
    const err = await buildDirectory({ sourceDir: src, outDir: path.join(dir, 'out') }).catch((e) => e);
    expect(err.problems.join('\n')).toMatch(/publisher.*contact|"contact"/);
    expect(err.problems.join('\n')).toMatch(/unbekanntes Feld "name"/);
  });

  it('Impressum und Datenschutz: optional, nur sichere https-Adressen, landen im Manifest', async () => {
    const pub = { publisher: 'FF Test', contact: 'test@example.org', license: 'CC0-1.0' };
    const photo = { 'fire_hydrant/a.jpg': await gpsJpeg({ lat: 49.4539, lon: 11.0775 }) };

    const without = await buildDirectory({ sourceDir: await source(photo, pub), outDir: path.join(dir, 'o1') });
    expect(without.manifest).not.toHaveProperty('imprintUrl');
    expect(without.manifest).not.toHaveProperty('privacyUrl');

    const urls = { imprintUrl: 'https://ff-test.example/impressum', privacyUrl: 'https://ff-test.example/datenschutz#fotos' };
    await rm(path.join(dir, 'src'), { recursive: true });
    const withUrls = await buildDirectory({ sourceDir: await source(photo, { ...pub, ...urls }), outDir: path.join(dir, 'o2') });
    expect(withUrls.manifest).toMatchObject(urls);
    const written = JSON.parse(await readFile(path.join(dir, 'o2', 'manifest.json'), 'utf8'));
    expect(written).toMatchObject(urls);
    const fresh = new Ajv2020({ allErrors: true, strict: false });
    const validate = fresh.compile(await schema('manifest.schema.json'));
    expect(validate(written), JSON.stringify(validate.errors)).toBe(true);
    expect(fresh.compile(await schema('publisher.schema.json'))({ ...pub, ...urls })).toBe(true);
    expect(fresh.getSchema('https://frnkmrz.github.io/open-object-photos/schema/publisher.schema.json')({ ...pub, imprintUrl: 'http://x.example/' })).toBe(false);

    for (const bad of ['javascript:alert(1)', 'http://ff-test.example/impressum', 'https://', 'https://user:pw@ff-test.example/', 'https://ff test.example/', 'https://x.example/"onmouseover=x', 'ftp://x.example/', 42]) {
      await rm(path.join(dir, 'src'), { recursive: true });
      const err = await buildDirectory({ sourceDir: await source(photo, { ...pub, imprintUrl: bad }), outDir: path.join(dir, 'o3') }).catch((e) => e);
      expect(err, String(bad)).toBeInstanceOf(BuildError);
      expect(err.problems.join('\n')).toMatch(/"imprintUrl" muss eine vollständige https:\/\/-Adresse sein/);
    }
  });

  it('lehnt zu kleine Bilder ab', async () => {
    const src = await source({ 'fire_hydrant/a.jpg': await gpsJpeg({ lat: 49.4539, lon: 11.0775 }, [320, 240]) });
    const err = await buildDirectory({ sourceDir: src, outDir: path.join(dir, 'out') }).catch((e) => e);
    expect(err.problems.join()).toMatch(/zu klein/);
  });

  it('löscht keinen fremden Zielordner', async () => {
    const src = await source({ 'fire_hydrant/a.jpg': await gpsJpeg({ lat: 49.4539, lon: 11.0775 }) });
    const out = path.join(dir, 'fremd');
    await mkdir(out);
    await writeFile(path.join(out, 'wichtig.txt'), 'bleibt');
    await expect(buildDirectory({ sourceDir: src, outDir: out })).rejects.toThrow(/nicht leer/);
    expect(await readFile(path.join(out, 'wichtig.txt'), 'utf8')).toBe('bleibt');
    await expect(buildDirectory({ sourceDir: src, outDir: src })).rejects.toThrow(/überschneidet/);
  });

  it('entfernt gelöschte Fotos beim nächsten Lauf', async () => {
    const a = await gpsJpeg({ lat: 49.4539, lon: 11.0775 });
    const src = await source({ 'fire_hydrant/a.jpg': a, 'fire_hydrant/b.jpg': await gpsJpeg({ lat: 49.47, lon: 11.1 }, [800, 600], { r: 1, g: 2, b: 3 }) });
    const out = path.join(dir, 'out');
    await buildDirectory({ sourceDir: src, outDir: out });
    await rm(path.join(src, 'photos/fire_hydrant/b.jpg'));
    const { manifest } = await buildDirectory({ sourceDir: src, outDir: out });
    expect(Object.keys(manifest.cells)).toHaveLength(1);
    const cellsOnDisk = [];
    for (const x of await readdir(path.join(out, 'z18'))) for (const y of await readdir(path.join(out, 'z18', x))) cellsOnDisk.push(`${x}/${y}`);
    expect(cellsOnDisk).toEqual(Object.keys(manifest.cells));
  });

  it('ohne Fotos: Fehler, mit allowEmpty ein leeres, schema-gültiges Verzeichnis (letztes Foto gelöscht)', async () => {
    const src = await source({ 'fire_hydrant/a.jpg': await gpsJpeg({ lat: 49.4539, lon: 11.0775 }) });
    const out = path.join(dir, 'out');
    await buildDirectory({ sourceDir: src, outDir: out });
    await rm(path.join(src, 'photos/fire_hydrant/a.jpg'));
    await expect(buildDirectory({ sourceDir: src, outDir: out })).rejects.toThrow(/Keine Fotos/);
    const { manifest, photoCount } = await buildDirectory({ sourceDir: src, outDir: out, allowEmpty: true });
    expect(photoCount).toBe(0);
    expect(manifest.cells).toEqual({});
    expect(manifest).not.toHaveProperty('bbox');
    const validManifest = new Ajv2020({ strict: false }).compile(await schema('manifest.schema.json'));
    expect(validManifest(manifest), JSON.stringify(validManifest.errors)).toBe(true);
    expect(await readdir(out)).toEqual(['manifest.json']); // alte Zelle weg
    // bbox fehlt bei Zellen: ungültig
    expect(validManifest({ ...manifest, cells: { '1/2': { fire_hydrant: 1 } } })).toBe(false);
  });
});

describe('Doppelte Fotos', () => {
  // Zwei verschiedene Motive: senkrechte und waagerechte Streifen (der Differenz-Hash vergleicht Nachbarn)
  const stripes = async (vertical, info, quality = 80, shade = 0) => {
    const sharp = (await import('sharp')).default;
    const { rewriteJpeg, buildExifSegment } = await import('../packages/core/jpeg-exif.js');
    const w = 800;
    const h = 600;
    const raw = Buffer.alloc(w * h * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const on = vertical ? Math.floor(x / 37) % 2 : Math.floor(y / 29) % 2;
      raw.fill(on ? 220 - shade : 30 + shade, (y * w + x) * 3, (y * w + x) * 3 + 3);
    }
    const jpg = await sharp(raw, { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality }).toBuffer();
    return rewriteJpeg(new Uint8Array(jpg), buildExifSegment(info));
  };

  it('veröffentlicht vom selben Foto nur das zuerst eingereichte und nennt die Dublette', async () => {
    const at = { lat: 49.542264, lon: 11.339486, bearingDeg: 33.3, accuracyM: 5.2, date: '2026-12-06' };
    const first = await stripes(true, at);
    const again = await stripes(true, at, 60, 4); // neu kodiert, leicht anders: andere Prüfsumme
    const other = await stripes(false, { ...at, lat: at.lat + 0.00001 }); // 1 m daneben, anderes Motiv
    const src = await source({ 'fire_hydrant/b-alt.jpg': first, 'fire_hydrant/a-neu.jpg': again, 'fire_hydrant/c.jpg': other });
    const out = path.join(dir, 'out');
    const logs = [];
    const r = await buildDirectory({
      sourceDir: src,
      outDir: out,
      log: (m) => logs.push(m),
      addedAt: { 'photos/fire_hydrant/b-alt.jpg': '2026-12-07T11:19:50Z', 'photos/fire_hydrant/a-neu.jpg': '2026-12-07T15:52:11Z' }
    });
    expect(r.photoCount).toBe(2);
    expect(r.duplicates).toEqual([
      expect.objectContaining({ rel: 'photos/fire_hydrant/a-neu.jpg', of: 'photos/fire_hydrant/b-alt.jpg', reason: 'same-photo' })
    ]);
    expect(logs.join('\n')).toMatch(/doppelt, nicht veröffentlicht: photos\/fire_hydrant\/a-neu\.jpg/);
  });

  it('Zisterne (water_tank): schema-gültig, eigene Zählung im Manifest', async () => {
    const src = await source({
      'water_tank/z.jpg': await gpsJpeg({ lat: 49.4539, lon: 11.0775, bearingDeg: 90, date: '2026-12-07' }),
      'fire_hydrant/h.jpg': await gpsJpeg({ lat: 49.45391, lon: 11.07751 }, [800, 600], { r: 10, g: 200, b: 10 })
    });
    const out = path.join(dir, 'out');
    const { manifest, photoCount } = await buildDirectory({ sourceDir: src, outDir: out });
    expect(photoCount).toBe(2);
    const fresh = new Ajv2020({ allErrors: true, strict: false });
    const validManifest = fresh.compile(await schema('manifest.schema.json'));
    expect(validManifest(manifest), JSON.stringify(validManifest.errors)).toBe(true);
    const [key, counts] = Object.entries(manifest.cells)[0];
    expect(counts).toEqual({ fire_hydrant: 1, water_tank: 1 });
    const index = JSON.parse(await readFile(path.join(out, 'z18', ...key.split('/'), 'index.json'), 'utf8'));
    const validCell = fresh.compile(await schema('cell-index.schema.json'));
    expect(validCell(index), JSON.stringify(validCell.errors)).toBe(true);
    expect(index.photos.map((p) => p.kind).sort()).toEqual(['fire_hydrant', 'water_tank']);
  });

  it('gleiche Datei zweimal: kein Abbruch mehr, eine wird veröffentlicht', async () => {
    const same = await gpsJpeg({ lat: 49.4539, lon: 11.0775 });
    const src = await source({ 'fire_hydrant/a.jpg': same, 'fire_hydrant/b.jpg': same });
    const r = await buildDirectory({ sourceDir: src, outDir: path.join(dir, 'out') });
    expect(r.photoCount).toBe(1);
    expect(r.duplicates).toEqual([expect.objectContaining({ rel: 'photos/fire_hydrant/b.jpg', of: 'photos/fire_hydrant/a.jpg', reason: 'same-file' })]);
  });

  it('Nähe und gleiches Motiv reichen nicht: nur mit exakt gleichen Aufnahmedaten ist ein Foto doppelt', async () => {
    const at = { lat: 49.542264, lon: 11.339486, bearingDeg: 33.3, accuracyM: 5.2, date: '2026-12-06' };
    const src = await source({
      'fire_hydrant/a.jpg': await stripes(true, at),
      'suction_point/b.jpg': await stripes(true, at, 70), // andere Art
      'fire_hydrant/c.jpg': await stripes(true, { ...at, lat: at.lat + 0.000003 }, 75), // zweite Aufnahme 0,3 m daneben
      'fire_hydrant/d.jpg': await stripes(true, { ...at, bearingDeg: 35 }, 72), // gleiche Stelle, andere Blickrichtung
      'fire_hydrant/e.jpg': await stripes(true, { ...at, date: '2026-12-07' }, 74), // anderer Tag
      'fire_hydrant/f.jpg': await stripes(false, at) // gleiche Daten, anderes Bild
    });
    const r = await buildDirectory({ sourceDir: src, outDir: path.join(dir, 'out') });
    expect(r.duplicates).toEqual([]);
    expect(r.photoCount).toBe(6);
  });
});

describe('Meldung doppelter Fotos', () => {
  it('in GitHub Actions als Warnung an der Datei, sonst als Text', async () => {
    const { reportDuplicates } = await import('../packages/builder/report.js');
    const d = [{ rel: 'photos/fire_hydrant/a,b.jpg', of: 'photos/fire_hydrant/x.jpg', reason: 'same-photo' }];
    const gh = [];
    reportDuplicates(d, { env: { GITHUB_ACTIONS: 'true' }, write: (l) => gh.push(l) });
    expect(gh[1]).toBe('::warning file=photos/fire_hydrant/a%2Cb.jpg,title=Doppeltes Foto::Doppelt: gleiches Foto wie photos/fire_hydrant/x.jpg. Wird nicht veröffentlicht, bitte im Quell-Repo löschen.');
    const plain = [];
    reportDuplicates(d, { env: {}, write: (l) => plain.push(l) });
    expect(plain[1]).toMatch(/^ {2}- photos\/fire_hydrant\/a,b\.jpg: Doppelt/);
    reportDuplicates([], { write: (l) => plain.push(l) });
    expect(plain).toHaveLength(2);
  });
});

describe('Verschobene Kopien (Positionskorrektur)', () => {
  it('gleiche Bilddaten an anderer Position: die zuletzt hinzugefügte Korrektur bleibt, ältere Positionen sind doppelt', async () => {
    const { findDuplicatePhotos, imageDataHash } = await import('../packages/builder/duplicates.js');
    const { finalizeJpeg } = await import('../packages/redact/core.js');
    const at = { lat: 49.542264, lon: 11.339486, bearingDeg: 33.3, accuracyM: 5.2, date: '2026-12-11' };
    const orig = await gpsJpeg(at, [320, 240], { r: 200, g: 30, b: 30 });
    const moved1 = finalizeJpeg(orig, { ...at, lat: at.lat + 0.00005 });
    const moved2 = finalizeJpeg(orig, { ...at, lat: at.lat + 0.00007 });
    expect(imageDataHash(moved1)).toBe(imageDataHash(orig));
    const entry = (rel, bytes, lat, addedAt) => ({ rel, id: rel, kind: 'fire_hydrant', lat, lon: at.lon, date: at.date, hash: new Uint8Array(256), imageData: imageDataHash(bytes), addedAt });
    const d = findDuplicatePhotos([
      entry('a.jpg', orig, at.lat, '2026-12-11T15:00:00Z'),
      entry('b.jpg', moved1, at.lat + 0.00005, '2026-12-11T16:00:00Z'),
      entry('c.jpg', moved2, at.lat + 0.00007, '2026-12-11T17:00:00Z')
    ]);
    expect(d.map((x) => `${x.rel}>${x.of}:${x.reason}`).sort()).toEqual(['a.jpg>c.jpg:moved', 'b.jpg>c.jpg:moved']);
    // anderes Bild an derselben Stelle: nicht doppelt
    const other = await gpsJpeg(at, [320, 240], { r: 30, g: 30, b: 200 });
    expect(findDuplicatePhotos([entry('a.jpg', orig, at.lat, '1'), entry('x.jpg', other, at.lat + 0.00005, '2')])).toEqual([]);
  });

  it('Meldung nennt die korrigierte Datei', async () => {
    const { duplicateMessage } = await import('../packages/builder/report.js');
    expect(duplicateMessage({ rel: 'a.jpg', of: 'c.jpg', reason: 'moved' })).toBe(
      'Doppelt: alte Position desselben Fotos, korrigiert in c.jpg. Wird nicht veröffentlicht, bitte im Quell-Repo löschen.'
    );
  });
});
