// Großansicht der Seite „Meine Fotos“: Foto groß, daneben eine kleine Karte, Blättern und „Position korrigieren“.
//
// Karte: blauer Punkt = Aufnahmeort, rote Punkte = Objekte laut OpenStreetMap (z. B. Hydranten, aus den PMTiles der
// OpenFireMap-Pipeline; objects.js wird beim Bauen der Seite gebündelt). „Position korrigieren“ macht aus dem blauen
// Punkt ein ziehbares Fadenkreuz (Tippen auf die Karte setzt es auch), der alte Punkt bleibt als grauer Ring, die roten
// Punkte bleiben stehen. „Position speichern“ gibt die neue Position an die Seite zurück; sie legt den Pull Request an
// (siehe movePhoto in packages/redact/manage.js).
// Kennt das Foto die Position des fotografierten Objekts, steht dort eine orange Raute mit gestrichelter Linie zur Kamera.
// „Objekt setzen/verschieben“ macht sie ziehbar (setObjectPosition), sonst läuft alles wie beim Korrigieren der Position.
//
// Leaflet (Kartenbibliothek) liegt selbst gehostet unter vendor/leaflet/ und wird erst beim ersten Öffnen geladen.
// Erst dann ruft der Browser Kacheln von tile.openstreetmap.org ab.

/** Ordner der selbst gehosteten Leaflet-Dateien, relativ zu dieser Seite. */
const LEAFLET_DIR = 'vendor/leaflet/';
/** Unter dieser Verschiebung (Meter) gibt es nichts zu speichern. */
const MIN_MOVE_M = 0.5;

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

/** Objekte (rote Punkte) je Suchfeld nur einmal laden; Fehler nicht merken, damit ein neuer Versuch möglich ist. */
const objectCache = new Map();
function fetchObjects({ tag, bbox }) {
  const key = `${bbox.join(',')}|${tag.join('=')}`;
  if (!objectCache.has(key)) {
    const request = import('./objects.js').then((m) => m.loadObjects(bbox, tag));
    request.catch(() => objectCache.delete(key));
    objectCache.set(key, request);
  }
  return objectCache.get(key);
}

/** Farbe des fotografierten Objekts (wie .object-pin in upload.css). */
const OBJECT_COLOR = '#c2410c';

/** Kleiner Hilfsbau für Elemente, damit der Rest lesbar bleibt. */
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/**
 * Öffnet die Großansicht.
 * @param {object} o
 * @param {object[]} o.items  Fotos in der Reihenfolge der Liste (zum Blättern)
 * @param {number} o.index  das zuerst gezeigte Foto
 * @param {(p:object)=>Promise<{url:string, meta:{lat:number,lon:number}|null}>} o.info  Bild-Adresse, Position und was mapLink braucht
 * @param {(p:object)=>string} o.title
 * @param {(p:object, data:object)=>{href:string,text:string}|null} o.mapLink  Link zu OpenFireMap (oder null); data wie von info
 * @param {(p:object)=>boolean} o.canMove  darf die Position korrigiert werden?
 * @param {(p:object, meta:{lat:number,lon:number})=>{tag:[string,string], bbox:number[]}|null} o.objects  Suchfeld für die roten Punkte
 * @param {(p:object, pos:{lat:number,lon:number})=>Promise<{pr:number, prUrl:string}>} o.onSave
 * @param {(p:object, meta:object)=>boolean} o.canSetObject  darf die Objektposition gesetzt, verschoben oder entfernt werden?
 * @param {(p:object)=>boolean} o.canPlaceObject  darf eine neue gesetzt werden (sonst nur entfernen)?
 * @param {(p:object, pos:{lat:number,lon:number}|null)=>Promise<{pr:number, prUrl:string}>} o.onObject  null: entfernen
 * @param {(p:object)=>boolean} o.canChangeKind  darf die Art geändert werden?
 * @param {Array<[string,string]>} o.kinds  Arten zur Auswahl [Wert, Beschriftung]
 * @param {(p:object, kind:string)=>Promise<{pr:number, prUrl:string, pending:boolean}>} o.onKind
 * @param {(p:object)=>boolean} o.canChangePlace  darf der Ort geändert werden?
 * @param {(p:object)=>{element:HTMLElement, controls:HTMLElement[], place:()=>object|null, onChange:(f:()=>void)=>void}} o.placeForm  Auswahlfeld für den Ort
 * @param {(p:object, place:object)=>Promise<{pr:number, prUrl:string}>} o.onPlace
 * @param {boolean} [o.edit]  gleich mit dem Fadenkreuz starten
 * @param {{lat:number,lon:number}|null} [o.target]  schon gewählte neue Position (aus der Fotoseite)
 */
