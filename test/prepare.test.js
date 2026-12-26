import sharp from 'sharp';
import { afterEach, expect, it, vi } from 'vitest';
import { preparePhoto } from '../packages/redact/prepare.js';
import { checkPhotoMetadata } from '../packages/core/jpeg-exif.js';

const inputs = {
  bitmap: { width: 2400, height: 1600 }, kind: 'defibrillator',
  info: { lat: 48.1, lon: 11.5, date: '2026-12-25' },
  rects: [{ x: 9, y: 12, w: 60, h: 90 }],
  checklist: { persons: true, plates: true, addresses: true, object: true, rights: true }
};
afterEach(() => vi.unstubAllGlobals());

it('produces a reviewed AED file with the same metadata rules as the builder', async () => {
  const ctx = { drawImage: vi.fn(), fillRect: vi.fn() };
  const jpeg = await sharp({ create: { width: 1600, height: 1067, channels: 3, background: 'white' } })
    .withExif({ IFD0: { Make: 'Example device' } }).jpeg().toBuffer();
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx, toBlob: fn => fn(new Blob([jpeg])) }) });
  const result = await preparePhoto(inputs);
  expect(result.kind).toBe('defibrillator');
  expect(result.name).toMatch(/^defibrillator-2026-12-25-.*\.jpg$/);
  expect(ctx.fillRect).toHaveBeenCalledWith(6, 8, 40, 60);
  expect(checkPhotoMetadata(result.bytes).ok).toBe(true);
  expect(Buffer.from(result.bytes).includes('Example device')).toBe(false);
});
it('writes the object position only when given', async () => {
  const jpeg = await sharp({ create: { width: 1600, height: 1067, channels: 3, background: 'white' } }).jpeg().toBuffer();
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ drawImage() {}, fillRect() {} }), toBlob: fn => fn(new Blob([jpeg])) }) });
  const meta = async info => checkPhotoMetadata((await preparePhoto({ ...inputs, info })).bytes).meta;
  expect((await meta(inputs.info)).object).toBeNull();
  const { object } = await meta({ ...inputs.info, object: { lat: 48.101, lon: 11.501 } });
  expect(object.lat).toBeCloseTo(48.101, 6);
  expect(object.lon).toBeCloseTo(11.501, 6);
});
it.each([
  { info: { ...inputs.info, object: { lat: 11.5, lon: 48.1 } } },
  { checklist: { ...inputs.checklist, rights: 'false' } },
  { checklist: { ...inputs.checklist, plates: false } },
  { kind: 'other' }, { info: { lat: 0, lon: 0 } },
  { info: { ...inputs.info, date: '2026-02-31' } },
  { rects: [{ x: -1, y: 12, w: 60, h: 90 }] },
  { bitmap: { width: 30, height: 40 } }
])('rejects invalid input before drawing', async change => {
  const createElement = vi.fn();
  vi.stubGlobal('document', { createElement });
  await expect(preparePhoto({ ...inputs, ...change })).rejects.toThrow();
  expect(createElement).not.toHaveBeenCalled();
});
