// Seite „Meine Fotos“: Fotos im Quell-Repo ansehen und löschen.
// Netzabrufe nur zu api.github.com mit dem Token, den die Seite „Foto bearbeiten“ für diesen Tab oder dauerhaft gespeichert hat.
// Fotos werden nur für die Vorschau geladen und bleiben im Browser.
// Ortsnamen kommen aus places.json im öffentlichen Verzeichnis (raw.githubusercontent.com, ohne Token); von Hand gewählte
// Orte (orte.json im Quell-Repo) gehen vor.
import { REPO_KEY, TOKEN_KEY, readLogin } from '../access-storage.js';
import { boxAround, kindsInOrder, KINDS, OSM_TAGS, parseMoveTarget, parseRepo } from '../packages/redact/core.js';
import { parseToken } from '../packages/redact/github.js';
import { changePhotoKind, changePlace, deletePhotos, listPhotos, loadPlaceOverrides, movePhoto, photoBytes, setObjectPosition, withdrawPhotos } from '../packages/redact/manage.js';
import { labelFor, publisherKinds } from '../packages/redact/kinds.js';
import { isKind } from '../packages/core/constants.js';
import { readJpegMetadata } from '../packages/core/jpeg-exif.js';
import { openViewer } from './viewer.js';
import { firstPath, groupByDate, groupByPlace, groupBySameObject, locate, placeChoices, placeLabel } from '../packages/redact/grouping.js';

const $ = (id) => document.getElementById(id);
const VIEW_KEY = 'oop-manage-view';
const VIEWS = [
  ['date', 'Nach Datum'],
  ['place', 'Nach Ort'],
  ['object', 'Am selben Objekt'],
  ['all', 'Ohne Gruppen']
];
const PREVIEW_CONCURRENCY = 3;
const MAP_URL = 'https://openfiremap.org/';

const read = (k) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};

const repo = parseRepo(new URLSearchParams(location.search).get('repo') ?? '') ?? parseRepo(readLogin(REPO_KEY) ?? '');
const token = parseToken(readLogin(TOKEN_KEY) ?? '');
// Öffentliches Verzeichnis: ?public=konto/repo, sonst wie im Veröffentlichen-Job <konto>/fotos
const publicRepo = parseRepo(new URLSearchParams(location.search).get('public') ?? '') ?? (repo ? `${repo.split('/')[0]}/fotos` : null);

const state = {
  photos: [],
  kinds: publisherKinds(null), // Arten des Herausgebers, kommen mit der Fotoliste
  filter: 'all',
  view: VIEWS.some(([v]) => v === read(VIEW_KEY)) ? read(VIEW_KEY) : 'date',
  places: null, // null: lädt noch, false: nicht verfügbar
  placePending: null, // offener Pull Request mit Ortsänderungen { pr, prUrl, cells }
  open: null, // geöffnete Gruppen (ids); null bis zum ersten Zeichnen
  selected: new Set(),
  busy: false,
  cards: new Map(),
  queued: new Set(),
  info: new Map() // Pfad → Versprechen mit Bild-Adresse, Position und Kennung (je Foto nur einmal geladen)
};

const labelOf = (kind) => labelFor(state.kinds, kind);

function status(text, kind) {
  $('status').className = `status ${kind ?? ''}`;
  $('status').textContent = text ?? '';
}

// --- Vorschau: nur sichtbare Karten laden, wenige gleichzeitig --------------------

const queue = [];
let active = 0;
function pump() {
  while (active < PREVIEW_CONCURRENCY && queue.length) {
    const p = queue.shift();
    active++;
    loadPreview(p).finally(() => {
      active--;
      pump();
    });
  }
}
/** Bild-Adresse (bleibt für die Großansicht gültig), Position und Kennung eines Fotos; aus vorhandenen Bytes oder neu geladen. */
function photoInfo(p, bytes = null) {
  if (!state.info.has(p.path)) {
    const request = (async () => {
      const b = bytes ?? (await photoBytes({ token, repo, sha: p.sha }));
      let meta = null;
      try {
        meta = readJpegMetadata(b);
      } catch {
        /* ohne Position: keine Karte */
      }
      if (!Number.isFinite(meta?.lat) || !Number.isFinite(meta?.lon)) meta = null;
      const id = p.state === 'published' ? await photoId(b) : null;
      return { url: URL.createObjectURL(new Blob([b], { type: 'image/jpeg' })), meta, id };
    })();
    request.catch(() => state.info.delete(p.path)); // beim nächsten Mal neu versuchen
    state.info.set(p.path, request);
  }
  return state.info.get(p.path);
}

