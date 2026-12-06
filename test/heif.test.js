import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { isHeif, readHeifMetadata } from '../packages/core/heif.js';
import { extractSourceInfo } from '../packages/redact/core.js';
import { plainJpeg } from './helpers.js';

// AVIF nutzt denselben HEIF-Container wie HEIC vom iPhone (EXIF als eigenes Item).
async function heifWithGps(exif) {
  const buf = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#556' } }).avif({ quality: 40 }).withExif(exif).toBuffer();
  return new Uint8Array(buf);
}

const GPS = {
  IFD0: { Make: 'Apple', Model: 'iPhone' },
  IFD2: { DateTimeOriginal: '2027:01:13 07:00:00' },
  IFD3: {
    GPSLatitudeRef: 'N', GPSLatitude: '49/1 27/1 1422/100',
    GPSLongitudeRef: 'E', GPSLongitude: '11/1 4/1 3918/100',
    GPSImgDirectionRef: 'T', GPSImgDirection: '215/1',
    GPSHPositioningError: '47/10'
  }
};

describe('HEIF (HEIC/AVIF)', () => {
  it('erkennt den Container', async () => {
    expect(isHeif(await heifWithGps(GPS))).toBe(true);
    expect(isHeif(await plainJpeg())).toBe(false);
    expect(isHeif(new Uint8Array(4))).toBe(false);
  });

  it('liest GPS, Blickrichtung, Genauigkeit aus dem EXIF-Item', async () => {
    const m = readHeifMetadata(await heifWithGps(GPS));
    expect(m.lat).toBeCloseTo(49 + 27 / 60 + 14.22 / 3600, 6);
    expect(m.lon).toBeCloseTo(11 + 4 / 60 + 39.18 / 3600, 6);
    expect(m.bearingDeg).toBe(215);
    expect(m.accuracyM).toBeCloseTo(4.7, 5);
  });

  it('extractSourceInfo nimmt HEIF wie JPEG', async () => {
    const s = extractSourceInfo(await heifWithGps(GPS));
    expect(s.hasGps).toBe(true);
    expect(s.date).toBe('2027-01-13');
  });

  it('HEIF ohne GPS → keine Position, kaputt → kein Absturz', async () => {
    expect(extractSourceInfo(await heifWithGps({ IFD0: { Make: 'Apple' } })).hasGps).toBe(false);
    const broken = (await heifWithGps(GPS)).slice(0, 60);
    expect(extractSourceInfo(broken).hasGps).toBe(false);
  });
});
