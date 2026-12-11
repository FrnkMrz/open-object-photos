// Dialog „Position korrigieren“ der Seite „Meine Fotos“.
//
// Zeigt eine kleine Karte mit einem blauen Punkt am bisherigen Aufnahmeort. Den Punkt kann man mit der Maus oder
// dem Finger ziehen (oder man tippt auf die Karte, dann springt er dorthin). „Speichern“ gibt die neue Position
// an die aufrufende Seite zurück; sie legt dann den Pull Request an (siehe movePhoto in packages/redact/manage.js).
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

/** Kleiner Hilfsbau für Elemente, damit der Rest lesbar bleibt. */
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/**
 * Öffnet den Dialog.
 * @param {{ lat:number, lon:number, title:string, onSave:(pos:{lat:number,lon:number})=>Promise<void> }} o
 *   onSave darf einen Fehler werfen; der Dialog bleibt dann offen und zeigt die Meldung.
 */
export async function openMoveDialog({ lat, lon, title, onSave }) {
  const L = await loadLeaflet();

  // --- Dialog aufbauen ---------------------------------------------------------
  const mapBox = el('div', { className: 'move-map' });
  const info = el('p', { className: 'hint' }, 'Blauen Punkt auf den richtigen Aufnahmeort ziehen. Oder auf die Karte tippen.');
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
  // Ein Marker (ziehbar) statt eines Kreises. Als Symbol dient ein Div, das manage.css blau zeichnet (kein Bild nötig).
  const marker = L.marker(start, { draggable: true, icon: L.divIcon({ className: 'move-dot', iconSize: [22, 22] }) }).addTo(map);
  // Die alte Position bleibt als grauer Ring sichtbar, damit man die Verschiebung sieht.
  L.circleMarker(start, { radius: 7, color: '#6b7280', weight: 2, fill: false }).addTo(map);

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
  // Die Karte hat beim Öffnen noch keine Größe: nach dem Zeichnen neu messen
  requestAnimationFrame(() => map.invalidateSize());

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
