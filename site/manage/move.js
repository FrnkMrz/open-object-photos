// Dialog „Position korrigieren“ der Seite „Meine Fotos“.
//
// Zeigt eine kleine Karte mit einem Fadenkreuz am Aufnahmeort. Das Fadenkreuz kann man mit der Maus oder dem
// Finger ziehen (oder man tippt auf die Karte, dann springt es dorthin). Der alte Punkt bleibt als grauer Ring
// sichtbar, die Objekte aus OpenStreetMap (z. B. Hydranten) als rote Punkte aus den PMTiles der OpenFireMap-Pipeline
// (objects.js, beim Bauen der Seite gebündelt). „Speichern“ gibt die neue Position an die aufrufende Seite zurück;
// sie legt dann den Pull Request an (siehe movePhoto in packages/redact/manage.js).
//
// Leaflet (Kartenbibliothek) liegt selbst gehostet unter vendor/leaflet/ und wird erst beim ersten Öffnen geladen.
// Erst dann ruft der Browser Kacheln von tile.openstreetmap.org ab.

/** Ordner der selbst gehosteten Leaflet-Dateien, relativ zu dieser Seite. */
const LEAFLET_DIR = 'vendor/leaflet/';

let loading = null; // läuft das Laden schon? Dann dasselbe Versprechen weiterreichen

/** Lädt Leaflet (Stylesheet und Skript) einmalig und liefert das globale Objekt L. */
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const css = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `${LEAFLET_DIR}leaflet.css` });
    const js = Object.assign(document.createElement('script'), { src: `${LEAFLET_DIR}leaflet.js` });
    js.onload = () => resolve(window.L);
    js.onerror = () => {
      loading = null; // beim nächsten Öffnen noch einmal versuchen
      reject(new Error('Karte konnte nicht geladen werden.'));
    };
    document.head.append(css, js);
  });
  return loading;
}

/** Ist die Karte noch im Dokument (Dialog offen)? */
const mapBoxConnected = (map) => map.getContainer().isConnected;

/** Rote Punkte für die Objekte im Suchfeld; schlägt das Laden fehl, bleibt die Karte ohne sie. */
async function showObjects(L, map, objects) {
  if (!objects?.tag || !objects?.bbox) return;
  try {
    const { loadObjects } = await import('./objects.js');
    const found = await loadObjects(objects.bbox, objects.tag);
    if (!mapBoxConnected(map)) return; // Dialog inzwischen zu
    // nicht anklickbar: ein Tipp neben oder auf den Hydranten setzt das Fadenkreuz
    for (const p of found) L.circleMarker(p, { radius: 7, color: '#fff', weight: 3, fillColor: '#dc2626', fillOpacity: 1, interactive: false }).addTo(map);
  } catch {
    /* ohne rote Punkte weiter */
  }
}

/** Kleiner Hilfsbau für Elemente, damit der Rest lesbar bleibt. */
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/**
 * Öffnet den Dialog.
 * @param {{ lat:number, lon:number, title:string, target?:{lat:number,lon:number}|null,
 *   objects?:{ tag:[string,string], bbox:number[] }|null, onSave:(pos:{lat:number,lon:number})=>Promise<void> }} o
 *   target: schon gewählte neue Position (aus der Fotoseite), das Fadenkreuz steht dann dort.
 *   objects: OSM-Merkmal und Suchfeld für die roten Objektpunkte.
 *   onSave darf einen Fehler werfen; der Dialog bleibt dann offen und zeigt die Meldung.
 */
export async function openMoveDialog({ lat, lon, title, target = null, objects = null, onSave }) {
  const L = await loadLeaflet();

  // --- Dialog aufbauen ---------------------------------------------------------
  const mapBox = el('div', { className: 'move-map' });
  const info = el('p', { className: 'hint' }, target
    ? 'Neue Position von der Fotoseite übernommen. Bei Bedarf das Fadenkreuz noch verschieben, dann speichern.'
    : 'Fadenkreuz auf den richtigen Aufnahmeort ziehen oder auf die Karte tippen. Grauer Ring: bisheriger Punkt, rote Punkte: Objekte laut OpenStreetMap.');
  const msg = el('p', { className: 'status', role: 'status' });
  const save = el('button', { type: 'button', textContent: 'Position speichern', disabled: true });
  const cancel = el('button', { type: 'button', className: 'secondary', textContent: 'Abbrechen' });
  const dialog = el('dialog', { className: 'move-dialog' }, el('h2', { textContent: title }), mapBox, info, msg, el('div', { className: 'row' }, save, cancel));
  document.body.append(dialog);
  dialog.showModal();

  // --- Karte mit ziehbarem Punkt -----------------------------------------------
  const start = [lat, lon];
  const map = L.map(mapBox, { zoomControl: true }).setView(start, 19);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    // Die Seite sendet sonst keinen Referer (meta referrer); die OSM-Kachelserver verlangen einen
    referrerPolicy: 'strict-origin-when-cross-origin',
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende'
  }).addTo(map);
  // Die alte Position bleibt als grauer Ring sichtbar, damit man die Verschiebung sieht.
  L.circleMarker(start, { radius: 7, color: '#6b7280', weight: 2, fill: false, interactive: false }).addTo(map);
  // Ziehbares Fadenkreuz; manage.css zeichnet es aus einem Div (kein Bild nötig). Die Mitte bleibt frei,
  // damit man sieht, was darunter liegt.
  const marker = L.marker(target ? [target.lat, target.lon] : start, {
    draggable: true,
    keyboard: false,
    title: 'Neuer Aufnahmeort',
    icon: L.divIcon({ className: 'move-cross', html: '<span></span>', iconSize: [44, 44], iconAnchor: [22, 22] })
  }).addTo(map);
  showObjects(L, map, objects);

  const changed = () => {
    const p = marker.getLatLng();
    save.disabled = map.distance(start, p) < 0.5; // unter 0,5 m: nichts zu speichern
    msg.textContent = save.disabled ? '' : `Neue Position: ${p.lat.toFixed(6)}, ${p.lng.toFixed(6)} (${Math.round(map.distance(start, p))} m vom alten Punkt)`;
  };
  marker.on('drag', changed);
  marker.on('dragend', changed);
  map.on('click', (e) => {
    marker.setLatLng(e.latlng);
    changed();
  });
  changed(); // mit übernommener Position gleich speicherbar
  // Die Karte hat beim Öffnen noch keine Größe: nach dem Zeichnen neu messen
  requestAnimationFrame(() => {
    map.invalidateSize();
    if (target) map.fitBounds([start, [target.lat, target.lon]], { maxZoom: 19, padding: [40, 40] });
  });

  // --- Schließen und Speichern -------------------------------------------------
  const close = () => {
    map.remove();
    dialog.close();
    dialog.remove();
  };
  cancel.addEventListener('click', close);
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault(); // Escape: über unsere eigene Aufräum-Funktion schließen
    close();
  });
  save.addEventListener('click', async () => {
    const p = marker.getLatLng();
    save.disabled = cancel.disabled = true;
    msg.textContent = 'Speichere …';
    try {
      await onSave({ lat: p.lat, lon: p.lng });
      close();
    } catch (e) {
      msg.textContent = e.message || 'Speichern fehlgeschlagen.';
      save.disabled = cancel.disabled = false;
    }
  });
}
