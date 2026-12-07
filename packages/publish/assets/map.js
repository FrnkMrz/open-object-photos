// Kleine, verschiebbare Karte in den Popups der öffentlichen Fotoseite (index.html).
// Leaflet (selbst gehostet unter vendor/) wird erst beim ersten Öffnen eines Popups geladen; erst dann ruft der
// Browser Kacheln von tile.openstreetmap.org ab. Ohne Skript zeigt das Popup nur den Link zur großen Karte.
(() => {
  'use strict';
  const script = document.currentScript;
  const base = script.dataset.leaflet; // z. B. "vendor/leaflet-1.9.4/"
  let loading = null;

  function loadLeaflet() {
    if (window.L) return Promise.resolve(window.L);
    if (loading) return loading;
    loading = new Promise((resolve, reject) => {
      const css = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `${base}leaflet.css` });
      const js = Object.assign(document.createElement('script'), { src: `${base}leaflet.js` });
      js.onload = () => resolve(window.L);
      js.onerror = () => {
        loading = null;
        reject(new Error('Leaflet nicht geladen'));
      };
      document.head.append(css, js);
    });
    return loading;
  }

  function points(el) {
    try {
      const list = JSON.parse(el.dataset.points ?? '[]');
      return Array.isArray(list) ? list.filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) : [];
    } catch {
      return [];
    }
  }

  async function show(pop) {
    const el = pop.querySelector('.lmap');
    if (!el) return;
    if (el._map) {
      el._map.invalidateSize();
      return;
    }
    const pts = points(el);
    if (!pts.length) return;
    let L;
    try {
      L = await loadLeaflet();
    } catch {
      el.querySelector('.lmap-msg').textContent = 'Karte konnte nicht geladen werden.';
      return;
    }
    if (el._map) return;
    el.replaceChildren();
    el.classList.add('ready');
    const map = L.map(el, { zoomControl: true, scrollWheelZoom: false });
    el._map = map;
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      // Die Seite sendet sonst keinen Referer (meta referrer); die OSM-Kachelserver verlangen einen
      referrerPolicy: 'strict-origin-when-cross-origin',
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende'
    }).addTo(map);
    map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
    for (const p of pts) L.circleMarker(p, { radius: 7, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 }).addTo(map);
    if (pts.length === 1) map.setView(pts[0], 18);
    else map.fitBounds(pts, { maxZoom: 18, padding: [30, 30] });
  }

  // toggle steigt nicht auf: im Erfassen-Schritt am Dokument lauschen
  document.addEventListener(
    'toggle',
    (e) => {
      if (e.newState === 'open' && e.target.classList?.contains('mappop')) show(e.target);
    },
    true
  );
})();
