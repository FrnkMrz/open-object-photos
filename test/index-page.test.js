import { describe, expect, it } from 'vitest';
import { cellBbox, pagesUrl, positionLink, renderIndexPage, uploadLink } from '../packages/publish/index-page.js';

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
  it('Impressum und Datenschutz neben „Meldungen“ und im Fuß, nur wenn gesetzt', () => {
    const plain = renderIndexPage(manifest, []);
    expect(plain).not.toMatch(/Impressum|Datenschutz/);
    expect(plain).toContain('<footer>FF &lt;Musterdorf&gt; · Gehostet bei GitHub Pages</footer>');

    const html = renderIndexPage({ ...manifest, imprintUrl: 'https://ff.example/impressum?a=1&b=2', privacyUrl: 'https://ff.example/datenschutz' }, []);
    expect(html).toContain('<a href="https://ff.example/impressum?a=1&amp;b=2">Impressum</a> · <a href="https://ff.example/datenschutz">Datenschutz</a>');
    expect(html.match(/>Impressum</g)).toHaveLength(2); // Meldungen-Zeile und Fuß

    const only = renderIndexPage({ ...manifest, privacyUrl: 'https://ff.example/datenschutz' }, []);
    expect(only).toContain('Datenschutz</a>');
    expect(only).not.toContain('Impressum');
  });
  it('unsichere Impressum-/Datenschutz-Adressen werden nicht verlinkt', () => {
    const html = renderIndexPage({ ...manifest, imprintUrl: 'javascript:alert(1)', privacyUrl: 'https://x.example/"><script>' }, []);
    expect(html).not.toMatch(/Impressum|Datenschutz|javascript|<script>/);
  });
  it('maskiert Texte, verlinkt nur E-Mail oder https', () => {
    const html = renderIndexPage({ ...manifest, contact: 'javascript:alert(1)', licenseUrl: 'javascript:x' }, []);
    expect(html).toContain('FF &lt;Musterdorf&gt;');
    expect(html).not.toContain('href="javascript');
    expect(html).toContain('Noch keine Fotos veröffentlicht.');
    expect(renderIndexPage(manifest, [])).toContain('href="mailto:mail@example.org"');
  });
  it('lädt nichts von fremden Hosts (CSP)', () => {
    const html = renderIndexPage(manifest, []);
    expect(html).toContain("default-src 'none'; img-src 'self'");
    expect(html).toContain("base-uri 'none'; form-action 'none';");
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

  it('ordnet nach Datum, Ort und Objekt, umschaltbar ohne Skript', () => {
    const cells = [
      { cell: '1/2', photos: [{ id: 'aa', kind: 'fire_hydrant', lat: 49.5, lon: 11.3, date: '2026-12-05' }, { id: 'ab', kind: 'fire_hydrant', lat: 49.50005, lon: 11.3, date: '2026-12-06' }] },
      { cell: '1/3', photos: [{ id: 'bb', kind: 'suction_point', lat: 49.6, lon: 11.4, date: '2025-07-01' }] }
    ];
    const places = { cells: { '1/2': { country: 'Deutschland', municipality: 'Neunkirchen am Sand', locality: 'Rollhofen' }, '1/3': { country: 'Deutschland', municipality: '<Lauf>' } } };
    const html = renderIndexPage(manifest, cells, { places });
    expect(html).not.toMatch(/<script/);
    for (const v of ['date', 'place', 'object', 'all']) expect(html).toContain(`<section class="view v-${v}">`);
    expect(html).toContain('<input class="vr" type="radio" name="view" id="v-date" checked>');
    expect(html).toContain('#v-date:checked~.v-date,#v-place:checked~.v-place');
    // Datum: neuester Tag aufgeklappt
    expect(html).toContain('<details class="g d2" open><summary><b>Sonntag, 6. Dezember 2026</b>');
    // Ort: Gemeinde → Ortsteil, Namen maskiert
    expect(html).toContain('<b>Neunkirchen am Sand</b> <small class="n n-all">2 Fotos</small><small class="n n-fire_hydrant">2 Fotos</small>');
    expect(html).toContain('<b>&lt;Lauf&gt;</b>');
    // gleiches Objekt: die beiden Hydranten 5 m auseinander
    expect(html).toContain('<b>Hydrant · Rollhofen (Neunkirchen am Sand)</b> <small class="n n-all">2 Fotos</small><small class="n n-fire_hydrant">2 Fotos</small> <a href="https://openfiremap.org/#19/49.50003/11.30000">Karte</a></summary>');
  });
  it('ohne Ortsnamen keine Ansicht „Nach Ort“', () => {
    const html = renderIndexPage(manifest, [{ cell: '1/2', photos: [{ id: 'aa', kind: 'fire_hydrant', lat: 49.5, lon: 11.3, date: '2026-12-05' }] }]);
    expect(html).not.toContain('v-place');
    expect(html).toContain('v-object');
  });

  it('Art-Filter ohne Skript: nur vorhandene Arten, Fotos und leere Gruppen per CSS ausgeblendet', () => {
    const cells = [
      { cell: '1/2', photos: [{ id: 'aa', kind: 'fire_hydrant', lat: 49.5, lon: 11.3, date: '2026-12-05' }, { id: 'ab', kind: 'fire_hydrant', lat: 49.50005, lon: 11.3, date: '2026-12-06' }] },
      { cell: '1/3', photos: [{ id: 'bb', kind: 'water_tank', lat: 49.6, lon: 11.4, date: '2025-07-01' }] }
    ];
    const html = renderIndexPage(manifest, cells);
    expect(html).not.toMatch(/<script/);
    expect(html).toContain('<input class="vr" type="radio" name="kind" id="k-all" checked><label class="vl" for="k-all">Alle (3)</label>');
    expect(html).toContain('<label class="vl" for="k-fire_hydrant">Hydrant (2)</label>');
    expect(html).toContain('<label class="vl" for="k-water_tank">Zisterne (1)</label>');
    expect(html).not.toContain('k-defibrillator');
    expect(html).toContain('<li class="p k-water_tank">');
    expect(html).toContain('#k-water_tank:checked~.view li.p:not(.k-water_tank),#k-water_tank:checked~.view details.g:not(:has(li.k-water_tank)){display:none}');
    // Anzahl je Art: Jahr 2026 hat 2 Hydranten, keine Zisterne
    expect(html).toMatch(/<b>2026<\/b> <small class="n n-all">2 Fotos<\/small><small class="n n-fire_hydrant">2 Fotos<\/small><\/summary>/);
  });
  it('mit Kartendateien: Popups mit verschiebbarer Karte, Skript nur von der eigenen Seite', () => {
    const cells = [
      {
        cell: '1/2',
        photos: [
          { id: '0123456789abcdef', kind: 'fire_hydrant', lat: 49.5, lon: 11.3, date: '2026-12-05' },
          { id: '0123456789abcde0', kind: 'fire_hydrant', lat: 49.50005, lon: 11.3, date: '2026-12-06' }
        ]
      }
    ];
    const mapAssets = { script: 'map.js?v=abcdef123456', leaflet: 'vendor/leaflet-1.9.4/' };
    const html = renderIndexPage(manifest, cells, { mapAssets });
    expect(html).toContain("script-src 'self'; img-src 'self' https://tile.openstreetmap.org data:;");
    expect(html).toContain("base-uri 'none'; form-action 'none';");
    expect(html).toContain('<script src="map.js?v=abcdef123456" data-leaflet="vendor/leaflet-1.9.4/"></script>');
    // Die Karte steht im Fotofenster neben dem Foto: unter dem Vorschaubild kein eigener „Karte“-Knopf und kein Kartenfenster je Foto
    expect(html).not.toContain('popovertarget="pm-0123456789abcdef"');
    expect(html).not.toContain('<div popover id="pm-');
    expect(html).toContain('<span>Hydrant · 2026-12-05</span></li>');
    // je Foto ein Fotofenster mit Karte daneben (einmal, obwohl das Foto in mehreren Ansichten steht)
    expect(html.match(/<div popover id="ph-0123456789abcdef"/g)).toHaveLength(1);
    expect(html).toContain('data-points="[[49.5,11.3]]"');
    // Gruppe „Am selben Objekt“: beide Punkte, Link zur großen Karte bleibt
    expect(html).toContain('data-points="[[49.50005,11.3],[49.5,11.3]]"');
    expect(html).toContain('<a href="https://openfiremap.org/#19/49.50003/11.30000">Große Karte öffnen</a>');
    expect(html).not.toContain('.webp"><');
    // Blättern im Fotofenster (nur mit Skript sichtbar)
    expect(html).toContain('<p class="photonav"><button type="button" data-step="-1" aria-label="Vorheriges Foto">‹ Vorheriges</button>');
    expect(html).toContain('.js .photonav{display:flex}');
  });
  it('ohne oder mit unsauberen Kartendateien kein Skript, nur Links', () => {
    const cells = [{ cell: '1/2', photos: [{ id: '0123456789abcdef', kind: 'fire_hydrant', lat: 49.5, lon: 11.3 }] }];
    for (const mapAssets of [undefined, { script: 'https://evil.example/x.js', leaflet: 'vendor/leaflet-1.9.4/' }, { script: 'map.js?v=abcdef', leaflet: '../x/' }]) {
      const html = renderIndexPage(manifest, cells, { mapAssets });
      expect(html).not.toMatch(/<script|pm-0123|tile\.openstreetmap/);
      expect(html).toContain('<a href="https://openfiremap.org/#19/49.5/11.3">Karte</a>');
    }
  });
  it('großes Foto im Fenster auf der Seite statt eigener Seite, je Foto einmal', () => {
    const cells = [{ cell: '1/2', photos: [{ id: '0123456789abcdef', kind: 'fire_hydrant', lat: 49.5, lon: 11.3, date: '2026-12-05' }] }];
    const html = renderIndexPage(manifest, cells);
    expect(html).not.toMatch(/<script/);
    expect(html).toContain('<button type="button" class="thumb" popovertarget="ph-0123456789abcdef" aria-label="Foto groß anzeigen: Hydrant, 2026-12-05"><img src="z18/1/2/0123456789abcdef.thumb.webp"');
    expect(html.match(/<div popover id="ph-0123456789abcdef" class="photopop">/g)).toHaveLength(1);
    expect(html).toContain('<img src="z18/1/2/0123456789abcdef.jpg" alt="Hydrant, 2026-12-05" loading="lazy">');
    expect(html).toContain('popovertarget="ph-0123456789abcdef" popovertargetaction="hide">Schließen</button>');
    expect(html).toContain('<a href="z18/1/2/0123456789abcdef.jpg" target="_blank" rel="noopener">Original in neuem Tab</a>');
    expect(html).not.toContain('class="photonav"'); // ohne Skript kein Blättern
  });
  it('nur eine Art: kein Art-Filter', () => {
    const html = renderIndexPage(manifest, [{ cell: '1/2', photos: [{ id: 'aa', kind: 'fire_hydrant', lat: 49.5, lon: 11.3, date: '2026-12-05' }] }]);
    expect(html).not.toContain('name="kind"');
    expect(html).toContain('.view .n-all{display:inline}');
  });
});

