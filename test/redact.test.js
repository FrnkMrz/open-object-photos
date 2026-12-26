import exifr from 'exifr';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { checkPhotoMetadata, readJpegMetadata } from '../packages/core/jpeg-exif.js';
import {
  CHECKLIST_DE,
  exifDateToIso,
  extractSourceInfo,
  finalizeJpeg,
  outputSize,
  parseLatLonText,
  rectFromPoints,
  scaleRects,
  suggestFileName,
  validateBeforeSave,
  githubUploadUrl,
  parseRepo,
  summarizeBatch,
  sourceFingerprint,
  findDuplicates,
  countAtObject,
  objectLimitMessage,
  KIND_LABELS_DE,
  KINDS,
  MAX_PHOTOS_PER_OBJECT
} from '../packages/redact/core.js';
import { gpsJpeg, plainJpeg } from './helpers.js';

const allChecked = Object.fromEntries(CHECKLIST_DE.map((c) => [c.id, true]));

describe('Quelle auslesen', () => {
  it('übernimmt GPS, Genauigkeit, Blickrichtung und Datum aus einem Handyfoto', async () => {
    // Handyfoto nachgestellt: Kameradaten und Aufnahmezeit im EXIF, GPS im GPS-Bereich
    const phone = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#777' } })
      .jpeg()
      .withExif({
        IFD0: { Make: 'Handy', Model: 'X', DateTime: '2027:01:14 08:15:00' },
        IFD2: { DateTimeOriginal: '2027:01:13 07:00:00' },
        IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '49/1 27/1 1422/100', GPSLongitudeRef: 'E', GPSLongitude: '11/1 4/1 3918/100' }
      })
      .toBuffer();
    const info = extractSourceInfo(new Uint8Array(phone));
    expect(info.hasGps).toBe(true);
    expect(info.lat).toBeCloseTo(49 + 27 / 60 + 14.22 / 3600, 5);
    expect(info.lon).toBeCloseTo(11 + 4 / 60 + 39.18 / 3600, 5);
    expect(info.date).toBe('2027-01-13'); // Aufnahmezeit vor Dateizeit, ohne Uhrzeit
    expect(info.capturedAt).toBe('2027:01:13 07:00:00'); // nur zum Erkennen doppelter Fotos
    expect(sourceFingerprint(info)).toBe(`2027:01:13 07:00:00|${info.lat.toFixed(6)}|${info.lon.toFixed(6)}|-`);
  });

  it('ohne GPS oder bei kaputter Datei: keine Position', async () => {
    expect(extractSourceInfo(await plainJpeg()).hasGps).toBe(false);
    expect(extractSourceInfo(new Uint8Array([1, 2, 3]))).toMatchObject({ hasGps: false, lat: null, date: null });
  });

  it('Position 0/0 gilt als fehlend', async () => {
    expect(extractSourceInfo(await gpsJpeg({ lat: 0, lon: 0 })).hasGps).toBe(false);
  });

  it('EXIF-Datum', () => {
    expect(exifDateToIso('2027:01:14 08:15:00')).toBe('2027-01-14');
    expect(exifDateToIso('0000:00:00 00:00:00')).toBeNull();
    expect(exifDateToIso(undefined)).toBeNull();
  });
});

describe('Geometrie der Schwärzflächen', () => {
  it('verkleinert auf 1600 px, vergrößert nie', () => {
    expect(outputSize(4032, 3024)).toMatchObject({ width: 1600, height: 1200 });
    expect(outputSize(3024, 4032)).toMatchObject({ width: 1200, height: 1600 });
    expect(outputSize(800, 600)).toMatchObject({ width: 800, height: 600, scale: 1 });
  });

  it('Rechteck aus Eckpunkten, begrenzt und mit Mindestgröße', () => {
    expect(rectFromPoints(100, 80, 20, 10, 800, 600)).toEqual({ x: 20, y: 10, w: 80, h: 70 });
    expect(rectFromPoints(-50, -50, 30, 30, 800, 600)).toEqual({ x: 0, y: 0, w: 30, h: 30 });
    expect(rectFromPoints(10, 10, 12, 40, 800, 600)).toBeNull();
  });

  it('beim Verkleinern wird die Fläche nie kleiner als das Original', () => {
    const [r] = scaleRects([{ x: 101, y: 51, w: 33, h: 17 }], 0.3968);
    expect(r.x).toBeLessThanOrEqual(101 * 0.3968);
    expect(r.y).toBeLessThanOrEqual(51 * 0.3968);
    expect(r.x + r.w).toBeGreaterThanOrEqual(134 * 0.3968);
    expect(r.y + r.h).toBeGreaterThanOrEqual(68 * 0.3968);
  });
});

