import { describe, expect, it } from 'vitest';
import { renderIndexPage } from '../packages/publish/index-page.js';

const manifest = {
  publisher: 'FF <Musterdorf>',
  contact: 'mail@example.org',
  license: 'CC0-1.0',
  licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
  zoom: 18,
  updated: '2026-12-07T17:10:00Z'
};

describe('Startseite des Fotoverzeichnisses', () => {
  it('zeigt alle Fotos mit Vorschau, Art, Datum und Kartenlink, neueste zuerst', () => {
    const html = renderIndexPage(manifest, [
      { cell: '1/2', photos: [{ id: 'aa', kind: 'fire_hydrant', lat: 49.5, lon: 11.3, date: '2026-12-05' }] },
      { cell: '1/3', photos: [{ id: 'bb', kind: 'suction_point', lat: 49.6, lon: 11.4, date: '2026-12-06' }] }
    ]);
    expect(html).toContain('<a href="z18/1/2/aa.jpg"><img src="z18/1/2/aa.thumb.webp"');
    expect(html).toContain('https://openfiremap.org/#19/49.5/11.3');
    expect(html).toContain('2 (1 × Ansaugpunkt, 1 × Hydrant)');
    expect(html.indexOf('bb.thumb')).toBeLessThan(html.indexOf('aa.thumb'));
  });
  it('maskiert Texte, verlinkt nur E-Mail oder https', () => {
    const html = renderIndexPage({ ...manifest, contact: 'javascript:alert(1)', licenseUrl: 'javascript:x' }, []);
    expect(html).toContain('FF &lt;Musterdorf&gt;');
    expect(html).not.toContain('href="javascript');
    expect(html).toContain('Noch keine Fotos veröffentlicht.');
    expect(renderIndexPage(manifest, [])).toContain('href="mailto:mail@example.org"');
  });
  it('lädt nichts von fremden Hosts (CSP)', () => {
    expect(renderIndexPage(manifest, [])).toContain("default-src 'none'; img-src 'self'");
  });
});
