// Skript der öffentlichen Fotoseite (index.html): kleine, verschiebbare Karte in den Popups und Blättern im
// Fotofenster (Knöpfe, Pfeiltasten, Wischen).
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
    // Fenster inzwischen wieder zu: nicht im unsichtbaren Feld zeichnen (Größe 0), beim nächsten Öffnen erneut
    if (el._map || !pop.matches(':popover-open')) return;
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
    showObjects(L, map, el);
  }

  // --- Objekt aus OpenStreetMap (roter Punkt) ----------------------------------
  // Nur in der Fotoansicht (Feld hat data-bbox und data-osm-tag). Die Punkte kommen aus den PMTiles-Vektorkacheln
  // der OpenFireMap-Pipeline (objects.js, wird erst jetzt geladen). Geladen werden nur die paar Kacheln um das
  // 100-m-Feld des Fotos, nie die genaue Position. Die roten Punkte sind fest; der blaue Aufnahmeort lässt sich
  // auf der Seite „Meine Fotos“ korrigieren. Schlägt das Laden fehl, bleibt die Karte ohne roten Punkt.
  const objectsUrl = script.dataset.objects ? new URL(script.dataset.objects, document.baseURI).href : null;
  const objectCache = new Map(); // Suchfeld+Merkmal → Versprechen mit der Punkteliste (jede Abfrage nur einmal)
  let objectsModule = null;

  /** "süd,west,nord,ost" prüfen: genau vier Zahlen, sonst null (das Attribut kommt aus dem HTML, nicht blind vertrauen). */
  function parseBbox(text) {
    const parts = String(text ?? '').split(',').map(Number);
    return parts.length === 4 && parts.every(Number.isFinite) ? parts : null;
  }

  /** Merkmal "schlüssel=wert" prüfen (nur Buchstaben, Ziffern, Unterstrich), sonst null. */
  function parseTag(text) {
    const m = /^([a-z_]+)=([a-z_]+)$/.exec(String(text ?? ''));
    return m ? [m[1], m[2]] : null;
  }

  /** Holt die Objekte (Punkte) im Suchfeld aus den Kacheln. */
  function fetchObjects(bbox, tag) {
    const key = `${bbox.join(',')}|${tag.join('=')}`;
    if (!objectCache.has(key)) {
      objectsModule ??= import(objectsUrl);
      const request = objectsModule.then((m) => m.loadObjects(bbox, tag));
      // Fehler nicht dauerhaft merken: beim nächsten Öffnen noch einmal versuchen
      request.catch(() => objectCache.delete(key));
      objectCache.set(key, request);
    }
    return objectCache.get(key);
  }

  async function showObjects(L, map, el) {
    const bbox = parseBbox(el.dataset.bbox);
    const tag = parseTag(el.dataset.osmTag);
    if (!bbox || !tag || !objectsUrl) return;
    try {
      const found = await fetchObjects(bbox, tag);
      if (!el._map) return; // Karte inzwischen entfernt
      for (const p of found) L.circleMarker(p, { radius: 7, color: '#fff', weight: 3, fillColor: '#dc2626', fillOpacity: 1 }).addTo(map);
    } catch {
      /* ohne roten Punkt weiter: die Karte mit dem Aufnahmeort ist trotzdem nützlich */
    }
  }

  // --- Blättern im Fotofenster -------------------------------------------------
  // Reihenfolge wie in der gerade gezeigten Liste: gewählte Ansicht und Art-Filter (per CSS ausgeblendete Fotos
  // und Gruppen zählen nicht), Fotos in zugeklappten Gruppen schon. Ein Foto steht in mehreren Ansichten; darum
  // merkt sich das Skript den Listeneintrag, über den das Fenster geöffnet wurde.
  document.documentElement.classList.add('js');
  let current = null; // <li class="p"> des offenen Fotos

  const hidden = (el, stop) => {
    for (let n = el; n && n !== stop; n = n.parentElement) if (getComputedStyle(n).display === 'none') return true;
    return false;
  };
  function visibleList() {
    const view = [...document.querySelectorAll('.view')].find((v) => getComputedStyle(v).display !== 'none');
    return view ? [...view.querySelectorAll('li.p')].filter((li) => li.querySelector('.thumb') && !hidden(li, view)) : [];
  }
  const popOf = (li) => document.getElementById(li.querySelector('.thumb').getAttribute('popovertarget'));

  function update(pop) {
    const list = visibleList();
    let i = current ? list.indexOf(current) : -1;
    // Eintrag unbekannt oder nicht mehr sichtbar: den ersten passenden in der Liste nehmen
    if (i < 0) {
      i = list.findIndex((li) => popOf(li) === pop);
      current = list[i] ?? null;
    }
    const nav = pop.querySelector('.photonav');
    if (!nav) return;
    nav.querySelector('.photopos').textContent = i >= 0 ? `${i + 1} von ${list.length}` : '';
    nav.querySelector('[data-step="-1"]').disabled = i <= 0;
    nav.querySelector('[data-step="1"]').disabled = i < 0 || i >= list.length - 1;
  }

  function step(pop, d) {
    const list = visibleList();
    const i = current ? list.indexOf(current) : -1;
    const next = list[i + d];
    if (i < 0 || !next) return;
    const target = popOf(next);
    current = next;
    if (target === pop) return update(pop);
    pop.hidePopover();
    target.showPopover();
    // Tastatur bleibt auf demselben Knopf, auch wenn er am Ende der Liste gesperrt ist
    const btn = target.querySelector(`.photonav [data-step="${d}"]`);
    (btn && !btn.disabled ? btn : target.querySelector('.photonav [data-step]:not(:disabled)'))?.focus();
  }

  document.addEventListener(
    'click',
    (e) => {
      const thumb = e.target.closest?.('.thumb');
      if (thumb) current = thumb.closest('li.p');
      const b = e.target.closest?.('.photonav [data-step]');
      if (b) step(b.closest('.photopop'), Number(b.dataset.step));
    },
    true
  );

  // Ist eine Karte offen (liegt dann über dem Foto), gehören die Pfeiltasten ihr. Nicht nach der Reihenfolge im
  // Dokument gehen: das Kartenfenster eines Fotos steht dort vor dem Fotofenster.
  const topPhoto = () => (document.querySelector('.mappop:popover-open') ? null : document.querySelector('.photopop:popover-open'));
  document.addEventListener('keydown', (e) => {
    if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.altKey || e.ctrlKey || e.metaKey) return;
    const pop = topPhoto();
    if (!pop) return;
    e.preventDefault();
    step(pop, e.key === 'ArrowLeft' ? -1 : 1);
  });

  // Wischen auf dem Foto (Handy): waagerecht mindestens 50 px und deutlich mehr als senkrecht
  let touch = null;
  document.addEventListener(
    'touchstart',
    (e) => {
      const img = e.target.closest?.('.photopop img');
      touch = img && e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, pop: img.closest('.photopop') } : null;
    },
    { passive: true }
  );
  document.addEventListener(
    'touchend',
    (e) => {
      if (!touch || e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - touch.x;
      const dy = e.changedTouches[0].clientY - touch.y;
      const pop = touch.pop;
      touch = null;
      if (Math.abs(dx) >= 50 && Math.abs(dx) > 2 * Math.abs(dy)) step(pop, dx < 0 ? 1 : -1);
    },
    { passive: true }
  );

  // toggle steigt nicht auf: im Erfassen-Schritt am Dokument lauschen
  document.addEventListener(
    'toggle',
    (e) => {
      if (e.newState !== 'open') return;
      if (e.target.classList?.contains('mappop')) show(e.target);
      else if (e.target.classList?.contains('photopop')) {
        update(e.target);
        show(e.target); // Karte neben dem Foto (falls vorhanden)
      }
    },
    true
  );
})();