describe('Speichern', () => {
  it('verlangt Art, Position und vollständige Checkliste', () => {
    expect(validateBeforeSave({ kind: 'fire_hydrant', lat: 49.45, lon: 11.07, checklist: allChecked })).toEqual([]);
    expect(validateBeforeSave({ kind: 'fire_hydrant', lat: 49.45, lon: 11.07, checklist: allChecked, width: 640, height: 480 })).toEqual([]);
    expect(validateBeforeSave({ kind: 'fire_hydrant', lat: 49.45, lon: 11.07, checklist: allChecked, width: 360, height: 480 })).toEqual([
      'Foto zu klein (360×480 px, mindestens 640 px an der langen Seite). Bitte das Original statt einer verkleinerten Kopie wählen.'
    ]);
    const e = validateBeforeSave({ kind: 'x', lat: null, lon: null, checklist: { persons: true } });
    expect(e).toHaveLength(4);
    expect(e[2]).toMatch(/3 offen/); // Rechtebestätigung zählt extra
    expect(e[3]).toMatch(/selbst aufgenommen/);
  });
  it('Rechtebestätigung ist Pflicht und nie vorausgefüllt gedacht', () => {
    const rights = CHECKLIST_DE.find((c) => c.id === 'rights');
    expect(rights).toMatchObject({ confirm: true });
    expect(rights.text).toMatch(/selbst aufgenommen.*Lizenz/);
    const { rights: _, ...rest } = allChecked;
    expect(validateBeforeSave({ kind: 'fire_hydrant', lat: 49.45, lon: 11.07, checklist: rest })).toEqual([
      expect.stringMatching(/selbst aufgenommen/)
    ]);
  });

  it('finalizeJpeg: Ergebnis besteht die Builder-Prüfung und enthält nur erlaubte Felder', async () => {
    const canvasLike = await plainJpeg(1600, 1200); // so liefert canvas.toBlob ein JPEG (nur JFIF)
    const out = finalizeJpeg(canvasLike, { lat: 49.45395, lon: 11.07755, accuracyM: 6, bearingDeg: 12, date: '2027-01-14' });
    expect(checkPhotoMetadata(out).errors).toEqual([]);
    const meta = readJpegMetadata(out);
    expect(meta.orientation).toBe(1);
    expect(meta.lat).toBeCloseTo(49.45395, 6);
    const all = await exifr.parse(Buffer.from(out), { ifd0: true, exif: true, gps: true, translateKeys: true });
    expect(all.Make).toBeUndefined();
    expect(all.DateTimeOriginal).toBeUndefined();
    expect(all.GPSDateStamp).toBe('2027:01:14');
    expect(all.GPSTimeStamp).toBeUndefined();
  });

  it('finalizeJpeg ohne optionale Felder', async () => {
    const out = finalizeJpeg(await plainJpeg(1000, 800), { lat: 49.45, lon: 11.07, accuracyM: null, bearingDeg: null, date: null });
    expect(checkPhotoMetadata(out).ok).toBe(true);
  });

  it('finalizeJpeg lehnt kaputte Daten ab', () => {
    expect(() => finalizeJpeg(new Uint8Array([1, 2, 3]), { lat: 49, lon: 11 })).toThrow();
  });

  it('Dateiname ohne Originalnamen', () => {
    const n = suggestFileName('fire_hydrant', '2027-01-14', new Uint8Array([1, 2, 3]));
    expect(n).toMatch(/^fire_hydrant-2027-01-14-[0-9a-f]{8}\.jpg$/);
    expect(suggestFileName('defibrillator', null, new Uint8Array([1]))).toMatch(/^defibrillator-ohne-datum-/);
    // Jedes Byte zählt (früher nur jedes n-te: geänderte GPS-Bytes fielen durch, 11.12.2026)
    const big = new Uint8Array(500000).map((_, k) => k % 251);
    const changed = big.slice();
    changed[12345] ^= 1;
    expect(suggestFileName('fire_hydrant', '2026-12-11', changed)).not.toBe(suggestFileName('fire_hydrant', '2026-12-11', big));
  });

  it('Koordinaten von Hand', () => {
    expect(parseLatLonText('49.45395, 11.07755')).toEqual({ lat: 49.45395, lon: 11.07755 });
    expect(parseLatLonText('49,45395 11,07755')).toEqual({ lat: 49.45395, lon: 11.07755 });
    expect(parseLatLonText('49,45395, 11,07755')).toEqual({ lat: 49.45395, lon: 11.07755 });
    expect(parseLatLonText('irgendwo')).toBeNull();
    expect(parseLatLonText('95, 11')).toBeNull();
  });
});

