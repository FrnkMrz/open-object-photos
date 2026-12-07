// Demo: sucht im Testverzeichnis dieser Seite. Keine Daten verlassen den Browser außer den Datei-Abrufen.
import { compassLabelDe, PhotoReader } from './packages/reader/index.js';

const KIND_LABEL = { fire_hydrant: 'Hydrant', suction_point: 'Ansaugpunkt', water_tank: 'Zisterne', defibrillator: 'Defibrillator', fire_station: 'Feuerwache' };
const $ = (id) => document.getElementById(id);

const requests = [];
const loggingFetch = (url, init) => {
  requests.push(String(url));
  return fetch(url, init);
};

// Testverzeichnis relativ zur Seite (funktioniert lokal und auf GitHub Pages)
const reader = new PhotoReader({
  publishers: [{ name: 'Testdaten', url: new URL('examples/test/', location.href).href, bbox: [-180, -90, 180, 90], test: true }],
  includeTest: true,
  fetch: loggingFetch
});

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}

function render(hits, kind) {
  const list = $('results');
  list.replaceChildren();
  $('status').textContent = hits.length
    ? `${hits.length} Foto(s) – ${KIND_LABEL[kind]}`
    : `Kein Foto (${KIND_LABEL[kind]}) in der Nähe.`;
  for (const h of hits) {
    const where = h.directionDeg === null ? 'genau hier' : `${Math.round(h.distanceM)} m ${compassLabelDe(h.directionDeg)}`;
    const img = el('img', { src: h.thumbUrl, alt: `Foto ${KIND_LABEL[h.kind]}, ${where}`, width: String(h.width), height: String(h.height), loading: 'lazy', referrerpolicy: 'no-referrer' });
    const link = el('a', { href: h.imageUrl, rel: 'noreferrer noopener', target: '_blank' }, img);
    const meta = el(
      'div',
      { class: 'meta' },
      h.date ? `Aufnahme ${h.date.split('-').reverse().join('.')}` : 'Datum unbekannt',
      h.accuracyM !== null ? ` · GPS ±${h.accuracyM} m` : '',
      h.photoBearingDeg !== null ? ` · Blickrichtung ${Math.round(h.photoBearingDeg)}°` : '',
      el('br'),
      `${h.publisher} · `,
      h.licenseUrl ? el('a', { href: h.licenseUrl, rel: 'noreferrer noopener' }, h.license) : h.license
    );
    list.append(el('li', {}, link, el('div', {}, el('div', { class: 'dist' }, where), meta)));
  }
  const req = $('requests');
  req.replaceChildren(...requests.map((u) => el('li', {}, u)));
}

$('search').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const lat = Number($('lat').value.replace(',', '.'));
  const lon = Number($('lon').value.replace(',', '.'));
  const kind = $('kind').value;
  const radiusM = Number($('radius').value);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    $('status').textContent = 'Bitte gültige Koordinaten eingeben.';
    return;
  }
  $('status').textContent = 'Suche …';
  try {
    await reader.loadManifestsFor([lon - 0.01, lat - 0.01, lon + 0.01, lat + 0.01]);
    render(await reader.photosNear({ lat, lon, kind, radiusM }), kind);
  } catch (e) {
    $('status').textContent = `Fehler: ${e.message}`;
  }
});