describe('Karte neben dem Foto', () => {
  const manifest = { publisher: 'FF Test', zoom: 18, updated: '2026-12-11T10:00:00Z', license: 'CC0-1.0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/', contact: 'a@b.de' };
  const photo = { id: '0123456789abcdef', kind: 'fire_hydrant', lat: 49.429, lon: 11.039669, date: '2026-12-11', cell: '139110/89547' };
  const assets = { script: 'map.js?v=abcdef123456', leaflet: 'vendor/leaflet-1.9.4/', objects: 'objects.js?v=abcdef123456' };
  const uploadUrl = 'https://frnkmrz.github.io/open-object-photos/upload/?repo=ff-rollhofen%2Ffotos-quelle&back=https%3A%2F%2Fx';

  it('cellBbox: Feld der Zelle plus Rand, ungültige Zelle gibt null', () => {
    const [s, w, n, e] = cellBbox('139110/89547', 18).split(',').map(Number);
    expect(s).toBeLessThan(photo.lat);
    expect(n).toBeGreaterThan(photo.lat);
    expect(w).toBeLessThan(photo.lon);
    expect(e).toBeGreaterThan(photo.lon);
    expect(n - s).toBeLessThan(0.003); // ca. 100 m plus Rand
    expect(cellBbox('abc', 18)).toBeNull();
  });

  it('positionLink führt zu Meine Fotos mit Art, Kennung, Datum und Position', () => {
    const u = new URL(positionLink(uploadUrl, photo));
    expect(u.pathname).toBe('/open-object-photos/manage/');
    expect(u.searchParams.get('repo')).toBe('ff-rollhofen/fotos-quelle');
    expect(u.searchParams.get('move')).toBe('fire_hydrant.0123456789abcdef');
    expect(u.searchParams.get('date')).toBe('2026-12-11');
    expect(u.searchParams.has('back')).toBe(false);
    expect(positionLink('http://evil', photo)).toBeNull();
  });

  it('Fotofenster enthält die Karte neben dem Foto, Objektsuche und Link; CSP erlaubt nur die Pipeline', () => {
    const html = renderIndexPage(manifest, [{ cell: photo.cell, photos: [photo] }], { uploadUrl, mapAssets: assets });
    expect(html).toContain('class="phwrap"');
    expect(html).toContain('data-osm-tag="emergency=fire_hydrant"');
    expect(html).toMatch(/data-bbox="[-\d.,]+"/);
    expect(html).toContain('data-objects="objects.js?v=abcdef123456"');
    expect(html).toContain('Position korrigieren');
    // Link schaltet mit Skript die Karte auf das Fadenkreuz um (assets/map.js)
    expect(html).toMatch(/<a [^>]*data-move>Position korrigieren<\/a>/);
    expect(html).toContain('connect-src https://pipeline.openfiremap.org;');
  });

  it('ohne Objektleser (alte Kartendateien) bleibt der rote Punkt weg', () => {
    const html = renderIndexPage(manifest, [{ cell: photo.cell, photos: [photo] }], { mapAssets: { script: assets.script, leaflet: assets.leaflet } });
    expect(html).not.toContain('data-bbox');
  });
});