export async function openViewer({ items, index, info, title, mapLink, canMove, canSetObject, canPlaceObject, canChangeKind, canChangePlace, kinds, placeForm, objects, onSave, onObject, onKind, onPlace, edit = false, target = null }) {
  // --- Gerüst --------------------------------------------------------------------
  const heading = el('h2');
  const prev = el('button', { type: 'button', className: 'secondary', textContent: '‹ Vorheriges' });
  const next = el('button', { type: 'button', className: 'secondary', textContent: 'Nächstes ›' });
  const pos = el('span', { className: 'viewer-pos' });
  pos.setAttribute('aria-live', 'polite');
  prev.setAttribute('aria-label', 'Vorheriges Foto');
  next.setAttribute('aria-label', 'Nächstes Foto');
  const img = el('img', { alt: '' });
  const photoBox = el('div', { className: 'viewer-photo' }, img);
  const mapBox = el('div', { className: 'viewer-map' });
  const legend = el('p', { className: 'hint viewer-legend' });
  const bar = el('div', { className: 'viewer-bar' });
  const msg = el('p', { className: 'status', role: 'status' });
  const side = el('div', { className: 'viewer-side' }, mapBox, legend, bar, msg);
  const close = el('button', { type: 'button', className: 'secondary', textContent: 'Schließen' });
  const dialog = el(
    'dialog',
    { className: 'viewer' },
    el('div', { className: 'viewer-head' }, heading, close),
    el('div', { className: 'viewer-nav' }, prev, pos, next),
    el('div', { className: 'viewer-wrap' }, photoBox, side)
  );
  document.body.append(dialog);
  dialog.showModal();

  let L = null;
  let map = null;
  let layers = []; // alles auf der Karte außer den Kacheln
  let mode = null; // { data, … } während Position oder Art geändert wird
  let current = -1;
  let token = 0; // verhindert, dass ein langsam geladenes Foto ein neueres überschreibt
  let saving = false; // während des Speicherns: nicht blättern und nicht schließen (sonst landet die Antwort beim falschen Foto)

  const clearLayers = () => {
    for (const l of layers) map?.removeLayer(l);
    layers = [];
    map?.off('click');
  };
  const add = (l) => {
    layers.push(l.addTo(map));
    return l;
  };

  // --- Normale Ansicht: blauer Punkt, rote Objekte, Knöpfe ------------------------
  function showNormal(p, data) {
    const meta = data.meta;
    mode = null;
    clearLayers();
    bar.replaceChildren();
    const more = [];
    if (canChangeKind(p)) {
      const b = el('button', { type: 'button', className: 'secondary', textContent: 'Art ändern' });
      b.addEventListener('click', () => showKind(p, data));
      more.push(b);
    }
    if (canChangePlace(p)) {
      const b = el('button', { type: 'button', className: 'secondary', textContent: 'Ort ändern' });
      b.addEventListener('click', () => showPlace(p, data));
      more.push(b);
    }
    if (!meta) {
      legend.textContent = 'Dieses Foto hat keine Position.';
      bar.append(...more);
      return;
    }
    add(L.circleMarker([meta.lat, meta.lon], { radius: 7, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 }));
    const o = objects(p, meta);
    if (meta.object) {
      const at = [meta.object.lat, meta.object.lon];
      add(L.polyline([at, [meta.lat, meta.lon]], { color: OBJECT_COLOR, weight: 2, dashArray: '6 5', interactive: false }));
      add(L.marker(at, { interactive: false, keyboard: false, icon: pinIcon() }));
    }
    legend.replaceChildren(
      el('span', { className: 'dot dot-cam' }),
      ' Aufnahmeort',
      ...(meta.object ? [' · ', el('span', { className: 'dot dot-target' }), ` fotografiertes Objekt, ${Math.round(map.distance([meta.object.lat, meta.object.lon], [meta.lat, meta.lon]))} m entfernt`] : []),
      ...(o ? [' · ', el('span', { className: 'dot dot-obj' }), ' Objekt laut OpenStreetMap'] : [])
    );
    showObjects(o, p);
    const link = mapLink(p, data);
    if (link) bar.append(el('a', { href: link.href, target: '_blank', rel: 'noopener noreferrer', textContent: link.text }));
    if (canMove(p)) {
      const fix = el('button', { type: 'button', textContent: 'Position korrigieren' });
      fix.addEventListener('click', () => showEdit(p, data, null));
      bar.append(fix);
    }
    if (canSetObject(p, meta)) {
      const place = canPlaceObject(p);
      const b = el('button', { type: 'button', className: 'secondary', textContent: !meta.object ? 'Objekt setzen' : place ? 'Objekt ändern' : 'Objekt entfernen' });
      b.addEventListener('click', () => (place ? showObjectEdit(p, data) : removeObject(p, data, [b])));
      bar.append(b);
    }
    bar.append(...more);
  }

  // --- Art ändern: Auswahl der Arten, Speichern -----------------------------------
  function showKind(p, data) {
    mode = { data };
    msg.textContent = '';
    msg.className = 'status';
    const select = el('select', {}, ...kinds.map(([value, text]) => el('option', { value, textContent: text, selected: value === p.kind })));
    const save = el('button', { type: 'button', textContent: 'Art speichern', disabled: true });
    const cancel = el('button', { type: 'button', className: 'secondary', textContent: 'Abbrechen' });
    select.addEventListener('change', () => (save.disabled = select.value === p.kind));
    cancel.addEventListener('click', () => showNormal(p, data));
    save.addEventListener('click', () =>
      runSave(p, data, [select, save, cancel], () => onKind(p, select.value), (r) => {
        heading.textContent = title(p);
        const link = el('a', { href: r.prUrl, target: '_blank', rel: 'noopener noreferrer', textContent: `Pull Request #${r.pr}` });
        return r.pending
          ? ['Neue Art gespeichert, das Foto wartet weiter in ', link, ' auf Freigabe.']
          : ['Neue Art gespeichert als ', link, '. Sie gilt, sobald eine zweite Person freigibt und die Veröffentlichung gelaufen ist.'];
      })
    );
    bar.replaceChildren(el('label', { className: 'kind-choice' }, 'Das Foto zeigt: ', select), el('div', { className: 'row' }, save, cancel));
    select.focus();
  }

  // --- Ort ändern: Auswahl der vorhandenen Orte, Speichern --------------------------
  function showPlace(p, data) {
    mode = { data };
    msg.textContent = '';
    msg.className = 'status';
    const form = placeForm(p);
    const save = el('button', { type: 'button', textContent: 'Ort speichern', disabled: true });
    const cancel = el('button', { type: 'button', className: 'secondary', textContent: 'Abbrechen' });
    form.onChange(() => (save.disabled = !form.place()));
    cancel.addEventListener('click', () => showNormal(p, data));
    save.addEventListener('click', () =>
      runSave(p, data, [...form.controls, save, cancel], () => onPlace(p, form.place()), (r) => [
        'Neuer Ort gespeichert in ',
        el('a', { href: r.prUrl, target: '_blank', rel: 'noopener noreferrer', textContent: `Pull Request #${r.pr}` }),
        '. Er gilt, sobald der Pull Request gemergt ist.'
      ])
    );
    bar.replaceChildren(form.element, el('div', { className: 'row' }, save, cancel));
    form.controls[0].focus();
  }

  /** Speichern mit Sperre: solange nicht blättern oder schließen; danach normale Ansicht mit Meldung, bei Fehler bleibt die Eingabe. */
  async function runSave(p, data, controls, action, message) {
    controls.forEach((x) => (x.disabled = true));
    saving = true;
    prev.disabled = next.disabled = close.disabled = true;
    msg.className = 'status loading';
    msg.textContent = 'Speichere …';
    try {
      const r = await action();
      if (!dialog.isConnected || items[current] !== p) return; // sollte wegen der Sperre nicht vorkommen
      showNormal(p, data);
      msg.className = 'status ok';
      msg.replaceChildren(...message(r));
    } catch (e) {
      msg.className = 'status warn';
      msg.textContent = e.message || 'Speichern fehlgeschlagen.';
      controls.forEach((x) => (x.disabled = false));
    } finally {
      saving = false;
      prev.disabled = current === 0;
      next.disabled = current === items.length - 1;
      close.disabled = false;
    }
  }

  const pinIcon = () => L.divIcon({ className: 'object-pin', html: '<span></span>', iconSize: [44, 44], iconAnchor: [22, 22] });
  const objectMessage = (r) => [
    'Objektposition gespeichert als ',
    el('a', { href: r.prUrl, target: '_blank', rel: 'noopener noreferrer', textContent: `Pull Request #${r.pr}` }),
    '. Sie gilt, sobald eine zweite Person freigibt und die Veröffentlichung gelaufen ist.'
  ];
  const removeObject = (p, data, controls) => runSave(p, data, controls, () => onObject(p, null), objectMessage);

  // --- Objekt setzen, verschieben oder entfernen; die Kamera (blauer Punkt) bleibt stehen ------------
  function showObjectEdit(p, data) {
    const { meta } = data;
    clearLayers();
    const camera = L.latLng(meta.lat, meta.lon);
    add(L.circleMarker(camera, { radius: 7, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1, interactive: false }));
    const before = meta.object ? L.latLng(meta.object.lat, meta.object.lon) : null;
    const line = add(L.polyline([], { color: OBJECT_COLOR, weight: 2, dashArray: '6 5', interactive: false }));
    let pin = null;
    mode = { data };
    legend.replaceChildren(el('span', { className: 'dot dot-cam' }), ' Aufnahmeort · ', el('span', { className: 'dot dot-target' }), ' fotografiertes Objekt');
    showObjects(objects(p, meta), p);
    const dist = el('p', { className: 'hint' });
    const save = el('button', { type: 'button', textContent: 'Objekt speichern', disabled: true });
    const cancel = el('button', { type: 'button', className: 'secondary', textContent: 'Abbrechen' });
    const remove = before ? [el('button', { type: 'button', className: 'secondary', textContent: 'Objekt entfernen' })] : [];
    bar.replaceChildren(
      el('p', { className: 'hint', textContent: 'Auf der Karte dorthin tippen, wo das fotografierte Objekt steht. Das Foto erscheint dann dort statt am Aufnahmeort.' }),
      dist,
      el('div', { className: 'row' }, save, ...remove, cancel)
    );
    msg.textContent = '';
    msg.className = 'status';
    const changed = () => {
      const at = pin.getLatLng();
      line.setLatLngs([at, camera]);
      save.disabled = Boolean(before) && map.distance(before, at) < MIN_MOVE_M;
      dist.textContent = `Objekt ${Math.round(map.distance(at, camera))} m vom Aufnahmeort.`;
    };
    const put = (at) => {
      if (pin) pin.setLatLng(at);
      else {
        pin = add(L.marker(at, { draggable: true, keyboard: false, title: 'Fotografiertes Objekt', zIndexOffset: 900, icon: pinIcon() }));
        pin.on('drag dragend', changed);
      }
      changed();
    };
    map.on('click', (e) => !saving && put(e.latlng));
    if (before) {
      put(before);
      map.fitBounds([before, camera], { maxZoom: 19, padding: [40, 40] });
    }
    cancel.addEventListener('click', () => showNormal(p, data));
    remove[0]?.addEventListener('click', () => removeObject(p, data, [save, cancel, ...remove]));
    save.addEventListener('click', () => {
      const { lat, lng } = pin.getLatLng();
      runSave(p, data, [save, cancel, ...remove], () => onObject(p, { lat, lon: lng }), objectMessage);
    });
  }

  async function showObjects(o, p) {
    if (!o) return;
    try {
      const found = await fetchObjects(o);
      if (items[current] !== p || !dialog.isConnected) return; // inzwischen weitergeblättert oder zu
      // nicht anklickbar: beim Korrigieren setzt ein Tipp auf oder neben den Hydranten das Fadenkreuz
      for (const pt of found) add(L.circleMarker(pt, { radius: 7, color: '#fff', weight: 3, fillColor: '#dc2626', fillOpacity: 1, interactive: false }));
    } catch {
      /* ohne rote Punkte weiter: die Karte mit dem Aufnahmeort ist trotzdem nützlich */
    }
  }

  // --- Korrektur: Fadenkreuz, grauer Ring, Speichern ------------------------------
  function showEdit(p, data, goal) {
    const meta = data.meta;
    // blauen Punkt gegen Fadenkreuz tauschen, rote Punkte bleiben
    const blue = layers.find((l) => l.options?.fillColor === '#2563eb');
    if (blue) {
      map.removeLayer(blue);
      layers = layers.filter((l) => l !== blue);
    }
    const start = L.latLng(meta.lat, meta.lon);
    add(L.circleMarker(start, { radius: 7, color: '#6b7280', weight: 2, fill: false, interactive: false }));
    const cross = add(
      L.marker(goal ? [goal.lat, goal.lon] : start, {
        draggable: true,
        keyboard: false,
        title: 'Neuer Aufnahmeort',
        icon: L.divIcon({ className: 'move-cross', html: '<span></span>', iconSize: [44, 44], iconAnchor: [22, 22] })
      })
    );
    mode = { cross, data };
    legend.replaceChildren(
      'Fadenkreuz: neuer Aufnahmeort · grauer Ring: bisheriger',
      ...(layers.some((l) => l.options?.fillColor === '#dc2626') ? [' · ', el('span', { className: 'dot dot-obj' }), ' Objekt laut OpenStreetMap'] : [])
    );
    const hint = el('p', {
      className: 'hint',
      textContent: goal
        ? 'Neue Position von der Fotoseite übernommen. Bei Bedarf das Fadenkreuz noch verschieben, dann speichern.'
        : 'Fadenkreuz auf den richtigen Aufnahmeort ziehen oder auf die Karte tippen. Grauer Ring: bisheriger Punkt.'
    });
    const dist = el('p', { className: 'hint' });
    const save = el('button', { type: 'button', textContent: 'Position speichern', disabled: true });
    const cancel = el('button', { type: 'button', className: 'secondary', textContent: 'Abbrechen' });
    bar.replaceChildren(hint, dist, el('div', { className: 'row' }, save, cancel));
    msg.textContent = '';
    msg.className = 'status';

    const changed = () => {
      const d = map.distance(start, cross.getLatLng());
      save.disabled = d < MIN_MOVE_M;
      dist.textContent = save.disabled ? '' : `Neue Position ${Math.round(d)} m vom bisherigen Punkt.`;
    };
    cross.on('drag dragend', changed);
    map.on('click', (e) => {
      cross.setLatLng(e.latlng);
      changed();
    });
    changed();
    if (goal) map.fitBounds([start, cross.getLatLng()], { maxZoom: 19, padding: [40, 40] });
    else map.setView(start, Math.max(map.getZoom(), 19));

    cancel.addEventListener('click', () => showNormal(p, data));
    save.addEventListener('click', () => {
      const ll = cross.getLatLng();
      runSave(p, data, [save, cancel], () => onSave(p, { lat: ll.lat, lon: ll.lng }), (r) => [
        'Neue Position gespeichert als ',
        el('a', { href: r.prUrl, target: '_blank', rel: 'noopener noreferrer', textContent: `Pull Request #${r.pr}` }),
        '. Sie gilt, sobald eine zweite Person freigibt und die Veröffentlichung gelaufen ist.'
      ]);
    });
  }

  // --- Foto wechseln ----------------------------------------------------------
  async function show(i, opts = {}) {
    if (i < 0 || i >= items.length) return;
    current = i;
    const mine = ++token;
    const p = items[i];
    heading.textContent = title(p);
    pos.textContent = `${i + 1} von ${items.length}`;
    prev.disabled = i === 0;
    next.disabled = i === items.length - 1;
    msg.textContent = '';
    msg.className = 'status';
    bar.replaceChildren();
    legend.textContent = 'Lädt …';
    img.removeAttribute('src');
    img.alt = title(p);
    let data;
    try {
      data = await info(p);
    } catch (e) {
      if (mine !== token) return;
      legend.textContent = `Foto nicht geladen: ${e.message}`;
      return;
    }
    if (mine !== token || !dialog.isConnected) return;
    img.src = data.url;
    const meta = data.meta;
    if (!map && meta) {
      try {
        L = await loadLeaflet();
      } catch (e) {
        legend.textContent = e.message;
        return;
      }
      if (mine !== token || !dialog.isConnected) return;
      map = L.map(mapBox, { zoomControl: true });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        // Die Seite sendet sonst keinen Referer (meta referrer); die OSM-Kachelserver verlangen einen
        referrerPolicy: 'strict-origin-when-cross-origin',
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende'
      }).addTo(map);
    }
    mapBox.hidden = !meta;
    if (meta) {
      map.setView([meta.lat, meta.lon], 18);
      // Die Karte hat beim ersten Zeichnen noch keine Größe: danach neu messen
      requestAnimationFrame(() => {
        if (mine !== token || !map) return;
        map.invalidateSize();
        if (meta.object && !mode) map.fitBounds([[meta.lat, meta.lon], [meta.object.lat, meta.object.lon]], { maxZoom: 18, padding: [40, 40] });
      });
    }
    showNormal(p, data);
    if (meta && opts.edit && canMove(p)) requestAnimationFrame(() => showEdit(p, data, opts.target ?? null));
  }

  // --- Bedienung --------------------------------------------------------------
  const step = (d) => {
    if (!saving) show(current + d);
  };
  prev.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  const shut = () => {
    token++;
    map?.remove();
    dialog.close();
    dialog.remove();
  };
  close.addEventListener('click', shut);
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault(); // Escape: erst eine laufende Korrektur abbrechen, dann schließen
    if (saving) return;
    if (mode) showNormal(items[current], mode.data);
    else shut();
  });
  // Pfeiltasten blättern, außer in der Karte (dort verschieben sie die Karte) und während der Korrektur
  dialog.addEventListener('keydown', (e) => {
    if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.altKey || e.ctrlKey || e.metaKey || mode) return;
    if (e.target.closest?.('.leaflet-container, input, textarea, select')) return;
    e.preventDefault();
    step(e.key === 'ArrowLeft' ? -1 : 1);
  });
  // Wischen auf dem Foto (Handy): waagerecht mindestens 50 px und deutlich mehr als senkrecht
  let touch = null;
  photoBox.addEventListener('touchstart', (e) => (touch = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null), { passive: true });
  photoBox.addEventListener(
    'touchend',
    (e) => {
      if (!touch || e.changedTouches.length !== 1 || mode) return;
      const dx = e.changedTouches[0].clientX - touch.x;
      const dy = e.changedTouches[0].clientY - touch.y;
      touch = null;
      if (Math.abs(dx) >= 50 && Math.abs(dx) > 2 * Math.abs(dy)) step(dx < 0 ? 1 : -1);
    },
    { passive: true }
  );

  await show(index, { edit, target });
}