/** Link zu OpenFireMap: veröffentlichte Fotos öffnen dort gleich das Foto, eingereichte nur die Stelle. */
function mapLinkOf(meta, id, kind) {
  if (!meta) return null;
  const known = id && KINDS.includes(kind); // OpenFireMap zeigt nur Fotos der Feuerwehr-Arten
  const query = known ? `?photo=${kind}.${id}` : '';
  return { href: `${MAP_URL}${query}#18/${meta.lat.toFixed(6)}/${meta.lon.toFixed(6)}`, text: known ? 'Auf der Karte zeigen' : 'Stelle auf der Karte' };
}

// Nicht verschiebbar, solange schon eine Löschung oder Korrektur auf Freigabe wartet (sonst zwei Kopien nach dem Mergen)
const canMove = (p) => p.state === 'published' && !p.deletePending && !p.movePending && !p.kindPending;
// Neue Objektpositionen nur, wenn der Herausgeber sie zulässt; eine vorhandene lässt sich immer entfernen
const canSetObject = (p, meta) => canMove(p) && (state.kinds.open || Boolean(meta.object));
// Die Art lässt sich auch bei eingereichten Fotos ändern (im offenen Pull Request)
const canChangeKind = (p) => p.state === 'pending' || canMove(p);
// Den Ort gibt es erst nach der Veröffentlichung (places.json); er hängt an der Stelle, nicht an der Datei
const cellOfPhoto = (p) => locate(p, state.places || null)?.cell ?? null;
const canChangePlace = (p) => Boolean(cellOfPhoto(p)) && placeChoices(state.places || null).length > 0;

/** Auswahlfeld mit den vorhandenen Orten für ein oder mehrere Fotos (Großansicht und Auswahl in der Liste). */
function placeForm(photos) {
  const groups = placeChoices(state.places || null);
  const byValue = new Map(groups.flatMap((g) => g.options.map((o) => [o.value, o.place])));
  const select = document.createElement('select');
  select.append(
    new Option('Bitte wählen …', ''),
    ...groups.map((g) => {
      const og = Object.assign(document.createElement('optgroup'), { label: g.label });
      og.append(...g.options.map((o) => new Option(o.label, o.value)));
      return og;
    })
  );
  const label = Object.assign(document.createElement('label'), { className: 'kind-choice' });
  label.append('Neuer Ort: ', select);
  const hint = Object.assign(document.createElement('p'), { className: 'hint' });
  const cells = new Set(photos.map(cellOfPhoto).filter(Boolean));
  const chosen = new Set(photos.map((p) => p.path));
  const others = state.photos.filter((p) => !chosen.has(p.path) && cells.has(cellOfPhoto(p))).length;
  const now = [...new Set(photos.map((p) => placeLabel(locate(p, state.places || null)?.place) || 'unbekannt'))];
  hint.textContent =
    `Bisher: ${now.join(', ')}. Der Ort gilt für die Stelle (Feld von rund 100 m), auch für neue Fotos dort.` +
    (others ? ` Betrifft auch ${others === 1 ? '1 weiteres Foto' : `${others} weitere Fotos`} an derselben Stelle.` : '');
  const element = document.createElement('div');
  element.className = 'place-form';
  element.append(label, hint);
  return { element, controls: [select], place: () => byValue.get(select.value) ?? null, onChange: (f) => select.addEventListener('change', f) };
}

/** Speichert den Ort für die Stellen der Fotos und merkt sich den wartenden Pull Request für die Hinweise in der Liste. */
async function savePlace(photos, place) {
  const cells = [...new Set(photos.map(cellOfPhoto).filter(Boolean))];
  const r = await changePlace({ token, repo, cells, place });
  const same = state.placePending?.pr === r.pr ? state.placePending.cells : {};
  state.placePending = { ...r, cells: { ...same, ...Object.fromEntries(cells.map((k) => [k, place])) } };
  for (const p of state.photos) syncPlaceBadge(p);
  return r;
}

/** Hinweis „Neuer Ort wartet“ an der Karte passend zum offenen Pull Request setzen oder entfernen. */
function syncPlaceBadge(p) {
  const text = state.cards.get(p.path)?.querySelector('.text');
  if (!text) return;
  text.querySelector('.badge-place')?.remove();
  const place = state.placePending?.cells[cellOfPhoto(p)];
  if (place) addBadge(text, `Neuer Ort ${placeLabel(place)} wartet auf Freigabe · `, state.placePending, 'badge-place');
}

