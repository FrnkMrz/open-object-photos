// Beispiel und Kopiervorlage: Fotos an Positionen auf einer Karte zeigen, ohne Bezug zur Feuerwehr.
// Zum Übernehmen DIRECTORY und START anpassen (und die Adresse in der Content-Security-Policy in index.html).
// Beschreibung: docs/eigene-anwendungen.md, Abschnitt „Fertige Vorlage“.
import { compassLabelDe, PhotoReader, TooManyCellsError } from '../packages/reader/index.js';

const DIRECTORY = { name: 'Wanderverein Musterdorf (Beispiel)', url: new URL('../examples/walk/', location.href).href, test: true };
const START = { lat: 49.4658, lon: 11.0937, zoom: 17 };

const BUILT_IN_LABELS = { photo: 'Foto' }; // eigene Arten bringen ihren Namen aus dem Verzeichnis mit
const COLORS = ['#b45309', '#1d4ed8', '#15803d', '#be185d', '#6d28d9', '#0f766e', '#475569'];

const L = window.L;
const $ = (id) => document.getElementById(id);
const reader = new PhotoReader({ publishers: [DIRECTORY], includeTest: true }); // includeTest: nur für Testverzeichnisse nötig

const map = L.map('map').setView([START.lat, START.lon], START.zoom);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  referrerPolicy: 'strict-origin-when-cross-origin', // die OSM-Kachelserver verlangen einen Referer
  attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende'
}).addTo(map);
map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
const places = new Map(); // ein Punkt je fotografiertem Ort: Schlüssel → Marker
const answer = L.layerGroup().addTo(map); // angetippte Stelle und Weg zur Kamera

let kinds = []; // Arten im Verzeichnis: { kind, label, color }
let onlyKind = null; // Filter, null = alle
let loading = null; // läuft gerade: Fotos des Kartenausschnitts
let asking = null; // läuft gerade: Fotos an einer Stelle

const labelOf = (kind) => kinds.find((k) => k.kind === kind)?.label ?? kind;
const colorOf = (kind) => kinds.find((k) => k.kind === kind)?.color ?? COLORS[0];
/** Bezugspunkt eines Fotos: das fotografierte Objekt, sonst die Kamera */
const placeOf = (photo) => photo.object ?? { lat: photo.lat, lon: photo.lon };

/** Element bauen. Texte aus Verzeichnissen stammen von Dritten: nur als Text einsetzen, nie als HTML. */
function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}

function status(text) {
  $('status').textContent = text;
}

// --- 1. Punkte für den Kartenausschnitt ----------------------------------------------------------

async function showPlaces() {
  loading?.abort();
  const { signal } = (loading = new AbortController());
  const b = map.getBounds();
  const bounds = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  try {
    await reader.loadManifestsFor(bounds, signal, { retryFailed: true });
    showKinds();
    const { photos, failedCells, failedPublishers } = await reader.photosInBounds(bounds, { kinds: onlyKind ? [onlyKind] : 'all', signal });
    // Mehrere Fotos desselben Objekts ergeben einen Punkt
    const byPlace = new Map();
    for (const p of photos) {
      const { lat, lon } = placeOf(p);
      const key = `${p.kind} ${lat.toFixed(5)} ${lon.toFixed(5)}`;
      byPlace.set(key, { kind: p.kind, lat, lon, count: (byPlace.get(key)?.count ?? 0) + 1 });
    }
    drawPlaces(byPlace);
    if (asking) return; // die Antwort auf einen Tipp nicht überschreiben
    if (failedPublishers.length || failedCells.length) status('Ein Teil der Fotos ließ sich nicht laden. Karte bewegen, um es noch einmal zu versuchen.');
    else status(photos.length ? `${photos.length} ${photos.length === 1 ? 'Foto' : 'Fotos'} im Kartenausschnitt. Tippe auf einen Punkt.` : 'Keine Fotos im Kartenausschnitt.');
  } catch (error) {
    if (signal.aborted) return;
    drawPlaces(new Map());
    status(error instanceof TooManyCellsError ? 'Zu viele Fotos auf einmal. Bitte näher heranzoomen.' : `Fotos nicht geladen: ${error.message}`);
  }
}

/** Nur ändern, was sich geändert hat: Sonst verlöre ein Punkt beim Verschieben der Karte den Tastatur-Fokus. */
function drawPlaces(byPlace) {
  for (const [key, marker] of places) {
    if (byPlace.has(key)) continue;
    marker.remove();
    places.delete(key);
  }
  for (const [key, place] of byPlace) if (!places.has(key)) places.set(key, placeMarker(place).addTo(map));
}

function placeMarker(place) {
  const label = labelOf(place.kind);
  const dot = el('span', { textContent: label.slice(0, 1) });
  dot.style.background = colorOf(place.kind);
  const title = `${label}, ${place.count} ${place.count === 1 ? 'Foto' : 'Fotos'}`;
  const marker = L.marker([place.lat, place.lon], { title, icon: L.divIcon({ className: 'place', html: dot, iconSize: [44, 44] }) });
  const open = () => ask(place, [place.kind]);
  marker.on('click', open);
  // Leaflet macht aus Eingabe- und Leertaste keinen Klick
  marker.on('keydown', ({ originalEvent }) => {
    if (originalEvent.key !== 'Enter' && originalEvent.key !== ' ') return;
    originalEvent.preventDefault();
    open();
  });
  return marker;
}

