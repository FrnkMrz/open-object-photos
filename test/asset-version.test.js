import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { versionAssets, versionHtml, versionJs } from '../scripts/asset-version.mjs';

describe('versionJs', () => {
  it('versieht relative Imports und URL-Pfade', () => {
    const src = `import { a } from './a.js';\nimport b from "../b/c.mjs";\nconst u = new URL('./v/x.mjs', import.meta.url);`;
    expect(versionJs(src, 'abc')).toBe(
      `import { a } from './a.js?v=abc';\nimport b from "../b/c.mjs?v=abc";\nconst u = new URL('./v/x.mjs?v=abc', import.meta.url);`
    );
  });
  it('lässt Pakete, absolute URLs und schon versionierte Pfade in Ruhe', () => {
    const src = `import x from 'vitest';\nfetch('https://a.example/b.js');\nimport y from './y.js?v=1';\nconst j = 'manifest.json';`;
    expect(versionJs(src, 'abc')).toBe(src);
  });
});

describe('versionHtml', () => {
  it('versieht nur relative Skripte und Stile', () => {
    const src = `<link rel="stylesheet" href="a.css" /><script type="module" src="a.js"></script>
<a href="upload/">x</a><a href="https://x.example/a.js">y</a><link href="//cdn.example/b.css">`;
    expect(versionHtml(src, 'abc')).toBe(`<link rel="stylesheet" href="a.css?v=abc" /><script type="module" src="a.js?v=abc"></script>
<a href="upload/">x</a><a href="https://x.example/a.js">y</a><link href="//cdn.example/b.css">`);
  });
});

describe('versionAssets', () => {
  let dir;
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('Version hängt am Inhalt, fremder Code bleibt unverändert', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'oop-ver-'));
    await mkdir(path.join(dir, 'vendor'));
    await writeFile(path.join(dir, 'index.html'), '<script src="a.js"></script>');
    await writeFile(path.join(dir, 'a.js'), "import './b.js';");
    await writeFile(path.join(dir, 'b.js'), 'export {};');
    await writeFile(path.join(dir, 'vendor/x.mjs'), "import './y.js';");
    const keep = (p) => p.startsWith(path.join(dir, 'vendor') + path.sep);
    const v1 = await versionAssets(dir, { keep });
    expect(v1).toMatch(/^[0-9a-f]{10}$/);
    expect(await readFile(path.join(dir, 'index.html'), 'utf8')).toBe(`<script src="a.js?v=${v1}"></script>`);
    expect(await readFile(path.join(dir, 'a.js'), 'utf8')).toBe(`import './b.js?v=${v1}';`);
    expect(await readFile(path.join(dir, 'vendor/x.mjs'), 'utf8')).toBe("import './y.js';");

    await writeFile(path.join(dir, 'b.js'), 'export const x = 1;');
    await writeFile(path.join(dir, 'a.js'), "import './b.js';");
    expect(await versionAssets(dir, { keep })).not.toBe(v1);
  });
});