async function loadPreview(p) {
  const card = state.cards.get(p.path);
  if (!card) return;
  const thumb = card.querySelector('.thumb');
  try {
    const { url } = await photoInfo(p);
    const img = document.createElement('img');
    img.alt = '';
    img.src = url;
    thumb.replaceChildren(img);
    // Karte, „Auf der Karte zeigen“ und „Position korrigieren“ gibt es in der Großansicht (Klick aufs Bild)
  } catch (e) {
    thumb.textContent = `Vorschau nicht geladen: ${e.message}`;
  }
}
/** Foto-Kennung im Verzeichnis: die ersten 16 Hex-Zeichen der SHA-256 der Datei (wie im Builder). */
async function photoId(bytes) {
  try {
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return [...h.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null; // ohne sichere Verbindung kein crypto.subtle
  }
}

/** Fotos in der Reihenfolge der gerade gezeigten Liste (aufgeklappte Gruppen), jedes nur einmal: zum Blättern. */
function visiblePhotos() {
  const seen = new Set();
  const out = [];
  for (const li of $('grid').querySelectorAll('.card')) {
    const p = state.photos.find((x) => x.path === li.dataset.path);
    if (p && !seen.has(p.path)) {
      seen.add(p.path);
      out.push(p);
    }
  }
  return out;
}

/**
 * Großansicht: Foto groß, Karte daneben, Blättern. Mit edit gleich das Fadenkreuz zum Korrigieren, mit target an
 * der schon gewählten neuen Position (aus der Fotoseite). Speichern legt den Pull Request an.
 */
async function showPhoto(p, { edit = false, target = null } = {}) {
  let items = visiblePhotos();
  let index = items.findIndex((x) => x.path === p.path);
  if (index < 0) [items, index] = [[p], 0];
  try {
    await openViewer({
      items,
      index,
      edit,
      target,
      info: (x) => photoInfo(x),
      title: (x) => `${labelOf(x.kind)} ${x.date ? x.date.split('-').reverse().join('.') : ''}`.trim(),
      mapLink: (x, d) => mapLinkOf(d.meta, d.id, x.kind),
      canMove,
      canSetObject,
      canPlaceObject: () => state.kinds.open,
      canChangeKind,
      canChangePlace,
      placeForm: (x) => placeForm([x]),
      onPlace: (x, place) => savePlace([x], place),
      kinds: state.kinds.offered.map((k) => [k, labelOf(k)]),
      objects: (x, meta) => (OSM_TAGS[x.kind] ? { tag: OSM_TAGS[x.kind], bbox: boxAround(meta.lat, meta.lon) } : null),
      onSave: async (x, pos) => markMoved(x, await movePhoto({ token, repo, path: x.path, lat: pos.lat, lon: pos.lon })),
      onObject: async (x, object) => markMoved(x, await setObjectPosition({ token, repo, path: x.path, object })),
      onKind: async (x, kind) => {
        const r = await changePhotoKind({ token, repo, path: x.path, kind, pr: x.state === 'pending' ? x.pr : null });
        if (r.pending) renamePending(x, r.newPath, kind);
        else {
          x.kindPending = { pr: r.pr, prUrl: r.prUrl };
          const li = state.cards.get(x.path);
          if (li) addBadge(li.querySelector('.text') ?? li, 'Änderung der Art wartet auf Freigabe · ', x.kindPending);
        }
        return r;
      }
    });
  } catch (e) {
    status(e.message, 'warn');
  }
}

/** Neue Kamera- oder Objektposition wartet: Hinweis an der Karte; die Großansicht blendet die Knöpfe dann aus. */
function markMoved(x, r) {
  x.movePending = { pr: r.pr, prUrl: r.prUrl };
  const li = state.cards.get(x.path);
  if (li) addBadge(li.querySelector('.text') ?? li, 'Positionskorrektur wartet auf Freigabe · ', x.movePending);
  return r;
}

/** Eingereichtes Foto liegt jetzt unter neuem Pfad: alles, was sich den Pfad merkt, umziehen und die Liste neu zeichnen. */
function renamePending(p, newPath, kind) {
  const old = p.path;
  Object.assign(p, { path: newPath, kind, name: newPath.split('/').pop() });
  const info = state.info.get(old);
  if (info) state.info.set(newPath, info); // Datei unverändert: nicht noch einmal laden
  state.info.delete(old);
  state.cards.delete(old);
  state.queued.delete(old);
  if (state.selected.delete(old)) state.selected.add(newPath);
  renderFilters();
  renderGrid();
  if (state.selected.has(newPath)) setSelected(newPath, true);
}

const observer = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      observer.unobserve(e.target);
      const p = state.photos.find((x) => x.path === e.target.dataset.path);
      if (p && !state.queued.has(p.path)) {
        state.queued.add(p.path);
        queue.push(p);
      }
    }
    pump();
  },
  { rootMargin: '300px' }
);

// --- Anzeige -------------------------------------------------------------------

