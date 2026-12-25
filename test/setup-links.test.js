import { expect, it } from 'vitest';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setupLinks } from '../scripts/setup-links.mjs';

it('builds QR downloads for unique public source mappings only', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oop-qr-'));
  try {
    const html = await setupLinks([{ sourceRepo: 'Ex/Photos', name: '<script>' }, {},
      { test: true, sourceRepo: 'abc/test' }, { sourceRepo: 'a/b' }, { sourceRepo: 'A/B' },
      { sourceRepo: 'a/b?secret=1' }], dir);
    expect(html).toContain('https://hydrantenjaeger.de/#setup=ex/photos');
    expect(html).not.toContain('<script>');
    expect(await readdir(dir)).toEqual(['setup-ex~photos.png']);
  } finally {
    await rm(dir, { recursive: true });
  }
});