describe('Einreichen über GitHub', () => {
  it('parseRepo nimmt konto/repo und kopierte URLs, sonst null', () => {
    expect(parseRepo('ff-rollhofen/fotos-quelle')).toBe('ff-rollhofen/fotos-quelle');
    expect(parseRepo(' https://github.com/ff-rollhofen/fotos-quelle.git/ ')).toBe('ff-rollhofen/fotos-quelle');
    for (const bad of ['', 'ff-rollhofen', '../x', 'a/..', 'a/b/c', 'a b/c', 'https://evil.example/a/b', null]) expect(parseRepo(bad)).toBeNull();
  });

  it('githubUploadUrl zeigt auf den Ordner der Art', () => {
    expect(githubUploadUrl('ff-rollhofen/fotos-quelle', 'fire_hydrant')).toBe('https://github.com/ff-rollhofen/fotos-quelle/upload/main/photos/fire_hydrant');
    expect(() => githubUploadUrl('x', 'fire_hydrant')).toThrow();
    expect(() => githubUploadUrl('a/b', '../auto')).toThrow();
    expect(() => githubUploadUrl('a/b', 'fire_hydrant', '../x')).toThrow();
  });
});

describe('Sammelmodus', () => {
  it('summarizeBatch zählt und gruppiert gespeicherte Fotos je Art (Reihenfolge wie KINDS)', () => {
    const s = summarizeBatch([
      { status: 'done', kind: 'fire_station', savedName: 'fire_station-a.jpg' },
      { status: 'done', kind: 'fire_hydrant', savedName: 'fire_hydrant-a.jpg' },
      { status: 'skipped', kind: 'fire_hydrant', savedName: null },
      { status: 'open', kind: null },
      { status: 'done', kind: 'fire_hydrant', savedName: 'fire_hydrant-b.jpg' },
      { status: 'sent', kind: 'fire_hydrant', savedName: 'fire_hydrant-c.jpg' }
    ]);
    expect(s).toMatchObject({ total: 6, done: 3, sent: 1, skipped: 1, duplicate: 0, open: 1 });
    expect(s.byKind).toEqual([
      { kind: 'fire_hydrant', label: 'Hydrant', names: ['fire_hydrant-a.jpg', 'fire_hydrant-b.jpg'] },
      { kind: 'fire_station', label: 'Feuerwache', names: ['fire_station-a.jpg'] }
    ]);
  });

  it('summarizeBatch ohne gespeicherte Fotos: keine Gruppen', () => {
    expect(summarizeBatch([{ status: 'open' }]).byKind).toEqual([]);
  });
});

describe('Arten', () => {
  it('Ansaugpunkt ist eine Art mit deutschem Namen', () => {
    expect(KINDS).toContain('suction_point');
    for (const k of KINDS) {
      expect(KIND_LABELS_DE[k]).toBeTruthy();
      expect(MAX_PHOTOS_PER_OBJECT[k]).toBeGreaterThan(0);
    }
    expect(KIND_LABELS_DE.suction_point).toBe('Ansaugpunkt');
  });

  it('Zisterne ist eine Art mit deutschem Namen und 3 Fotos je Objekt', () => {
    expect(KINDS).toContain('water_tank');
    expect(KIND_LABELS_DE.water_tank).toBe('Zisterne');
    expect(MAX_PHOTOS_PER_OBJECT.water_tank).toBe(3);
    expect(objectLimitMessage('water_tank', 2, 1)).toMatch(/Zisterne.*Mehr als 3/);
  });
});