function renderFilters() {
  const present = kindsInOrder(state.photos.map((p) => p.kind), state.kinds.custom);
  const options = [['all', `Alle (${state.photos.length})`], ...present.map((k) => [k, `${labelOf(k)} (${state.photos.filter((p) => p.kind === k).length})`])];
  if (!options.some(([k]) => k === state.filter)) state.filter = 'all';
  $('filters').hidden = state.photos.length === 0;
  $('filters').replaceChildren(
    Object.assign(document.createElement('span'), { className: 'row-label', textContent: 'Art:' }),
    ...options.map(([k, label]) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'secondary', textContent: label });
      b.setAttribute('aria-pressed', String(k === state.filter));
      b.addEventListener('click', () => {
        state.filter = k;
        renderFilters();
        renderGrid();
      });
      return b;
    })
  );
}

function renderViews() {
  $('views').hidden = state.photos.length === 0;
  $('views').replaceChildren(
    Object.assign(document.createElement('span'), { className: 'row-label', textContent: 'Ordnen:' }),
    ...VIEWS.map(([v, label]) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'secondary', textContent: label });
      b.setAttribute('aria-pressed', String(v === state.view));
      b.addEventListener('click', () => {
        if (state.view === v) return;
        state.view = v;
        state.open = null;
        try {
          localStorage.setItem(VIEW_KEY, v);
        } catch {
          /* ohne Speicher: nur für diesen Besuch */
        }
        renderViews();
        renderGrid();
      });
      return b;
    })
  );
}
function card(p) {
  const li = Object.assign(document.createElement('li'), { className: 'card' });
  li.dataset.path = p.path;
  const label = document.createElement('label');
  // Klick aufs Bild öffnet die Großansicht; ausgewählt (zum Löschen) wird nur über das Kästchen darunter
  const thumb = Object.assign(document.createElement('button'), { type: 'button', className: 'thumb', textContent: 'Lädt …' });
  thumb.setAttribute('aria-label', `Foto groß anzeigen: ${labelOf(p.kind)}${p.date ? ` ${p.date}` : ''}`);
  thumb.addEventListener('click', () => showPhoto(p));
  const meta = Object.assign(document.createElement('div'), { className: 'meta' });
  const box = Object.assign(document.createElement('input'), { type: 'checkbox' });
  box.addEventListener('change', () => {
    if (box.checked) state.selected.add(p.path);
    else state.selected.delete(p.path);
    li.classList.toggle('selected', box.checked);
    renderDelbar();
  });
  const text = Object.assign(document.createElement('span'), { className: 'text' });
  // Wie in der Galerie: kurze Zeile unter dem Bild, das Kästchen davor wählt zum Löschen aus
  text.append(`${labelOf(p.kind)} · ${p.date ? p.date.split('-').reverse().join('.') : 'ohne Datum'}`);
  if (p.state === 'pending') {
    li.classList.add('pending');
    const badge = Object.assign(document.createElement('span'), { className: 'badge' });
    badge.append(
      'Wartet auf Freigabe · ',
      Object.assign(document.createElement('a'), { href: p.prUrl, target: '_blank', rel: 'noopener noreferrer', textContent: `PR #${p.pr}` })
    );
    text.append(badge);
  }
  if (p.deletePending) markDeletePending(li, text, box, p.deletePending);
  if (p.movePending) addBadge(text, 'Positionskorrektur wartet auf Freigabe · ', p.movePending);
  if (p.kindPending) addBadge(text, 'Änderung der Art wartet auf Freigabe · ', p.kindPending);
  meta.append(box, text);
  label.append(meta);
  li.append(thumb, label);
  return li;
}

/** Hinweis mit Link auf den wartenden Pull Request. */
function addBadge(text, label, { pr, prUrl }, extra = '') {
  const badge = Object.assign(document.createElement('span'), { className: `badge ${extra}`.trim() });
  badge.append(label, Object.assign(document.createElement('a'), { href: prUrl, target: '_blank', rel: 'noopener noreferrer', textContent: `PR #${pr}` }));
  text.append(badge);
}

/** Foto mit offenem Lösch-Pull-Request: Hinweis + Link, nicht noch einmal auswählbar. */
function markDeletePending(li, text, box, { pr, prUrl }) {
  li.classList.add('pending');
  li.classList.remove('selected');
  box.checked = false;
  box.disabled = true;
  const badge = Object.assign(document.createElement('span'), { className: 'badge' });
  badge.append(
    'Löschung wartet auf Freigabe · ',
    Object.assign(document.createElement('a'), { href: prUrl, target: '_blank', rel: 'noopener noreferrer', textContent: `PR #${pr}` })
  );
  text.append(badge);
}

function cardFor(p) {
  let li = state.cards.get(p.path);
  if (!li) {
    li = card(p);
    state.cards.set(p.path, li);
  }
  syncPlaceBadge(p);
  if (!state.queued.has(p.path)) observer.observe(li);
  return li;
}

