import { describe, expect, it } from 'vitest';
import { pagesUrl, renderIndexPage, uploadLink } from '../packages/publish/index-page.js';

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
  it('Link zum Hochladen mit Quell-Repo und Rückweg', () => {
    expect(pagesUrl('ff-rollhofen/fotos')).toBe('https://ff-rollhofen.github.io/fotos/');
    expect(pagesUrl('FF-X/ff-x.github.io')).toBe('https://ff-x.github.io/');
    expect(pagesUrl('kaputt')).toBeNull();
    const url = uploadLink('ff-rollhofen/fotos-quelle', 'https://ff-rollhofen.github.io/fotos/');
    expect(url).toBe(
      'https://frnkmrz.github.io/open-object-photos/upload/?repo=ff-rollhofen%2Ffotos-quelle&back=https%3A%2F%2Fff-rollhofen.github.io%2Ffotos%2F'
    );
    const html = renderIndexPage(manifest, [], { uploadUrl: url });
    expect(html).toContain('>Neue Fotos hochladen</a>');
    expect(html).toContain('repo=ff-rollhofen%2Ffotos-quelle&amp;back=');
    expect(renderIndexPage(manifest, [])).not.toContain('Neue Fotos hochladen');
    expect(renderIndexPage(manifest, [], { uploadUrl: 'javascript:x' })).not.toContain('Neue Fotos hochladen');
  });
});
