import Ajv2020 from 'ajv/dist/2020.js';
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { bboxIntersects } from '../packages/core/geo.js';

const json = async (p) => JSON.parse(await readFile(new URL(p, import.meta.url), 'utf8'));
const ajv = new Ajv2020({ allErrors: true, strict: false });

describe('Registry und Vorlagen', () => {
  it('registry/publishers.json passt zum Schema', async () => {
    const validate = ajv.compile(await json('../schema/registry.schema.json'));
    const registry = await json('../registry/publishers.json');
    expect(validate(registry), JSON.stringify(validate.errors)).toBe(true);
  });

  it('publisher.json in Vorlage und Beispiel passen zum Schema', async () => {
    const validate = ajv.compile(await json('../schema/publisher.schema.json'));
    for (const p of ['../template/publisher.json', '../examples/test-source/publisher.json']) {
      expect(validate(await json(p)), `${p}: ${JSON.stringify(validate.errors)}`).toBe(true);
    }
  });

  it('Registry-Eintrag des Testverzeichnisses ist als Test markiert und liegt in Nürnberg', async () => {
    const registry = await json('../registry/publishers.json');
    const test = registry.publishers.find((p) => p.url.endsWith('/examples/test/'));
    expect(test.test).toBe(true);
    expect(bboxIntersects(test.bbox, [11.07, 49.45, 11.09, 49.46])).toBe(true);
  });

  it('Rollhofen ist eingetragen, kein Test, Gebiet um Neunkirchen am Sand', async () => {
    const registry = await json('../registry/publishers.json');
    const r = registry.publishers.find((p) => p.url === 'https://ff-rollhofen.github.io/fotos/');
    expect(r.test).toBeUndefined();
    // Gebiet der bisher veröffentlichten Fotos (Manifest vom 07.12.2026) muss darin liegen
    const [w, s, e, n] = r.bbox;
    expect(w <= 11.3357 && s <= 49.538967 && e >= 11.344706 && n >= 49.555764).toBe(true);
  });
});