function gridOf(items) {
  const ul = Object.assign(document.createElement('ul'), { className: 'grid' });
  ul.append(...items.map(cardFor));
  return ul;
}

const itemsOf = (g) => g.items ?? g.children.flatMap(itemsOf);

/** Gruppe als aufklappbarer Abschnitt; Fotos erst beim Aufklappen (geschlossene Abschnitte laden keine Vorschau). */
function groupEl(g, depth) {
  const d = Object.assign(document.createElement('details'), { className: `group depth-${Math.min(depth, 2)}` });
  d.open = state.open.has(g.id);
  const summary = document.createElement('summary');
  const title = Object.assign(document.createElement('span'), { className: 'group-title', textContent: g.label });
  const count = Object.assign(document.createElement('span'), { className: 'group-count', textContent: `${g.count} ${g.count === 1 ? 'Foto' : 'Fotos'}` });
  const pick = Object.assign(document.createElement('button'), { type: 'button', className: 'secondary pick' });
  // Fotos mit wartendem Lösch-Pull-Request sind nicht auswählbar
  const selectable = () => itemsOf(g).filter((p) => !p.deletePending);
  const syncPick = () => {
    const all = selectable();
    const on = all.length > 0 && all.every((p) => state.selected.has(p.path));
    pick.disabled = all.length === 0;
    pick.textContent = on ? 'Auswahl aufheben' : 'Alle auswählen';
    pick.setAttribute('aria-label', `${pick.textContent}: ${g.label}`);
  };
  syncPick();
  pick.addEventListener('click', (ev) => {
    ev.preventDefault(); // nicht auf- oder zuklappen
    const all = selectable();
    const on = !all.every((p) => state.selected.has(p.path));
    for (const p of all) setSelected(p.path, on);
    renderDelbar();
  });
  pick.syncPick = syncPick;
  summary.append(title, count, pick);
  d.append(summary);
  let filled = false;
  const fill = () => {
    if (filled) return;
    filled = true;
    d.append(...(g.children ? g.children.map((c) => groupEl(c, depth + 1)) : [gridOf(g.items)]));
  };
  if (d.open) fill();
  d.addEventListener('toggle', () => {
    if (d.open) {
      state.open.add(g.id);
      fill();
    } else state.open.delete(g.id);
  });
  return d;
}

function setSelected(path, on) {
  if (on && state.photos.find((p) => p.path === path)?.deletePending) return;
  if (on) state.selected.add(path);
  else state.selected.delete(path);
  const li = state.cards.get(path);
  if (li) {
    li.classList.toggle('selected', on);
    li.querySelector('input').checked = on;
  }
}

function renderGrid() {
  const photos = state.photos.filter((p) => state.filter === 'all' || p.kind === state.filter);
  const note = $('view-note');
  note.textContent = '';
  if (state.view === 'all' || !photos.length) {
    $('grid').replaceChildren(gridOf(photos));
    return;
  }
  const places = state.places || null;
  if (state.view !== 'date' && state.places === null) note.textContent = 'Ortsnamen werden geladen …';
  if (state.view !== 'date' && state.places === false) {
    note.textContent = 'Ortsnamen sind noch nicht verfügbar (sie entstehen bei der nächsten Veröffentlichung).';
  }
  const groups = state.view === 'date' ? groupByDate(photos) : state.view === 'place' ? groupByPlace(photos, places) : groupBySameObject(photos, places, undefined, state.kinds.custom);
  if (!state.open) state.open = new Set(firstPath(groups));
  $('grid').replaceChildren(...groups.map((g) => groupEl(g, 0)));
}

function syncPicks() {
  for (const b of $('grid').querySelectorAll('button.pick')) b.syncPick?.();
}

const chosenPhotos = () => state.photos.filter((p) => state.selected.has(p.path));

function renderDelbar() {
  const n = state.selected.size;
  $('delbar').hidden = n === 0;
  document.body.classList.toggle('has-delbar', n > 0);
  $('delbar-info').textContent = `${n} ${n === 1 ? 'Foto' : 'Fotos'} ausgewählt`;
  $('delete').textContent = `${n === 1 ? 'Foto' : `${n} Fotos`} löschen`;
  $('delete').disabled = state.busy;
  $('select-none').disabled = state.busy;
  $('change-place').disabled = state.busy || !chosenPhotos().some(canChangePlace);
  syncPicks();
}

// --- Abläufe -------------------------------------------------------------------

async function load() {
  status('Lade die Fotoliste von GitHub …', 'loading');
  try {
    const r = await listPhotos({ token, repo });
    state.photos = r.photos;
    state.kinds = r.kinds;
    state.selected.clear();
    renderFilters();
    renderViews();
    renderGrid();
    renderDelbar();
    status(r.photos.length ? '' : 'Im Quell-Repo liegen noch keine Fotos.', r.photos.length ? '' : 'ok');
    await selectRequestedDelete();
    openRequestedMove();
  } catch (e) {
    status(e.message, 'warn');
  }
}