describe('Doppelte Fotos', () => {
  it('Serienbilder (gleiche Sekunde) und andere Blickrichtung ergeben verschiedene Fingerabdrücke', () => {
    const base = { capturedAt: '2026:12:07 10:00:00', hasGps: true, lat: 49.5422641, lon: 11.3394861, bearingDeg: 33.3 };
    const fp = sourceFingerprint(base);
    expect(sourceFingerprint({ ...base, capturedAt: '2026:12:07 10:00:00.512' })).not.toBe(fp);
    expect(sourceFingerprint({ ...base, bearingDeg: 34 })).not.toBe(fp);
    expect(sourceFingerprint({ ...base, lat: base.lat + 0.000002 })).not.toBe(fp);
    expect(sourceFingerprint({ ...base })).toBe(fp); // dasselbe Foto in anderer Form
  });

  it('liest Sekundenbruchteile der Aufnahme mit', async () => {
    const jpg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#777' } })
      .jpeg()
      .withExif({ IFD2: { DateTimeOriginal: '2026:12:07 10:00:00', SubSecTimeOriginal: '512' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '49/1 32/1 3215/100', GPSLongitudeRef: 'E', GPSLongitude: '11/1 20/1 2215/100' } })
      .toBuffer();
    expect(extractSourceInfo(new Uint8Array(jpg)).capturedAt).toBe('2026:12:07 10:00:00.512');
  });

  it('ohne Zeitpunkt oder Position kein Fingerabdruck', () => {
    expect(sourceFingerprint({ capturedAt: null, hasGps: true, lat: 1, lon: 2 })).toBeNull();
    expect(sourceFingerprint({ capturedAt: '2026:12:07 10:00:00', hasGps: false })).toBeNull();
  });

  it('erkennt gleiche Datei, gleiches Foto in anderer Form und schon Eingereichtes; das erste bleibt', () => {
    const items = [
      { sha: 'a', fingerprint: 'f1' },
      { sha: 'b', fingerprint: 'f2' },
      { sha: 'a', fingerprint: 'f1' }, // gleiche Datei zweimal gewählt
      { sha: 'c', fingerprint: 'f2' }, // dasselbe Foto als JPEG-Kopie
      { sha: 'd', fingerprint: null },
      { sha: 'e', fingerprint: 'f9' }, // auf diesem Gerät schon eingereicht
      { sha: null, fingerprint: null }
    ];
    expect(findDuplicates(items, { sha: new Set(['x']), fingerprint: new Set(['f9']) })).toEqual([
      { index: 2, reason: 'same-file', of: 0 },
      { index: 3, reason: 'same-photo', of: 1 },
      { index: 5, reason: 'submitted', of: null }
    ]);
    expect(findDuplicates([{ sha: null, fingerprint: null }, { sha: null, fingerprint: null }])).toEqual([]);
  });
});

describe('Höchstzahl je Objekt', () => {
  const at = { lat: 49.548, lon: 11.34, kind: 'fire_hydrant' };
  it('zählt nur dieselbe Art im Umkreis', () => {
    const others = [
      { lat: 49.54805, lon: 11.34, kind: 'fire_hydrant' }, // 6 m
      { lat: 49.5482, lon: 11.34, kind: 'fire_hydrant' }, // 22 m
      { lat: 49.5484, lon: 11.34, kind: 'fire_hydrant' }, // 44 m: anderes Objekt
      { lat: 49.548, lon: 11.34, kind: 'suction_point' }
    ];
    expect(countAtObject(at, others)).toBe(2);
    expect(countAtObject({ ...at, lat: null }, others)).toBe(0);
  });

  it('meldet erst ab der Höchstzahl, Wachen dürfen mehr', () => {
    expect(objectLimitMessage('fire_hydrant', 1, 1)).toBeNull();
    expect(objectLimitMessage('fire_hydrant', 2, 1)).toMatch(/schon 3 Fotos \(2 veröffentlicht, 1 in dieser Sammlung\)/);
    expect(objectLimitMessage('fire_station', 3, 1)).toBeNull();
    expect(objectLimitMessage('fire_station', 5, 0)).toMatch(/Mehr als 5/);
  });
});
