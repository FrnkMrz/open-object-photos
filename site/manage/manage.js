// Seite „Meine Fotos“: Fotos im Quell-Repo ansehen und löschen.
// Netzabrufe nur zu api.github.com mit dem Token, den die Seite „Foto bearbeiten“ auf diesem Gerät gemerkt hat.
// Fotos werden nur für die Vorschau geladen und bleiben im Browser.
import { KIND_LABELS_DE, KINDS, parseRepo } from '../packages/redact/core.js';
import { parseToken } from '../packages/redact/github.js';
import { deletePhotos, listPhotos, photoBytes, withdrawPhotos } from '../packages/redact/manage.js';
import { readJpegMetadata } from '../packages/core/jpeg-exif.js';

const $ = (id) => document.getElementById(id);
const REPO_KEY = 'oop-upload-repo';
const TOKEN_KEY = 'oop-github-token';
const PREVIEW_CONCURRENCY = 3;
const MAP_URL = 'https://openfiremap.org/';

const read = (k) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};

const repo = parseRepo(new URLSearchParams(location.search).get('repo') ?? '') ?? parseRepo(read(REPO_KEY) ?? '');
const token = parseToken(read(TOKEN_KEY) ?? '');

const state = { photos: [], filter: 'all', selected: new Set(), busy: false, cards: new Map() };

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
async function loadPreview(p) {
  const card = state.cards.get(p.path);
  if (!card) return;
  const thumb = card.querySelector('.thumb');
  try {
    const bytes = await photoBytes({ token, repo, sha: p.sha });
    const img = document.createElement('img');
    img.alt = `${KIND_LABELS_DE[p.kind]} ${p.date ?? ''}`.trim();
    img.src = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    img.addEventListener('load', () => URL.revokeObjectURL(img.src), { once: true });
    thumb.replaceChildren(img);
    let meta = null;
    try {
      meta = readJpegMetadata(bytes);
    } catch {
      /* ohne Position: kein Kartenlink */
    }
    if (Number.isFinite(meta?.lat) && Number.isFinite(meta?.lon)) {
      // Veröffentlichte Fotos: OpenFireMap öffnet gleich das Foto (Kennung = Anfang der SHA-256 der Datei, wie im Verzeichnis).
      // Eingereichte sind noch nicht im Verzeichnis: dann nur die Stelle auf der Karte.
      const id = p.state === 'published' ? await photoId(bytes) : null;
      const query = id ? `?photo=${p.kind}.${id}` : '';
      const a = Object.assign(document.createElement('a'), {
        href: `${MAP_URL}${query}#18/${meta.lat.toFixed(6)}/${meta.lon.toFixed(6)}`,
        target: '_blank',
        rel: 'noopener noreferrer',
        textContent: id ? 'Auf der Karte zeigen' : 'Stelle auf der Karte'
      });
      card.querySelector('.map').replaceChildren(a);
    }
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

const observer = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      observer.unobserve(e.target);
      const p = state.photos.find((x) => x.path === e.target.dataset.path);
      if (p) queue.push(p);
    }
    pump();
  },
  { rootMargin: '300px' }
);

// --- Anzeige -------------------------------------------------------------------

function renderFilters() {
  const counts = Object.fromEntries(KINDS.map((k) => [k, state.photos.filter((p) => p.kind === k).length]));
  const options = [['all', `Alle (${state.photos.length})`], ...KINDS.filter((k) => counts[k]).map((k) => [k, `${KIND_LABELS_DE[k]} (${counts[k]})`])];
  if (!options.some(([k]) => k === state.filter)) state.filter = 'all';
  $('filters').hidden = state.photos.length === 0;
  $('filters').replaceChildren(
    ...options.map(([k, label]) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'secondary', textContent: label });
      b.setAttribute('aria-pressed', String(k === state.filter));
      b.addEventListener('click', () => {
        state.filter = k;
        renderFilters();
        applyFilter();
      });
      return b;
    })
  );
}

function applyFilter() {
  for (const p of state.photos) state.cards.get(p.path).hidden = state.filter !== 'all' && p.kind !== state.filter;
}

function card(p) {
  const li = Object.assign(document.createElement('li'), { className: 'card' });
  li.dataset.path = p.path;
  const label = document.createElement('label');
  const thumb = Object.assign(document.createElement('div'), { className: 'thumb', textContent: 'Lädt …' });
  const meta = Object.assign(document.createElement('div'), { className: 'meta' });
  const box = Object.assign(document.createElement('input'), { type: 'checkbox' });
  box.addEventListener('change', () => {
    if (box.checked) state.selected.add(p.path);
    else state.selected.delete(p.path);
    li.classList.toggle('selected', box.checked);
    renderDelbar();
  });
  const text = document.createElement('span');
  text.append(Object.assign(document.createElement('strong'), { textContent: KIND_LABELS_DE[p.kind] }), document.createElement('br'), p.date ? `Aufnahme ${p.date.split('-').reverse().join('.')}` : 'ohne Datum');
  if (p.state === 'pending') {
    li.classList.add('pending');
    const badge = Object.assign(document.createElement('span'), { className: 'badge' });
    badge.append(
      'Wartet auf Freigabe · ',
      Object.assign(document.createElement('a'), { href: p.prUrl, target: '_blank', rel: 'noopener noreferrer', textContent: `PR #${p.pr}` })
    );
    text.append(document.createElement('br'), badge);
  }
  if (p.deletePending) markDeletePending(li, text, box, p.deletePending);
  meta.append(box, text);
  label.append(thumb, meta);
  li.append(label, Object.assign(document.createElement('div'), { className: 'map' }));
  return li;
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
  text.append(document.createElement('br'), badge);
}

function renderGrid() {
  state.cards.clear();
  const items = state.photos.map((p) => {
    const li = card(p);
    state.cards.set(p.path, li);
    return li;
  });
  $('grid').replaceChildren(...items);
  for (const li of items) observer.observe(li);
  applyFilter();
}

function renderDelbar() {
  const n = state.selected.size;
  $('delbar').hidden = n === 0;
  document.body.classList.toggle('has-delbar', n > 0);
  $('delbar-info').textContent = `${n} ${n === 1 ? 'Foto' : 'Fotos'} ausgewählt`;
  $('delete').textContent = `${n === 1 ? 'Foto' : `${n} Fotos`} löschen`;
  $('delete').disabled = state.busy;
  $('select-none').disabled = state.busy;
}

// --- Abläufe -------------------------------------------------------------------

async function load() {
  status('Lade die Fotoliste von GitHub …', 'loading');
  try {
    const r = await listPhotos({ token, repo });
    state.photos = r.photos;
    state.selected.clear();
    renderFilters();
    renderGrid();
    renderDelbar();
    status(r.photos.length ? '' : 'Im Quell-Repo liegen noch keine Fotos.', r.photos.length ? '' : 'ok');
  } catch (e) {
    status(e.message, 'warn');
  }
}

$('select-none').addEventListener('click', () => {
  state.selected.clear();
  for (const li of state.cards.values()) {
    li.classList.remove('selected');
    li.querySelector('input').checked = false;
  }
  renderDelbar();
});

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
      state.cards.get(p)?.remove();
      state.cards.delete(p);
      state.selected.delete(p);
    }
    renderFilters();
    applyFilter();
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
  load();
}