/**
 * Kommt man aus der öffentlichen Fotoseite über „Foto löschen“, wird das passende veröffentlichte Foto gesucht
 * und in der Liste vorausgewählt. Löschen und Bestätigen bleiben ein eigener Schritt.
 */
async function selectRequestedDelete() {
  const q = new URLSearchParams(location.search);
  const want = /^([a-z][a-z0-9_]*)\.([0-9a-f]{16})$/.exec(q.get('delete') ?? '');
  if (!want || !isKind(want[1])) return;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(q.get('date') ?? '') ? q.get('date') : null;
  const candidates = state.photos.filter((p) => p.state === 'published' && p.kind === want[1] && (!date || p.date === date));
  if (!candidates.length) return status('Das Foto aus dem Link liegt nicht (mehr) im Quell-Repo.', 'warn');
  status(`Suche das Foto (${candidates.length} Kandidaten) …`, 'loading');
  for (const p of candidates) {
    try {
      const bytes = await photoBytes({ token, repo, sha: p.sha });
      if ((await photoId(bytes)) !== want[2]) continue;
      state.view = 'all';
      state.filter = want[1];
      state.open = null;
      renderFilters();
      renderViews();
      renderGrid();
      setSelected(p.path, true);
      renderDelbar();
      status('Foto ausgewählt. Unten „Foto löschen“ wählen und den Vorgang bestätigen.', 'ok');
      state.cards.get(p.path)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    } catch {
      /* Kandidaten überspringen, die sich nicht laden lassen */
    }
  }
  status('Das Foto aus dem Link wurde im Quell-Repo nicht gefunden (vielleicht inzwischen verschoben oder gelöscht).', 'warn');
}

/**
 * Kommt man aus der öffentlichen Fotoseite („Position korrigieren“), steht im Link, welches Foto gemeint ist:
 * ?move=<art>.<kennung>&date=JJJJ-MM-TT&lat=…&lon=…
 * Hier im Quell-Repo heißen die Dateien aber anders (Art, Datum, Kurzprüfsumme), die Kennung kennt nur das
 * Verzeichnis. Darum werden die veröffentlichten Fotos derselben Art und desselben Tages geladen (meist wenige)
 * und das passende erkannt: an der Kennung (SHA-256 der Datei), sonst an der Position, wenn sie eindeutig ist. Dann öffnet sich
 * gleich die Großansicht mit dem Fadenkreuz zum Verschieben des Punkts. Hat man das Fadenkreuz schon auf der Fotoseite gesetzt, steht die neue
 * Position als &to=breite,länge im Link; der Dialog übernimmt sie (höchstens MAX_MOVE_TARGET_M vom alten Punkt).
 */
async function openRequestedMove() {
  const q = new URLSearchParams(location.search);
  const want = /^([a-z][a-z0-9_]*)\.([0-9a-f]{16})$/.exec(q.get('move') ?? '');
  if (!want || !isKind(want[1])) return;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(q.get('date') ?? '') ? q.get('date') : null;
  const lat = Number(q.get('lat'));
  const lon = Number(q.get('lon'));
  const candidates = state.photos.filter((p) => p.state === 'published' && p.kind === want[1] && (!date || p.date === date));
  if (!candidates.length) return status('Das Foto aus dem Link liegt nicht (mehr) im Quell-Repo.', 'warn');
  status(`Suche das Foto (${candidates.length} Kandidaten) …`, 'loading');
  // Die Kennung hat Vorrang vor der Position: erst alle Kandidaten auf die Kennung prüfen. Mehrere Fotos derselben Art
  // vom selben Tag können innerhalb von 2 m liegen; ein früher Treffer nur über die Position würde sonst das falsche
  // Foto öffnen (und beim Speichern dessen Position ändern).
  const byPos = [];
  for (const p of candidates) {
    try {
      const bytes = await photoBytes({ token, repo, sha: p.sha });
      const meta = readJpegMetadata(bytes);
      if (!Number.isFinite(meta?.lat) || !Number.isFinite(meta?.lon)) continue;
      if ((await photoId(bytes)) === want[2]) {
        status('', '');
        photoInfo(p, bytes); // schon geladen: die Großansicht braucht es nicht noch einmal
        return showPhoto(p, { edit: true, target: parseMoveTarget(q.get('to'), meta) });
      }
      if (Math.abs(meta.lat - lat) < 2e-5 && Math.abs(meta.lon - lon) < 2e-5) byPos.push({ p, meta }); // ca. 2 m
    } catch {
      /* dieses Foto überspringen, das nächste prüfen */
    }
  }
  // Ohne Treffer an der Kennung nur dann über die Position, wenn sie eindeutig ist
  if (byPos.length === 1) {
    status('', '');
    return showPhoto(byPos[0].p, { edit: true, target: parseMoveTarget(q.get('to'), byPos[0].meta) });
  }
  if (byPos.length > 1) {
    return status(`An dieser Stelle liegen ${byPos.length} Fotos derselben Art vom selben Tag. Bitte das richtige unten in der Liste wählen und dort „Position korrigieren“.`, 'warn');
  }
  status('Das Foto aus dem Link wurde im Quell-Repo nicht gefunden (vielleicht inzwischen verschoben oder gelöscht).', 'warn');
}

