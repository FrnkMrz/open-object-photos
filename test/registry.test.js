import Ajv2020 from 'ajv/dist/2020.js';
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { bboxIntersects } from '../packages/core/geo.js';

const json = async (p) => JSON.parse(await readFile(new URL(p, import.meta.url), 'utf8'));
const ajv = new Ajv2020({ allErrors: true, strict: false });

describe('Registry und Vorlagen', () => {
  it('Schema: Gebiet ist freiwillig, wenn es da ist, aber vollständig', async () => {
    const validate = ajv.getSchema('https://frnkmrz.github.io/open-object-photos/schema/registry.schema.json') ?? ajv.compile(await json('../schema/registry.schema.json'));
    const reg = (p) => ({ format: 'open-object-photos-registry/1', publishers: [p] });
    expect(validate(reg({ name: 'FF X', url: 'https://x.example.org/fotos/' }))).toBe(true);
    expect(validate(reg({ name: 'FF X', url: 'https://x.example.org/fotos/', bbox: [1, 2, 3] }))).toBe(false);
    expect(validate(reg({ name: 'FF X', url: 'https://x.example.org/fotos/', sourceRepo: 'owner/photos' }))).toBe(true);
    expect(validate(reg({ name: 'FF X', url: 'https://x.example.org/fotos/', sourceRepo: 'owner' }))).toBe(false);
  });

  it('registry/publishers.json passt zum Schema', async () => {
    const validate = ajv.getSchema('https://frnkmrz.github.io/open-object-photos/schema/registry.schema.json') ?? ajv.compile(await json('../schema/registry.schema.json'));
    const registry = await json('../registry/publishers.json');
    expect(validate(registry), JSON.stringify(validate.errors)).toBe(true);
  });

  it('publisher.json in Vorlage und Beispiel passen zum Schema', async () => {
    const validate = ajv.compile(await json('../schema/publisher.schema.json'));
    for (const p of ['../template/publisher.json', '../examples/test-source/publisher.json', '../examples/walk-source/publisher.json']) {
      expect(validate(await json(p)), `${p}: ${JSON.stringify(validate.errors)}`).toBe(true);
    }
  });

  it('Registry-Eintrag des Testverzeichnisses ist als Test markiert und liegt in Nürnberg', async () => {
    const registry = await json('../registry/publishers.json');
    const test = registry.publishers.find((p) => p.url.endsWith('/examples/test/'));
    expect(test.test).toBe(true);
    expect(bboxIntersects(test.bbox, [11.07, 49.45, 11.09, 49.46])).toBe(true);
  });

  it('lädt das Rollhofener Verzeichnis im veröffentlichten Gebiet und spart den Abruf anderswo', async () => {
    const registry = await json('../registry/publishers.json');
    const r = registry.publishers.find((p) => p.url === 'https://ff-rollhofen.github.io/fotos/');
    expect(r.test).toBeUndefined();
    expect(bboxIntersects(r.bbox, [11.039669, 49.429, 11.360794, 49.574])).toBe(true);
    expect(bboxIntersects(r.bbox, [13.3, 52.4, 13.5, 52.6])).toBe(false);
    expect(r.sourceRepo).toBe('ff-rollhofen/fotos-quelle');
  });
});
