import exifr from 'exifr';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { buildExifSegment, checkPhotoMetadata, parseJpeg, readJpegMetadata, rewriteJpeg } from '../packages/core/jpeg-exif.js';
import { ascii, gpsJpeg, insertSegment, plainJpeg } from './helpers.js';

const INFO = { lat: 49.453912, lon: 11.077534, accuracyM: 4.5, bearingDeg: 137.25, date: '2027-01-14', orientation: 1 };

describe('EXIF schreiben und lesen', () => {
  it('schreibt GPS so, dass eine fremde Bibliothek (exifr) es lesen kann', async () => {
    const jpeg = await gpsJpeg(INFO);
    const gps = await exifr.gps(Buffer.from(jpeg));
    expect(gps.latitude).toBeCloseTo(INFO.lat, 6);
    expect(gps.longitude).toBeCloseTo(INFO.lon, 6);
    const all = await exifr.parse(Buffer.from(jpeg), { gps: true, ifd0: true, exif: true, translateKeys: true });
    expect(all.GPSImgDirection).toBeCloseTo(137.25, 2);
    expect(all.GPSHPositioningError).toBeCloseTo(4.5, 1);
    expect(all.GPSDateStamp).toBe('2027:01:14');
    expect(all.Make).toBeUndefined();
    expect(all.DateTimeOriginal).toBeUndefined();
  });

  it('liest die eigenen Felder zurück', async () => {
    const meta = readJpegMetadata(await gpsJpeg(INFO));
    expect(meta.lat).toBeCloseTo(INFO.lat, 6);
    expect(meta.lon).toBeCloseTo(INFO.lon, 6);
    expect(meta.accuracyM).toBe(4.5);
    expect(meta.bearingDeg).toBe(137.25);
    expect(meta.date).toBe('2027-01-14');
    expect(meta.jpeg.width).toBe(800);
    expect(meta.jpeg.height).toBe(600);
  });

  it('Süd- und Westhalbkugel', async () => {
    const meta = readJpegMetadata(await gpsJpeg({ lat: -33.8568, lon: -70.6483 }));
    expect(meta.lat).toBeCloseTo(-33.8568, 6);
    expect(meta.lon).toBeCloseTo(-70.6483, 6);
  });

  it('das Bild bleibt nach dem Umschreiben dekodierbar', async () => {
    const jpeg = await gpsJpeg(INFO, [640, 480]);
    const m = await sharp(jpeg).metadata();
    expect([m.width, m.height]).toEqual([640, 480]);
  });

  it('lehnt ungültige Eingaben ab', () => {
    expect(() => buildExifSegment({ lat: 91, lon: 0 })).toThrow();
    expect(() => buildExifSegment({ lat: 49, lon: 11, date: '14.01.2027' })).toThrow();
  });
});

describe('Metadaten-Prüfung', () => {
  it('sauberes Foto mit GPS ist erlaubt', async () => {
    const r = checkPhotoMetadata(await gpsJpeg(INFO));
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('Foto ohne GPS wird abgelehnt', async () => {
    const r = checkPhotoMetadata(await plainJpeg());
    expect(r.ok).toBe(false);
    expect(r.errors.join()).toMatch(/GPS/);
  });

  it('Kameradaten werden abgelehnt', async () => {
    const buf = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#888' } })
      .jpeg()
      .withExif({ IFD0: { Make: 'TestKamera', Model: 'X1' }, IFD2: { DateTimeOriginal: '2027:01:14 08:15:00' } })
      .toBuffer();
    const r = checkPhotoMetadata(new Uint8Array(buf));
    expect(r.ok).toBe(false);
    expect(r.errors.join()).toMatch(/0x010f|Kamerabereich/);
  });

  it('XMP, Kommentar, IPTC und angehängte Daten werden abgelehnt', async () => {
    const base = await gpsJpeg(INFO);
    const xmp = insertSegment(base, 0xe1, ascii('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>'));
    const com = insertSegment(base, 0xfe, ascii('Aufgenommen von Max'));
    const iptc = insertSegment(base, 0xed, ascii('Photoshop 3.0\0'));
    const trailing = new Uint8Array([...base, 0xff, 0xd8, 0xff, 0xd9]);
    expect(checkPhotoMetadata(xmp).errors.join()).toMatch(/xmp/);
    expect(checkPhotoMetadata(com).errors.join()).toMatch(/comment/);
    expect(checkPhotoMetadata(iptc).errors.join()).toMatch(/iptc/);
    expect(checkPhotoMetadata(trailing).errors.join()).toMatch(/nach Bildende/);
  });

  it('eingebettetes EXIF-Vorschaubild wird abgelehnt', async () => {
    // EXIF mit IFD1-Verweis: letzter "nächstes IFD"-Zeiger von IFD0 auf das GPS-IFD umbiegen
    const seg = buildExifSegment(INFO);
    const tiff = 4 + 6; // Marker+Länge+"Exif\0\0"
    const ifd0Count = (seg[tiff + 8] << 8) | seg[tiff + 9];
    const nextPos = tiff + 8 + 2 + ifd0Count * 12;
    seg.set([0, 0, 0, 8], nextPos); // zeigt auf IFD0 selbst → "es gibt ein IFD1"
    const jpeg = rewriteJpeg(await plainJpeg(), seg);
    expect(checkPhotoMetadata(jpeg).errors.join()).toMatch(/Vorschaubild/);
  });

  it('rewriteJpeg entfernt alles außer dem neuen EXIF', async () => {
    let dirty = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#468' } })
      .jpeg()
      .withExif({ IFD0: { Make: 'TestKamera' } })
      .toBuffer();
    dirty = insertSegment(new Uint8Array(dirty), 0xfe, ascii('Kommentar'));
    dirty = insertSegment(dirty, 0xe1, ascii('http://ns.adobe.com/xap/1.0/\0<x/>'));
    dirty = new Uint8Array([...dirty, 1, 2, 3]);
    const clean = rewriteJpeg(dirty, buildExifSegment(INFO));
    const r = checkPhotoMetadata(clean);
    expect(r.errors).toEqual([]);
    expect(parseJpeg(clean).segments.filter((s) => s.kind === 'exif')).toHaveLength(1);
  });

  it('kaputte Dateien führen zu Fehlern statt Abstürzen', () => {
    expect(checkPhotoMetadata(new Uint8Array([1, 2, 3])).ok).toBe(false);
    expect(checkPhotoMetadata(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff])).ok).toBe(false);
  });
});
