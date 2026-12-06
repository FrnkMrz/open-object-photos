// Bearbeitungsseite: Foto wählen, Art, Position, schwärzen, Checkliste, bereinigtes JPEG speichern.
// Keine Netzabrufe (CSP connect-src 'none'); das Foto verlässt den Browser nur als Download.
// Eingereicht wird über GitHubs eigene Upload-Seite (Link), ohne Token und ohne Abruf von hier.
import {
  CHECKLIST_DE,
  getDevicePosition,
  githubUploadUrl,
  GPS_WARN_ACCURACY_M,
  KIND_LABELS_DE,
  KINDS,
  loadPhoto,
  parseLatLonText,
  parseRepo,
  rectFromPoints,
  renderCleanJpeg,
  suggestFileName,
  summarizeBatch,
  validateBeforeSave
} from '../packages/redact/browser.js';

const $ = (id) => document.getElementById(id);

const state = {
  photo: null, // { bitmap, width, height, source }
  kind: null,
  pos: null, // { lat, lon, accuracyM, origin: 'photo'|'device'|'manual' }
  rects: [],
  drag: null,
  checklist: {},
  downloadUrl: null,
  // Sammelmodus: null oder { items: [{ file, fromCamera, status: 'open'|'done'|'skipped', kind, savedName }], index }
  batch: null
};

// --- Einreichen über GitHub -----------------------------------------------------

// Quell-Repo: aus ?repo=konto/repo (Link der Wehr), sonst zuletzt verwendet. Kein Geheimnis, nur ein Name.
const REPO_KEY = 'oop-upload-repo';
{
  const fromUrl = parseRepo(new URLSearchParams(location.search).get('repo') ?? '');
  let stored = null;
  try {
    stored = parseRepo(localStorage.getItem(REPO_KEY) ?? '');
  } catch {
    /* Speicher gesperrt (privates Surfen) */
  }
  $('repo').value = fromUrl ?? stored ?? '';
}

function updateUploadLink() {
  const link = $('upload-link');
  const repo = parseRepo($('repo').value);
  const ok = Boolean(repo && state.kind);
  $('repo-error').textContent = $('repo').value.trim() && !repo ? 'Bitte in der Form konto/repo angeben, z. B. ff-rollhofen/fotos-quelle.' : '';
  if (ok) {
    link.href = githubUploadUrl(repo, state.kind);
    link.removeAttribute('aria-disabled');
    $('upload-target').textContent = `Ordner photos/${state.kind}/ in ${repo}`;
    try {
      localStorage.setItem(REPO_KEY, repo);
    } catch {
      /* egal */
    }
  } else {
    link.removeAttribute('href');
    link.setAttribute('aria-disabled', 'true');
    $('upload-target').textContent = repo ? '' : 'Erst das Quell-Repo eintragen.';
  }
  renderBatchLinks(repo);
}

/** Sammelmodus: je Art ein Upload-Link mit den Namen der gespeicherten Dateien. */
function renderBatchLinks(repo) {
  const inBatch = Boolean(state.batch);
  $('upload-single').hidden = inBatch;
  $('upload-batch').hidden = !inBatch;
  if (!inBatch) return;
  const { byKind } = summarizeBatch(state.batch.items);
  $('batch-links').replaceChildren(
    ...byKind.map((g) => {
      const box = Object.assign(document.createElement('div'), { className: 'batch-group' });
      const a = Object.assign(document.createElement('a'), {
        className: 'button',
        target: '_blank',
        rel: 'noopener noreferrer',
        textContent: `${g.label}: ${g.names.length} Foto${g.names.length === 1 ? '' : 's'} hochladen`
      });
      if (repo) a.href = githubUploadUrl(repo, g.kind);
      else a.setAttribute('aria-disabled', 'true');
      const hint = Object.assign(document.createElement('span'), {
        className: 'hint',
        textContent: repo ? ` Ordner photos/${g.kind}/. Diese Dateien wählen:` : ' Erst das Quell-Repo eintragen.'
      });
      const list = document.createElement('ul');
      list.append(...g.names.map((n) => Object.assign(document.createElement('li'), { textContent: n })));
      box.append(a, hint, list);
      return box;
    })
  );
}
$('repo').addEventListener('input', updateUploadLink);

// --- Aufbau ----------------------------------------------------------------