// --- 2. Fotos an einer Stelle --------------------------------------------------------------------

async function ask(point, wanted) {
  asking?.abort();
  const { signal } = (asking = new AbortController());
  answer.clearLayers();
  $('results').replaceChildren();
  L.circleMarker(point, { radius: 24, color: '#111', weight: 2, fill: false, interactive: false }).addTo(answer);
  status('Fotos werden gesucht …');
  try {
    const errorsBefore = reader.errors.length;
    const { lat, lon } = point;
    await reader.loadManifestsFor([lon - 0.01, lat - 0.01, lon + 0.01, lat + 0.01], signal, { retryFailed: true });
    if (!kinds.length && reader.availableKinds().length) {
      showKinds(); // das Verzeichnis war bis eben nicht erreichbar: Arten und Punkte nachholen
      showPlaces();
    }
    // Ohne radiusM gilt der Suchradius, den der Herausgeber für die Art festgelegt hat (sonst 30 m)
    const photos = await reader.photosNear({ lat, lon, kinds: wanted, signal });
    if (signal.aborted) return; // ein neuerer Tipp ist dran
    if (!photos.length && reader.errors.length > errorsBefore) throw new Error('keine Verbindung zum Verzeichnis. Tippe noch einmal.');
    status(photos.length ? `${photos.length} ${photos.length === 1 ? 'Foto' : 'Fotos'} an dieser Stelle` : 'Hier gibt es kein Foto. Tippe näher an einen Punkt.');
    $('results').replaceChildren(...photos.map(photoCard));
    for (const p of photos) if (p.object) showCamera(p);
    if (photos.length) $('results').firstChild.scrollIntoView({ block: 'nearest' });
  } catch (error) {
    if (signal.aborted) return;
    asking = null; // die nächste Kartenbewegung darf den Hinweis ersetzen
    status(`Fotos nicht geladen: ${error.message}`);
  }
}

/** Ein Foto mit Art, Lage, Datum und immer mit Herausgeber, Lizenz und Meldeweg */
function photoCard(p) {
  const label = labelOf(p.kind);
  const facts = [];
  if (p.distanceM >= 1) facts.push(`${Math.round(p.distanceM)} m ${compassLabelDe(p.directionDeg)} der gewählten Stelle`);
  if (p.object) facts.push(`aufgenommen ${Math.round(p.cameraDistanceM)} m ${compassLabelDe(p.cameraDirectionDeg)} vom Objekt`);
  if (p.date) facts.push(p.date.split('-').reverse().join('.'));
  const image = el('img', { src: p.thumbUrl, alt: `${label} in groß öffnen`, width: p.width, height: p.height, referrerPolicy: 'no-referrer' });
  const outside = { target: '_blank', rel: 'noopener noreferrer' };
  return el(
    'li',
    {},
    el('a', { href: p.imageUrl, ...outside }, image),
    el('h3', { textContent: label }),
    el('p', { textContent: facts.join(' · ') }),
    el(
      'p',
      { className: 'hint' },
      `${p.publisher} · `,
      p.licenseUrl ? el('a', { href: p.licenseUrl, textContent: p.license, ...outside }) : p.license,
      ...(/^https:/.test(p.contact ?? '') ? [' · ', el('a', { href: p.contact, textContent: 'Foto melden', ...outside })] : p.contact ? [` · Kontakt: ${p.contact}`] : [])
    )
  );
}

/** Wo die Kamera stand, wenn das Objekt weiter weg ist */
function showCamera(p) {
  L.polyline([p.object, p], { color: '#111', weight: 2, dashArray: '6 5', interactive: false }).addTo(answer);
  L.circleMarker(p, { radius: 6, color: '#fff', weight: 2, fillColor: '#111', fillOpacity: 1, interactive: false }).addTo(answer);
}

// --- 3. Auswahl der Arten ------------------------------------------------------------------------

function showKinds() {
  const found = reader.availableKinds();
  if (found.length === kinds.length && found.every((f, i) => f.kind === kinds[i].kind)) return; // unverändert: Fokus behalten
  kinds = found.map((k, i) => ({ kind: k.kind, label: k.label ?? BUILT_IN_LABELS[k.kind] ?? k.kind, color: COLORS[i % COLORS.length] }));
  $('kinds').replaceChildren(
    ...[{ kind: null, label: 'Alle' }, ...kinds].map(({ kind, label, color }) => {
      const button = el('button', { type: 'button', textContent: label });
      if (color) button.style.borderColor = color;
      button.setAttribute('aria-pressed', String(kind === onlyKind));
      button.addEventListener('click', () => {
        onlyKind = kind;
        for (const x of $('kinds').children) x.setAttribute('aria-pressed', String(x === button));
        asking?.abort();
        asking = null;
        answer.clearLayers();
        $('results').replaceChildren();
        showPlaces();
      });
      return button;
    })
  );
}

map.on('click', (event) => ask({ lat: event.latlng.lat, lon: event.latlng.lng }, onlyKind ? [onlyKind] : 'all'));
map.on('moveend', showPlaces);
showPlaces();