$('select-none').addEventListener('click', () => {
  for (const p of [...state.selected]) setSelected(p, false);
  renderDelbar();
});

/** Ort für alle ausgewählten Fotos auf einmal ändern. */
$('change-place').addEventListener('click', () => {
  const chosen = chosenPhotos();
  const photos = chosen.filter(canChangePlace);
  if (state.busy || !photos.length) return;
  const make = (tag, props) => Object.assign(document.createElement(tag), props);
  const form = placeForm(photos);
  const save = make('button', { type: 'button', textContent: 'Ort speichern', disabled: true });
  const cancel = make('button', { type: 'button', className: 'secondary', textContent: 'Abbrechen' });
  const msg = make('p', { className: 'status', role: 'status' });
  const row = make('div', { className: 'row' });
  row.append(save, cancel);
  const heading = make('h2', { id: 'place-title', textContent: `Ort von ${photos.length === 1 ? '1 Foto' : `${photos.length} Fotos`} ändern` });
  const dialog = make('dialog', { className: 'place-dialog' });
  dialog.setAttribute('aria-labelledby', 'place-title');
  dialog.append(heading, form.element);
  const skipped = chosen.length - photos.length;
  if (skipped) {
    const who = skipped === 1 ? '1 ausgewähltes Foto bleibt' : `${skipped} ausgewählte Fotos bleiben`;
    dialog.append(make('p', { className: 'hint', textContent: `${who} unverändert: Den Ort gibt es erst nach der Veröffentlichung.` }));
  }
  dialog.append(row, msg);
  let saving = false;
  form.onChange(() => (save.disabled = !form.place()));
  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', (e) => saving && e.preventDefault());
  dialog.addEventListener('close', () => dialog.remove());
  save.addEventListener('click', async () => {
    const controls = [...form.controls, save, cancel];
    controls.forEach((x) => (x.disabled = true));
    saving = true;
    msg.className = 'status loading';
    msg.textContent = 'Speichere …';
    try {
      const place = form.place();
      const r = await savePlace(photos, place);
      for (const p of photos) setSelected(p.path, false);
      renderDelbar();
      dialog.close();
      status('', 'ok');
      $('status').append(
        `Neuer Ort „${placeLabel(place)}“ gespeichert in `,
        make('a', { href: r.prUrl, target: '_blank', rel: 'noopener noreferrer', textContent: `Pull Request #${r.pr}` }),
        '. Er gilt, sobald der Pull Request gemergt ist.'
      );
      $('status').scrollIntoView({ block: 'center' });
    } catch (e) {
      msg.className = 'status warn';
      msg.textContent = e.message || 'Speichern fehlgeschlagen.';
      controls.forEach((x) => (x.disabled = false));
    } finally {
      saving = false;
    }
  });
  document.body.append(dialog);
  dialog.showModal();
});