for (const kind of KINDS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'secondary';
  b.textContent = KIND_LABELS_DE[kind];
  b.dataset.kind = kind;
  b.setAttribute('aria-pressed', 'false');
  b.addEventListener('click', () => {
    state.kind = kind;
    for (const x of $('kinds').children) x.setAttribute('aria-pressed', String(x.dataset.kind === kind));
    refreshErrors();
  });
  $('kinds').append(b);
}

for (const item of CHECKLIST_DE) {
  const label = document.createElement('label');
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.id = `chk-${item.id}`;
  box.addEventListener('change', () => {
    state.checklist[item.id] = box.checked;
    refreshErrors();
  });
  label.append(box, document.createTextNode(item.text));
  $('checklist').append(label);
}

// --- Foto wählen -------------------------------------------------------------

async function onFile(file, fromCamera) {
  if (!file) return;
  resetResult();
  renderBatch();
  try {
    state.photo?.bitmap.close?.();
    state.photo = await loadPhoto(file);
  } catch (e) {
    $('work').hidden = true;
    state.photo = null;
    if (state.batch) {
      // Nicht lesbares Foto in der Sammlung: überspringen und mit dem nächsten weitermachen
      const it = state.batch.items[state.batch.index];
      if (it.status === 'open') it.status = 'skipped';
      alert(`${it.file.name || 'Foto'}: ${e.message} Es wird übersprungen.`);
      const j = nextOpen();
      if (j >= 0) return openItem(j);
      renderBatch();
      return;
    }
    alert(e.message);
    return;
  }
  state.rects = [];
  state.checklist = {};
  for (const box of $('checklist').querySelectorAll('input')) box.checked = false;
  state.pos = null;
  $('work').hidden = false;
  const s = state.photo.source;
  $('pos-photo').disabled = !s.hasGps;
  if (s.hasGps) usePosition({ lat: s.lat, lon: s.lon, accuracyM: s.accuracyM, origin: 'photo' });
  else if (fromCamera) await useDevicePosition();
  else showPosition();
  draw();
  refreshErrors();
  $('h-kind').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/**
 * Gewählte Dateien: ein einzelnes Foto ohne Sammlung wie bisher; mehrere Fotos starten eine Sammlung,
 * bei laufender Sammlung kommen neue Fotos (auch aus der Kamera) hinten dazu.
 */
function onFiles(files, fromCamera) {
  if (!files.length) return;
  if (!state.batch && files.length === 1) return onFile(files[0], fromCamera);
  if (!state.batch) state.batch = { items: [], index: 0 };
  const first = state.batch.items.length;
  state.batch.items.push(...files.map((file) => ({ file, fromCamera, status: 'open', kind: null, savedName: null })));
  openItem(first);
}

function openItem(i) {
  state.batch.index = i;
  return onFile(state.batch.items[i].file, state.batch.items[i].fromCamera);
}

/** Nächstes offenes Foto nach dem aktuellen (ringsum), sonst -1. */
function nextOpen() {
  const { items, index } = state.batch;
  for (let k = 1; k <= items.length; k++) {
    const j = (index + k) % items.length;
    if (items[j].status === 'open') return j;
  }
  return -1;
}

const STATUS_DE = { open: 'offen', done: 'gespeichert', skipped: 'übersprungen' };

function renderBatch() {
  const b = state.batch;
  $('batch').hidden = !b;
  $('batch-nav').hidden = !b;
  if (!b) return;
  const sum = summarizeBatch(b.items);
  $('batch-status').textContent =
    `Foto ${b.index + 1} von ${sum.total} · ${sum.done} gespeichert · ${sum.skipped} übersprungen · ${sum.open} offen` +
    (sum.open ? '' : ' · Alle erledigt, unten bei „7. Einreichen“ hochladen.');
  $('batch-list').replaceChildren(
    ...b.items.map((it, i) => {
      const li = document.createElement('li');
      if (i === b.index) li.setAttribute('aria-current', 'true');
      const btn = Object.assign(document.createElement('button'), { type: 'button', className: `secondary ${it.status}` });
      btn.textContent = `${it.file.name || 'Foto'} – ${STATUS_DE[it.status]}${it.status === 'done' ? ` (${KIND_LABELS_DE[it.kind]})` : ''}`;
      btn.addEventListener('click', () => openItem(i));
      li.append(btn);
      return li;
    })
  );
  $('batch-next').disabled = nextOpen() < 0;
  $('batch-skip').disabled = b.items[b.index].status !== 'open';
}

$('batch-next').addEventListener('click', () => {
  const j = nextOpen();
  if (j >= 0) openItem(j);
});
$('batch-skip').addEventListener('click', () => {
  state.batch.items[state.batch.index].status = 'skipped';
  const j = nextOpen();
  if (j >= 0) openItem(j);
  else {
    renderBatch();
    updateUploadLink();
    $('submit').hidden = summarizeBatch(state.batch.items).done === 0;
  }
});
$('batch-clear').addEventListener('click', () => {
  if (!confirm('Sammlung leeren? Bereits gespeicherte Dateien bleiben in „Downloads“.')) return;
  state.batch = null;
  state.photo?.bitmap.close?.();
  state.photo = null;
  resetResult();
  renderBatch();
  $('work').hidden = true;
});

// Warnung beim Verlassen, solange in der Sammlung noch Fotos offen sind
window.addEventListener('beforeunload', (e) => {
  if (state.batch && summarizeBatch(state.batch.items).open) e.preventDefault();
});

for (const id of ['camera', 'file']) {
  $(id).addEventListener('change', (e) => {
    const files = [...e.target.files];
    e.target.value = ''; // dieselbe Datei später erneut wählbar
    onFiles(files, id === 'camera');
  });
}

// --- Position ----------------------------------------------------------------

const ORIGIN_DE = { photo: 'aus dem Foto', device: 'vom Gerät', manual: 'von Hand' };

function usePosition(pos) {
  state.pos = pos;
  showPosition();
  refreshErrors();
}

function showPosition(message) {
  const el = $('pos-status');
  el.className = 'status';
  if (message) {
    el.textContent = message;
    el.classList.add('warn');
    return;
  }
  const p = state.pos;
  if (!p) {
    el.textContent = state.photo?.source.hasGps === false
      ? 'Das Foto enthält keine Position. Am Objekt die Geräteposition nehmen oder die Koordinaten von Hand eintragen.'
      : 'Noch keine Position.';
    el.classList.add('warn');
    return;
  }
  const acc = Number.isFinite(p.accuracyM) ? ` · Genauigkeit ±${Math.round(p.accuracyM)} m` : '';
  el.textContent = `Position ${ORIGIN_DE[p.origin]}: ${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}${acc}`;
  if (Number.isFinite(p.accuracyM) && p.accuracyM > GPS_WARN_ACCURACY_M) {
    el.textContent += ' – ungenau, am besten kurz warten und erneut abfragen.';
    el.classList.add('warn');
  } else {
    el.classList.add('ok');
  }
}

async function useDevicePosition() {
  showPosition('Position wird ermittelt …');
  try {
    const p = await getDevicePosition();
    usePosition({ ...p, origin: 'device' });
  } catch (e) {
    showPosition(e.message);
  }
}

$('pos-photo').addEventListener('click', () => {
  const s = state.photo?.source;
  if (s?.hasGps) usePosition({ lat: s.lat, lon: s.lon, accuracyM: s.accuracyM, origin: 'photo' });
});
$('pos-device').addEventListener('click', useDevicePosition);
$('pos-manual').addEventListener('click', () => {
  const p = parseLatLonText($('pos-text').value);
  if (!p) return showPosition('Koordinaten nicht erkannt. Beispiel: 49.45395, 11.07755');
  usePosition({ ...p, accuracyM: null, origin: 'manual' });
});

// --- Schwärzen -----------------------------------------------------------------

const canvas = $('canvas');
const ctx = canvas.getContext('2d');

function draw() {
  const ph = state.photo;
  if (!ph) return;
  // Vorschau in Bildschirmauflösung, Rechtecke in Bildkoordinaten
  const maxW = Math.min(1400, Math.round(canvas.parentElement.clientWidth * (window.devicePixelRatio || 1)));
  const scale = Math.min(1, maxW / ph.width);
  canvas.width = Math.round(ph.width * scale);
  canvas.height = Math.round(ph.height * scale);
  ctx.drawImage(ph.bitmap, 0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  for (const r of state.rects) ctx.fillRect(r.x * scale, r.y * scale, r.w * scale, r.h * scale);
  if (state.drag?.rect) {
    const r = state.drag.rect;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = Math.max(2, 3 * scale);
    ctx.fillRect(r.x * scale, r.y * scale, r.w * scale, r.h * scale);
    ctx.strokeRect(r.x * scale, r.y * scale, r.w * scale, r.h * scale);
    ctx.restore();
  }
  $('rect-count').textContent = state.rects.length ? `${state.rects.length} geschwärzte Fläche(n)` : 'Noch nichts geschwärzt.';
  $('undo').disabled = $('clear').disabled = state.rects.length === 0;
}

function toImageCoords(ev) {
  const b = canvas.getBoundingClientRect();
  return {
    x: ((ev.clientX - b.left) / b.width) * state.photo.width,
    y: ((ev.clientY - b.top) / b.height) * state.photo.height
  };
}

canvas.addEventListener('pointerdown', (ev) => {
  if (!state.photo) return;
  canvas.setPointerCapture(ev.pointerId);
  const p = toImageCoords(ev);
  state.drag = { start: p, rect: null };
});
canvas.addEventListener('pointermove', (ev) => {
  if (!state.drag) return;
  const p = toImageCoords(ev);
  state.drag.rect = rectFromPoints(state.drag.start.x, state.drag.start.y, p.x, p.y, state.photo.width, state.photo.height);
  draw();
});
function endDrag() {
  if (!state.drag) return;
  if (state.drag.rect) {
    state.rects.push(state.drag.rect);
    resetResult();
  }
  state.drag = null;
  draw();
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', () => {
  state.drag = null;
  draw();
});

$('undo').addEventListener('click', () => {
  state.rects.pop();
  resetResult();
  draw();
});
$('clear').addEventListener('click', () => {
  if (state.rects.length && !confirm('Alle Schwärzflächen entfernen?')) return;
  state.rects = [];
  resetResult();
  draw();
});

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(draw, 150);
});

