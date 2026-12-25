import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

// All assets in one local file. No photo server, GitHub client or external imports.
const root = new URL('../examples/aed/', import.meta.url);
const out = new URL('../dist/aed/', import.meta.url);
const read = file => readFile(new URL(file, root), 'utf8');
const js = (await build({ entryPoints: ['examples/aed/app.js'], bundle: true, write: false,
  format: 'esm', minify: true, charset: 'utf8' })).outputFiles[0].text;
const css = await read('style.css');
const digest = text => "'sha256-" + createHash('sha256').update(text).digest('base64') + "'";
const html = (await read('index.html'))
  .replace("script-src 'self'", 'script-src ' + digest(js))
  .replace("style-src 'self'", 'style-src ' + digest(css))
  .replace('<link rel="stylesheet" href="style.css">', () => '<style>' + css + '</style>')
  .replace('<script type="module" src="app.js"></script>', () => '<script type="module">' + js + '</script>');
await mkdir(out, { recursive: true });
await writeFile(new URL('index.html', out), html);
