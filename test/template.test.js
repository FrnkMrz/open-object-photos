import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

const wf = (name) => readFile(new URL(`../template/.github/workflows/${name}`, import.meta.url), 'utf8');

describe('Vorlage: Workflows', () => {
  it('Werkzeug fest gepinnt (Tag oder Commit), nie main, in beiden Workflows gleich', async () => {
    const refs = [];
    for (const name of ['check.yml', 'publish.yml']) {
      const text = await wf(name);
      const m = /repository: FrnkMrz\/open-object-photos\n(?:\s*#.*\n)*\s*ref: (\S+)/.exec(text);
      expect(m, name).toBeTruthy();
      expect(m[1]).toMatch(/^(v\d+\.\d+\.\d+|[0-9a-f]{40})$/);
      refs.push(m[1]);
    }
    expect(refs[0]).toBe(refs[1]);
  });

  it('check.yml läuft nicht zusätzlich auf main', async () => {
    const text = await wf('check.yml');
    const on = /\non:\n([\s\S]*?)\n\S/.exec(text)[1];
    expect(on).toMatch(/pull_request/);
    expect(on).not.toMatch(/push/);
  });

  it('Caches eingebunden', async () => {
    expect(await wf('check.yml')).toMatch(/--scan-cache/);
    const pub = await wf('publish.yml');
    expect(pub).toMatch(/--approval-cache/);
    expect(pub).toMatch(/--scan-cache/);
    expect(pub).toMatch(/restore-keys: oop-cache-publish-/);
  });
});