// --- Speichern -----------------------------------------------------------------

function currentErrors() {
  return validateBeforeSave({ kind: state.kind, lat: state.pos?.lat, lon: state.pos?.lon, checklist: state.checklist });
}

function refreshErrors(show = false) {
  const errors = currentErrors();
  $('save').disabled = !state.photo;
  if (show) $('errors').replaceChildren(...errors.map((t) => Object.assign(document.createElement('li'), { textContent: t })));
  else if (!errors.length) $('errors').replaceChildren();
  return errors;
}

function resetResult() {
  if (state.downloadUrl) URL.revokeObjectURL(state.downloadUrl);
  state.downloadUrl = null;
  $('result').replaceChildren();
  // In der Sammlung bleibt „Einreichen“ sichtbar, sobald ein Foto gespeichert ist.
  $('submit').hidden = !(state.batch && summarizeBatch(state.batch.items).done);
}

$('save').addEventListener('click', async () => {
  if (refreshErrors(true).length) return;
  $('save').disabled = true;
  try {
    const s = state.photo.source;
    const info = {
      lat: state.pos.lat,
      lon: state.pos.lon,
      accuracyM: state.pos.accuracyM,
      bearingDeg: state.pos.origin === 'photo' ? s.bearingDeg : null,
      date: s.date
    };
    const { bytes, width, height } = await renderCleanJpeg(state.photo.bitmap, state.rects, info);
    const name = suggestFileName(state.kind, info.date, bytes);
    resetResult();
    state.downloadUrl = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    const a = Object.assign(document.createElement('a'), { href: state.downloadUrl, download: name, textContent: `${name} herunterladen` });
    const kept = [
      `Position ${info.lat.toFixed(6)}, ${info.lon.toFixed(6)}`,
      Number.isFinite(info.accuracyM) ? `Genauigkeit ±${Math.round(info.accuracyM)} m` : null,
      Number.isFinite(info.bearingDeg) ? `Blickrichtung ${Math.round(info.bearingDeg)}°` : null,
      info.date ? `Datum ${info.date}${s.dateFromFile ? ' (Dateidatum)' : ''}` : null
    ].filter(Boolean);
    const p = document.createElement('p');
    p.className = 'status ok';
    p.textContent = `Bereinigt: ${width}×${height} px, ${Math.round(bytes.length / 1024)} KB. Enthalten: ${kept.join(', ')}. Entfernt: Kameradaten, Uhrzeit, Originalname, alle übrigen Metadaten. Ordner im Quell-Repo: photos/${state.kind}/`;
    const img = Object.assign(document.createElement('img'), { src: state.downloadUrl, alt: 'Bereinigtes Foto' });
    $('result').append(p, a, img);
    a.click();
    if (state.batch) {
      Object.assign(state.batch.items[state.batch.index], { status: 'done', kind: state.kind, savedName: name });
      renderBatch();
    }
    $('submit').hidden = false;
    updateUploadLink();
  } catch (e) {
    $('errors').replaceChildren(Object.assign(document.createElement('li'), { textContent: e.message }));
  } finally {
    $('save').disabled = false;
  }
});