async function loadPlaces() {
  if (!publicRepo) {
    state.places = false;
    return;
  }
  try {
    const res = await fetch(`https://raw.githubusercontent.com/${publicRepo}/main/places.json`, { cache: 'no-cache', referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.places = data?.format === 'open-object-photos-places/1' && data.files && data.cells ? data : false;
  } catch {
    state.places = false;
  }
  if (state.places) {
    try {
      const o = await loadPlaceOverrides({ token, repo });
      Object.assign(state.places.cells, o.cells); // gilt hier gleich nach dem Mergen, im Verzeichnis nach der Veröffentlichung
      state.placePending = o.pending;
    } catch (e) {
      console.warn('Von Hand gewählte Orte nicht geladen:', e.message);
    }
  }
  if (!state.photos.length) return;
  if (state.view !== 'date') renderGrid();
  else state.photos.forEach(syncPlaceBadge);
  renderDelbar();
}

$('delete').addEventListener('click', async () => {
  if (state.busy || !state.selected.size) return;
  const chosen = state.photos.filter((p) => state.selected.has(p.path));
  const published = chosen.filter((p) => p.state === 'published').map((p) => p.path);
  const byPr = new Map();
  for (const p of chosen.filter((x) => x.state === 'pending')) byPr.set(p.pr, [...(byPr.get(p.pr) ?? []), p.path]);
  const n = chosen.length;
  const ok = confirm(
    `${n === 1 ? 'Dieses Foto' : `Diese ${n} Fotos`} endgültig löschen?\n\n` +
      (published.length
        ? 'Veröffentlichte Fotos: Es wird ein Lösch-Pull-Request angelegt und gleich gemergt, wenn das Repo es erlaubt (sonst muss eine zweite Person ihn freigeben). Danach verschwinden sie mit der nächsten Veröffentlichung (meist wenige Minuten) aus dem öffentlichen Verzeichnis und aus der Karte. Nur im privaten Quell-Repo bleiben sie in der Git-Geschichte.\n'
        : '') +
      (byPr.size ? 'Eingereichte Fotos werden aus ihrem Pull Request genommen; bleibt dort keins übrig, wird er geschlossen.' : '')
  );
  if (!ok) return;
  state.busy = true;
  renderDelbar();
  status(`Lösche ${n === 1 ? '1 Foto' : `${n} Fotos`} …`, 'loading');
  const gone = new Set();
  let deletedCount = 0;
  let closedPrs = 0;
  let waiting = null; // offener Lösch-Pull-Request (Schutzregel verlangt Freigabe)
  try {
    if (published.length) {
      const r = await deletePhotos({ token, repo, paths: published });
      for (const p of r.missing) gone.add(p);
      if (r.merged) {
        for (const p of r.deleted) gone.add(p);
        deletedCount += r.deleted.length;
      } else if (r.pr) {
        waiting = r;
        for (const path of r.deleted) {
          const li = state.cards.get(path);
          const ph = state.photos.find((x) => x.path === path);
          if (ph) ph.deletePending = { pr: r.pr, prUrl: r.prUrl };
          state.selected.delete(path);
          if (li) markDeletePending(li, li.querySelector('.meta span'), li.querySelector('input'), { pr: r.pr, prUrl: r.prUrl });
        }
      }
    }
    for (const [pr, paths] of byPr) {
      const r = await withdrawPhotos({ token, repo, pr, paths });
      for (const p of [...r.deleted, ...r.missing]) gone.add(p);
      deletedCount += r.deleted.length;
      if (r.closed) closedPrs++;
    }
    const actions = Object.assign(document.createElement('a'), {
      href: `https://github.com/${repo}/actions`,
      target: '_blank',
      rel: 'noopener noreferrer',
      textContent: 'Veröffentlichung ansehen'
    });
    status('', waiting ? 'warn' : 'ok');
    const wn = waiting?.deleted.length ?? 0;
    $('status').append(
      deletedCount ? `Gelöscht: ${deletedCount === 1 ? '1 Foto' : `${deletedCount} Fotos`}. ` : waiting ? '' : 'Diese Fotos waren schon gelöscht. ',
      ...(closedPrs ? [`${closedPrs === 1 ? '1 Pull Request' : `${closedPrs} Pull Requests`} geschlossen. `] : []),
      ...(waiting
        ? [
            `Löschung von ${wn === 1 ? '1 Foto' : `${wn} Fotos`} beantragt: `,
            Object.assign(document.createElement('a'), { href: waiting.prUrl, target: '_blank', rel: 'noopener noreferrer', textContent: `Lösch-Pull-Request #${waiting.pr}` }),
            `. Das Repo lässt ihn nicht sofort zu${waiting.reason ? ` (GitHub: „${waiting.reason}“)` : ''}. Eine zweite Person muss ihn freigeben und mergen, erst dann verschwinden die Fotos. `
          ]
        : []),
      ...(deletedCount && published.length && !waiting ? ['Die Veröffentlichung läuft jetzt von selbst. ', actions] : [])
    );
  } catch (e) {
    status(`${gone.size ? `Teilweise gelöscht (${gone.size}). ` : ''}Nicht gelöscht: ${e.message}`, 'warn');
  } finally {
    state.photos = state.photos.filter((p) => !gone.has(p.path));
    for (const p of gone) {
      state.cards.delete(p);
      state.selected.delete(p);
    }
    renderFilters();
    renderViews();
    renderGrid();
    state.busy = false;
    renderDelbar();
  }
});

// --- Start ---------------------------------------------------------------------

if (!token || !repo) {
  $('access-missing').hidden = false;
  if (repo) $('upload-link-setup').href = `../upload/?repo=${encodeURIComponent(repo)}`;
} else {
  $('repo-line').hidden = false;
  $('repo-name').textContent = repo;
  $('upload-link').href = `../upload/?repo=${encodeURIComponent(repo)}`;
  loadPlaces();
  load();
}
