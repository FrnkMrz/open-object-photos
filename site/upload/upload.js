// Bearbeitungsseite: Foto wählen, Art, Position, schwärzen, Checkliste, einreichen.
// Netzabrufe: api.github.com erst beim Einreichen (bereinigtes Foto und Token der einreichenden Person, neuer Zweig
// + Pull Request im Quell-Repo, siehe github.js). Außerdem lesend die öffentliche Registry und die Fotoverzeichnisse
// auf GitHub Pages, um veröffentlichte Fotos am Objekt zu zählen (Höchstzahl je Objekt).
// Das Original verlässt den Browser nie.
import { REPO_KEY, TOKEN_KEY, readLogin, writeAccess } from '../access-storage.js';
import {
  CHECKLIST_DE,
  countAtObject,
  DEFAULT_MATCH_RADIUS_M,
  extractSourceInfo,
  findDuplicates,
  getDevicePosition,
  githubUploadUrl,
  GPS_WARN_ACCURACY_M,
  loadPhoto,
  MAX_PHOTOS_PER_OBJECT,
  objectLimitMessage,
  parseLatLonText,
  parseRepo,
  RIGHTS_TEXT,
  rectFromPoints,
  renderCleanJpeg,
  sourceFingerprint,
  suggestFileName,
  summarizeBatch,
  validateBeforeSave
} from '../packages/redact/browser.js';
import { loadPublisherKinds, parseToken, submitPhotos } from '../packages/redact/github.js';
import { labelFor, publisherKinds, startKind } from '../packages/redact/kinds.js';
import { bearingDeg, distanceM } from '../packages/core/geo.js';
import { compassLabelDe, PhotoReader } from '../packages/reader/index.js';
import { countText, coverage, hintBoxes, MIN_COVER, remainingBlocks, suggestRects } from '../packages/scan/suggest.js';
import { objectSymbol } from './map-symbols.js';
import { loadSaved, removeSaved, saveItem } from './saved.js';
import { createScanQueue } from './scan-queue.js';
import { objectPositionProblem } from '../packages/core/jpeg-exif.js';

const $ = (id) => document.getElementById(id);
// Auswahlfelder: Kamera, ein Foto (wie bisher, ohne Mehrfachauswahl: der iOS-Dialog bleibt der einfache) und mehrere Fotos
const PICKERS = ['camera', 'file', 'files'];

// Computer: Maus als Hauptzeiger und kein Touch (iPad mit Tastatur hat Touch und bleibt bei den drei Knöpfen).
// Dort zeigt die Seite nur „Fotos wählen“ mit Mehrfachauswahl; die anderen Knöpfe öffneten auch den Finder, aber nur für ein Foto.
const isDesktop = matchMedia('(hover: hover) and (pointer: fine)').matches && !(navigator.maxTouchPoints > 0);
document.documentElement.classList.toggle('desktop', isDesktop);
if (isDesktop) $('files-label').classList.remove('secondary');

const state = {
  photo: null, // { bitmap, width, height, source }
  kinds: publisherKinds(null), // Arten des Herausgebers (kinds.js); bis sie geladen sind: nur die Feuerwehr-Arten
  kind: 'fire_hydrant', // jedes neue Foto startet mit startKind() (nie die Art des vorigen Fotos übernehmen)
  kindChosen: false, // Art des offenen Fotos selbst gewählt (oder schon übernommen)
  object: null, // { lat, lon } des fotografierten Objekts, freiwillig (nur wenn state.kinds.open)
  mapSets: 'camera', // was ein Tipp auf die Karte setzt: 'camera' oder 'object'
  pos: null, // { lat, lon, accuracyM, origin: 'photo'|'device'|'manual' }
  rects: [],
  drag: null,
  checklist: {},
  limitMsg: null, // Höchstzahl Fotos am Objekt erreicht (Meldung) oder null
  dupNote: null, // Hinweis, dass dieses Foto doppelt ist, oder null
  singleKeys: null, // Einzelfoto: Prüfsumme und Fingerabdruck, für den Verlauf nach dem Einreichen
  urls: [], // Objekt-URLs der Vorschau/Kopie, werden beim Zurücksetzen freigegeben
  batchUrls: [], // Objekt-URLs der Download-Links der Sammlung (Notweg), eigene Lebensdauer
  submittedName: null, // Einzelfoto: schon eingereicht (gleicher Name = gleicher Inhalt)
  token: null,
  busy: false, // während Bereinigen/Einreichen: keine Navigation, kein neues Foto
  loadSeq: 0, // zählt Ladevorgänge; ein überholter Ladevorgang verwirft sein Ergebnis
  hints: [], // unsichere Befunde der Prüfung (nur umrandet, nicht geschwärzt), Originalkoordinaten
  scanApplied: false, // Vorschläge der Prüfung für das offene Foto schon eingesetzt (nur einmal je Öffnen)
  // Sammelmodus: null oder { items: [{ file, fromCamera, status: 'open'|'done'|'sent'|'skipped'|'duplicate', kind, savedName, bytes, pr,
  //   sha, fingerprint, hasGps, pos, note, name? }], index }. Wiederhergestellte Fotos (saved.js) haben file: null und name.
  batch: null
};

// --- GitHub-Zugang ---------------------------------------------------------------

// Quell-Repo: aus ?repo=konto/repo (Link der Wehr), sonst zuletzt verwendet. Kein Geheimnis, nur ein Name.
const store = {
  get: (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null; // Speicher gesperrt (privates Surfen)
    }
  },
  set: (k, v) => {
    try {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch {
      /* egal */
    }
  }
};
// Auf diesem Gerät schon eingereichte Fotos (Prüfsumme der Originaldatei und Fingerabdruck), nur zum Aussortieren
// doppelter Fotos. Bleibt lokal, geht nirgends hin.
const HISTORY_KEY = 'oop-submitted';
const HISTORY_MAX = 3000;
function loadHistory() {
  try {
    const h = JSON.parse(store.get(HISTORY_KEY) ?? '{}');
    return { sha: new Set(Array.isArray(h.sha) ? h.sha : []), fingerprint: new Set(Array.isArray(h.fingerprint) ? h.fingerprint : []) };
  } catch {
    return { sha: new Set(), fingerprint: new Set() };
  }
}
function remember(items) {
  const h = loadHistory();
  for (const it of items) {
    if (it.sha) h.sha.add(it.sha);
    if (it.fingerprint) h.fingerprint.add(it.fingerprint);
  }
  store.set(HISTORY_KEY, JSON.stringify({ sha: [...h.sha].slice(-HISTORY_MAX), fingerprint: [...h.fingerprint].slice(-HISTORY_MAX) }));
}

/** Prüfsumme (SHA-256, hex) und Fingerabdruck einer Originaldatei, ohne das Bild zu dekodieren. */
async function fileKeys(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const info = extractSourceInfo(bytes);
  let sha = null;
  try {
    sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    /* ohne sichere Verbindung kein crypto.subtle: dann nur der Fingerabdruck */
  }
  return { sha, fingerprint: sourceFingerprint(info), hasGps: info.hasGps };
}

// --- Automatische Prüfung (Plan 4.6.2, Stufe 2) ------------------------------------
// Gleich nach der Auswahl läuft jedes Foto im Hintergrund durch dieselben Modelle wie der Check im Pull Request.
// Funde (Gesicht, Person, Kennzeichen) sind beim Öffnen schon als Schwärzflächen gesetzt; ein anzügliches Foto lässt
// sich nicht übernehmen. Wer vor dem Ende der Prüfung übernimmt, bekommt das Foto zurück, falls noch etwas offen ist.

let modelLoad = null; // { loaded, total } solange die Modelle laden
const scanQueue = createScanQueue({
  onChange: (item) => onScanChange(item),
  onLoad: (p) => {
    modelLoad = p.loaded < p.total ? p : null;
    if (currentItem()?.scan?.status === 'running') showScan();
  }
});

/** Eintrag des offenen Fotos (Sammlung) oder das Einzelfoto. */
function currentItem() {
  return state.batch ? (state.batch.items[state.batch.index] ?? null) : state.singleKeys;
}

/** Rechtecke ohne Zusatzfelder (für Speicherung am Eintrag). */
const plainRects = (rects) => rects.map(({ x, y, w, h }) => ({ x, y, w, h }));

/** Was der Check im Pull Request am übernommenen Stand noch sperren würde (null: keine Prüfung vorhanden). */
function blocksOf(item, rects) {
  if (item?.scan?.status !== 'done') return null;
  return remainingBlocks(item.scan.result, rects, item.scan.scale);
}

function blockText(rb) {
  if (rb.nsfw) return 'Die automatische Prüfung hält dieses Foto für anzüglich. So ein Foto kann nicht eingereicht werden.';
  return `Die automatische Prüfung hat ${countText(rb.open)} gefunden, das nicht geschwärzt ist.`;
}

function onScanChange(item) {
  if (item === currentItem() && state.photo) {
    applyScan();
    showScan();
    refreshErrors();
  }
  recheckTaken(item);
  if (state.batch) renderBatch();
}

/**
 * Übernommenes Foto gegen die Prüfung halten: item.rects sind genau die Flächen, die im gespeicherten JPEG stecken.
 * Würde der Check etwas sperren, geht das Foto zurück auf „offen“. Läuft nach dem Übernehmen und, falls die Prüfung
 * erst danach fertig wird, aus onScanChange.
 */
function recheckTaken(item) {
  if (item.status !== 'done' || !item.rects) return;
  const rb = blocksOf(item, item.rects);
  if (!rb || !(rb.nsfw || rb.open.length)) return;
  removeSaved([item.savedName]);
  Object.assign(item, { status: 'open', bytes: null, note: `${blockText(rb)} Bitte erneut öffnen${rb.nsfw ? ' und überspringen' : ' und schwärzen'}.` });
  batchNote(`${item.file?.name || 'Ein Foto'}: zurückgestellt. ${item.note}`, 'warn');
}

/** Vorschläge der Prüfung einmal je Öffnen einsetzen (die Person kann sie danach entfernen). */
function applyScan() {
  const it = currentItem();
  if (state.scanApplied || it?.scan?.status !== 'done' || !state.photo) return;
  state.scanApplied = true;
  const { result, scale } = it.scan;
  state.rects = [...suggestRects(result.findings, scale, state.photo.width, state.photo.height), ...state.rects];
  // Hinweise, die ohnehin in einer geschwärzten Fläche liegen, nur ablenken
  state.hints = hintBoxes(result.findings, scale).filter((h) => coverage(h, state.rects) < MIN_COVER);
  draw();
}

function showScan() {
  const el = $('scan-status');
  const it = currentItem();
  const sc = it?.scan;
  el.className = 'status';
  if (!sc) {
    el.textContent = '';
    return;
  }
  if (sc.status === 'queued' || sc.status === 'running') {
    el.classList.add('loading');
    el.textContent = modelLoad
      ? `Automatische Prüfung: Prüfmodelle werden geladen (einmalig, ${Math.round(modelLoad.loaded / 1e6)} von ${Math.round(modelLoad.total / 1e6)} MB) …`
      : 'Automatische Prüfung (Gesichter, Personen, Kennzeichen, anzügliche Inhalte) läuft im Hintergrund …';
    return;
  }
  if (sc.status === 'off') {
    el.textContent = `Automatische Prüfung nicht verfügbar (${sc.error}). Selbst genau ansehen; beim Einreichen prüft GitHub trotzdem.`;
    return;
  }
  const f = sc.result.findings;
  const nsfw = f.some((x) => x.type === 'nsfw' && x.level === 'block');
  const found = f.filter((x) => x.level === 'block' && x.type !== 'nsfw');
  const open = remainingBlocks(sc.result, state.rects, sc.scale).open;
  const parts = [];
  if (nsfw) parts.push(blockText({ nsfw: true }));
  if (found.length && open.length) {
    parts.push(`${countText(found)} gefunden, davon ${countText(open)} nicht geschwärzt: so würde das Foto bei der Veröffentlichung gesperrt.`);
  } else if (found.length) {
    parts.push(`${countText(found)} gefunden und vorsorglich geschwärzt (gelb umrandet). Passt eine Fläche nicht: antippen entfernt sie.`);
  }
  if (state.hints.length) parts.push(`Orange gestrichelt: unsicher (${countText(state.hints)}), bitte selbst ansehen.`);
  if (!parts.length) parts.push('Nichts gefunden. Hausnummern, Namen und Schilder erkennt sie nicht: bitte trotzdem selbst ansehen.');
  el.classList.add(nsfw || found.length || state.hints.length ? 'warn' : 'ok');
  el.textContent = `Automatische Prüfung: ${parts.join(' ')}`;
}

// Veröffentlichte Fotos am Objekt zählen (nur im eigenen Verzeichnis): öffentliche Registry neben dieser Seite, Verzeichnisse auf GitHub Pages
let reader = null;
const directoryReader = () => new PhotoReader({ registryUrl: new URL('../registry/publishers.json', location.href).href });
async function publishedAt({ lat, lon, kind }) {
  reader ??= directoryReader();
  const d = 0.002; // ≈ 200 m: Manifeste rund um die Position
  await reader.loadManifestsFor([lon - d, lat - d, lon + d, lat + d]);
  if (!reader.hasPhotosNear({ lat, lon, kind })) return 0;
  // Die Grenze je Objekt gilt je Verzeichnis: Fotos anderer Wehren am selben Objekt zählen nicht mit.
  // Eigenes Verzeichnis nur bekannt, wenn die Seite über den Knopf der Startseite geöffnet wurde; sonst (auch bei
  // abweichendem öffentlichem Repo oder eigenem Hosting) alle zählen: lieber zu streng als die Grenze umgehen.
  const own = linkedDirectory(currentRepo());
  const photos = await reader.photosNear({ lat, lon, kind, radiusM: DEFAULT_MATCH_RADIUS_M });
  return photos.filter((p) => !own || p.imageUrl.startsWith(own)).length;
}

const repoFromLink = parseRepo(new URLSearchParams(location.search).get('repo') ?? '');
// Repo aus dem Link gleich merken: Wer die Seite später ohne ?repo öffnet (Lesezeichen, Home-Bildschirm), hat es trotzdem
if (repoFromLink) {
  writeAccess(REPO_KEY, repoFromLink, 'sessionStorage');
  store.set(REPO_KEY, repoFromLink);
}
$('repo').value = repoFromLink ?? parseRepo(readLogin(REPO_KEY) ?? '') ?? '';
if (parseRepo($('repo').value)) $('manage-link').href = `../manage/?repo=${encodeURIComponent(parseRepo($('repo').value))}`;
state.token = parseToken(readLogin(TOKEN_KEY) ?? '');

const currentRepo = () => parseRepo($('repo').value);

// Rückweg zum öffentlichen Fotoverzeichnis: aus ?back= (Link von dessen Startseite), gemerkt zusammen mit dem Repo;
// sonst die übliche Adresse <konto>.github.io/fotos/ (Standard im Veröffentlichen-Workflow).
const BACK_KEY = 'oop-upload-back';
const backFromLink = (() => {
  try {
    const u = new URL(new URLSearchParams(location.search).get('back') ?? '');
    return u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
})();
if (backFromLink && repoFromLink) store.set(BACK_KEY, JSON.stringify({ repo: repoFromLink, url: backFromLink }));
/** Adresse des eigenen Verzeichnisses, nur wenn sie aus dem Link seiner Startseite stammt (dort steht die echte). */
function linkedDirectory(repo) {
  if (!repo) return null;
  try {
    const saved = JSON.parse(store.get(BACK_KEY) ?? 'null');
    if (saved?.repo === repo && /^https:\/\//.test(saved.url)) return saved.url;
  } catch {
    /* kaputter Eintrag */
  }
  return null;
}
/** Rückweg: bekannte Adresse, sonst geraten (nur für den Link, nie als Nachweis, welches Verzeichnis das eigene ist). */
function backUrl(repo) {
  if (!repo) return null;
  return linkedDirectory(repo) ?? `https://${repo.split('/')[0].toLowerCase()}.github.io/fotos/`;
}
function showBackLink() {
  const url = backUrl(currentRepo());
  $('back-wrap').hidden = !url;
  if (!url) return;
  const u = new URL(url);
  $('back-link').href = url;
  $('back-link').textContent = `← Fotoverzeichnis (${u.host}${u.pathname.replace(/\/$/, '')})`;
}
showBackLink();
$('repo').addEventListener('input', showBackLink);

/** Link zum Anlegen des Tokens, vorausgefüllt (Name, Ablauf, Rechte); Organisation aus dem Quell-Repo. */
function tokenLink(repo) {
  const q = new URLSearchParams({
    name: 'OpenFireMap Fotos',
    description: 'Fotos einreichen über die Bearbeiten-Seite',
    ...(repo ? { target_name: repo.split('/')[0] } : {}),
    expires_in: '366',
    contents: 'write',
    pull_requests: 'write'
  });
  return `https://github.com/settings/personal-access-tokens/new?${q}`;
}

/**
 * Zugang eingerichtet: nur eine Zeile mit „Token verwerfen“. Sonst der Einrichtungsbereich, aufgeklappt.
 */
function showAccess(message, kind) {
  $('token-new').href = tokenLink(currentRepo());
  const ready = Boolean(state.token && currentRepo());
  $('access-ready').hidden = !ready;
  $('access').hidden = ready;
  $('access-repo').textContent = ready ? currentRepo() : '';
  $('access-state').textContent = '· noch nicht eingerichtet';
  $('token').placeholder = state.token ? 'Token ist eingetragen (zum Ändern neu einfügen)' : 'github_pat_…';
  $('access-status').className = `status ${kind ?? ''}`;
  $('access-status').textContent = message ?? '';
  if (!ready) $('access').open = true;
}

$('access-save').addEventListener('click', () => {
  const repo = currentRepo();
  if (!repo) {
    showAccess('Das Feld „Quell-Repo“ ist noch leer: bitte eintippen, z. B. ff-rollhofen/fotos-quelle.', 'warn');
    $('repo').focus();
    return;
  }
  const typed = $('token').value.trim();
  if (typed) {
    const tok = parseToken(typed);
    if (!tok) return showAccess('Das sieht nicht nach einem GitHub-Token aus (beginnt mit github_pat_).', 'warn');
    state.token = tok;
  }
  if (!state.token) return showAccess('Bitte den Token einfügen.', 'warn');
  $('token').value = '';
  store.set(REPO_KEY, repo);
  writeAccess(REPO_KEY, repo, 'sessionStorage');
  writeAccess(TOKEN_KEY, state.token, 'sessionStorage');
  store.set(TOKEN_KEY, $('remember').checked ? state.token : null);
  showAccess();
  $('access-forget').focus();
  loadKinds();
});
$('access-forget').addEventListener('click', () => {
  state.token = null;
  store.set(TOKEN_KEY, null);
  writeAccess(TOKEN_KEY, null, 'sessionStorage');
  $('token').value = '';
  showAccess('Token verworfen. Zum Einreichen neu einrichten.', 'ok');
  $('token').focus();
});
showAccess();
$('repo').addEventListener('input', () => ($('token-new').href = tokenLink(currentRepo())));

/** Prüft vor dem Einreichen, ob Zugang und Repo da sind; sonst Hinweis und Zugangsbereich öffnen. */
/** Rechtebestätigung vor dem Einreichen einer Sammlung: schon abgehakt, oder jetzt per Rückfrage. */
function confirmRights() {
  if (state.checklist.rights === true) return true;
  if (!confirm(`${RIGHTS_TEXT}.\n\nMit „OK“ bestätigst du das für alle Fotos dieser Sammlung.`)) return false;
  state.checklist.rights = true;
  $('chk-rights').checked = true;
  return true;
}

function accessReady(statusEl) {
  if (state.token && currentRepo()) return true;
  statusEl.className = 'status warn';
  statusEl.textContent = 'Zum Einreichen fehlt noch der GitHub-Zugang (oben). Danach erneut tippen.';
  $('access').open = true;
  $('access').scrollIntoView({ behavior: 'smooth', block: 'start' });
  return false;
}

/**
 * Notweg ohne Token: Kopie herunterladen und über GitHubs Upload-Seite einreichen.
 * urls: Liste, in der die Download-Adressen landen. Wer den Kasten entfernt, gibt sie frei
 * (Einzelfoto: state.urls über resetResult, Sammlung: state.batchUrls über setBatchResult).
 */
function fallbackBox(files, urls) {
  const d = document.createElement('details');
  d.append(Object.assign(document.createElement('summary'), { textContent: 'Ohne Token: Datei herunterladen und bei GitHub hochladen' }));
  const repo = currentRepo();
  for (const kind of new Set(files.map((f) => f.kind))) {
    const group = files.filter((f) => f.kind === kind);
    const p = document.createElement('p');
    for (const f of group) {
      const url = URL.createObjectURL(new Blob([f.bytes], { type: 'image/jpeg' }));
      urls.push(url);
      p.append(Object.assign(document.createElement('a'), { href: url, download: f.name, textContent: `${f.name} herunterladen` }), document.createElement('br'));
    }
    if (repo) {
      p.append(
        Object.assign(document.createElement('a'), {
          href: githubUploadUrl(repo, kind),
          target: '_blank',
          rel: 'noopener noreferrer',
          textContent: `Upload-Seite für ${labelFor(state.kinds, kind)} öffnen`
        })
      );
    }
    d.append(p);
  }
  d.append(
    Object.assign(document.createElement('p'), {
      className: 'hint',
      textContent: 'Auf der Upload-Seite die Dateien wählen, „Create a new branch … and start a pull request“, „Commit changes“, „Create pull request“.'
    })
  );
  return d;
}

function prLink(url, number) {
  return Object.assign(document.createElement('a'), { href: url, target: '_blank', rel: 'noopener noreferrer', className: 'button secondary', textContent: `Pull Request #${number} ansehen` });
}

// --- Aufbau ----------------------------------------------------------------

function renderKinds() {
  $('kinds').replaceChildren(
    ...state.kinds.offered.map((kind) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'secondary';
      b.textContent = labelFor(state.kinds, kind);
      b.dataset.kind = kind;
      b.setAttribute('aria-pressed', String(kind === state.kind));
      b.addEventListener('click', () => {
        state.kindChosen = true;
        setKind(kind);
        if (state.pos) syncPositionMap(state.pos);
        refreshErrors();
        checkLimit();
      });
      return b;
    })
  );
}

/** kind null: noch keine Art gewählt (Herausgeber mit eigenen Arten). */
function setKind(kind) {
  state.kind = kind;
  for (const x of $('kinds').children) x.setAttribute('aria-pressed', String(x.dataset.kind === kind));
  const symbol = objectSymbol(kind);
  $('legend-object').innerHTML = symbol;
  $('legend-osm').hidden = !symbol; // nur für Feuerwehr-Arten zeigt die Karte Objekte aus OpenStreetMap
}

/** Arten übernehmen: Knöpfe neu bauen, Objektposition ein- oder ausblenden, Vorauswahl anpassen. */
function useKinds(kinds) {
  state.kinds = kinds;
  renderKinds();
  if (!kinds.offered.includes(state.kind) || !state.kindChosen) {
    state.kindChosen = false;
    setKind(startKind(kinds));
  }
  for (const el of document.querySelectorAll('.object-only')) el.hidden = !kinds.open;
  const own = Object.values(kinds.custom).map((d) => d.label);
  $('lead-kinds').textContent = own.length ? own.join(', ') : LEAD_KINDS;
  if (!kinds.open) {
    state.object = null;
    state.mapSets = 'camera';
  }
  showObject();
  if (state.photo) {
    syncPositionMap(state.pos);
    refreshErrors();
    checkLimit();
  }
  renderBatch();
}
const LEAD_KINDS = $('lead-kinds').textContent;

/**
 * Arten des eingetragenen Quell-Repos laden: mit Token aus publisher.json (gilt), sonst aus dem öffentlichen
 * Verzeichnis (Registry). Klappt beides nicht, bleiben die Feuerwehr-Arten; das Einreichen prüft ohnehin noch einmal.
 */
let kindsFor = null; // zuletzt angefragtes Repo samt Zugang, gegen doppelte und überholte Abfragen
let kindsRepo = null; // Repo, dessen Arten gerade gelten
async function loadKinds() {
  const repo = currentRepo();
  const key = `${repo?.toLowerCase()} ${Boolean(state.token)}`;
  if (key === kindsFor) return;
  kindsFor = key;
  let kinds = null;
  if (repo && state.token) kinds = await loadPublisherKinds({ token: state.token, repo });
  if (repo && !kinds) {
    try {
      const known = await directoryReader().loadRegistry();
      const url = linkedDirectory(repo) ?? known.find((p) => p.sourceRepo === repo.toLowerCase())?.url;
      const res = url ? await fetch(new URL('manifest.json', url), { credentials: 'omit', cache: 'no-cache' }) : null;
      if (res?.ok) kinds = publisherKinds(await res.json());
    } catch {
      /* kein Verzeichnis erreichbar */
    }
  }
  if (key !== kindsFor) return; // inzwischen anderes Repo oder anderer Zugang
  if (!kinds) {
    kindsFor = null; // beim nächsten Anlass erneut versuchen
    if (repo && repo === kindsRepo) return; // schon bekannte Arten desselben Repos behalten
  }
  kindsRepo = kinds ? repo : null;
  useKinds(kinds ?? publisherKinds(null));
}

for (const item of CHECKLIST_DE) {
  const label = document.createElement('label');
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.id = `chk-${item.id}`;
  box.checked = !item.confirm; // Rechtebestätigung nie vorausgefüllt
  state.checklist[item.id] = box.checked;
  box.addEventListener('change', () => {
    state.checklist[item.id] = box.checked;
    refreshErrors();
  });
  label.append(box, document.createTextNode(item.text));
  if (item.confirm) label.className = 'confirm';
  $('checklist').append(label);
}

// --- Foto wählen -------------------------------------------------------------

async function onFile(file, fromCamera) {
  if (!file) return;
  resetResult();
  renderBatch();
  const seq = ++state.loadSeq;
  // Altes Foto sofort verwerfen: Während des Ladens darf nichts mehr unter dem neuen Eintrag gespeichert werden
  state.photo?.bitmap.close?.();
  state.photo = null;
  refreshErrors();
  let loaded;
  fileStatus(`Foto ist angekommen (${Math.round(file.size / 1024)} KB), wird geöffnet …`, 'loading');
  try {
    loaded = await loadPhoto(file);
  } catch (e) {
    if (seq !== state.loadSeq) return; // inzwischen anderes Foto gewählt
    fileStatus(e.message, 'warn');
    $('work').hidden = true;
    state.photo = null;
    if (state.batch) {
      // Nicht lesbares Foto in der Sammlung: überspringen und mit dem nächsten weitermachen
      const it = state.batch.items[state.batch.index];
      if (it.status === 'open') it.status = 'skipped';
      alert(`${it.file.name || 'Foto'}: ${e.message} Es wird übersprungen.`);
      return advance();
    }
    alert(e.message);
    return;
  }
  if (seq !== state.loadSeq) {
    loaded.bitmap.close?.(); // inzwischen anderes Foto gewählt
    return;
  }
  fileStatus(
    `Foto geöffnet: ${loaded.width}×${loaded.height} px, ${loaded.source.hasGps ? 'Position aus dem Foto übernommen' : 'keine Position im Foto (unten setzen)'}.`,
    loaded.source.hasGps ? 'ok' : 'warn'
  );
  state.photo = loaded;
  state.rects = [];
  state.hints = [];
  state.scanApplied = false;
  // Haken vorausgefüllt (wer etwas sieht, nimmt den Haken heraus und schwärzt). Die Rechtebestätigung bleibt, wie
  // die Person sie in dieser Sitzung gesetzt hat (nie von selbst an).
  state.checklist = Object.fromEntries(CHECKLIST_DE.map((c) => [c.id, c.confirm ? state.checklist[c.id] === true : true]));
  for (const c of CHECKLIST_DE) $(`chk-${c.id}`).checked = state.checklist[c.id];
  state.pos = null;
  $('pos-text').value = '';
  state.object = null;
  state.mapSets = 'camera';
  state.limitMsg = null;
  const it = state.batch?.items[state.batch.index];
  // Art je Foto: schon übernommene behalten ihre Art, alle anderen starten mit startKind() (Hydrant oder gar keine). Die Art des vorigen Fotos
  // mitzunehmen war eine Falle: Einmal „Feuerwache“ getippt, und die ganze Sammlung wurde als Wache eingereicht.
  const taken = it && (it.status === 'done' || it.status === 'sent') && state.kinds.offered.includes(it.kind);
  state.kindChosen = Boolean(taken);
  setKind(taken ? it.kind : startKind(state.kinds));
  if (state.kinds.open && it?.object) state.object = { ...it.object };
  showObject();
  state.dupNote = it?.note ?? null;
  $('work').hidden = false;
  syncPositionMap(null, { centerMap: true });
  const s = state.photo.source;
  $('pos-photo').disabled = !s.hasGps;
  if (it?.pos && Number.isFinite(it.pos.lat) && Number.isFinite(it.pos.lon)) {
    usePosition(
      { ...it.pos, accuracyM: Number.isFinite(it.pos.accuracyM) ? it.pos.accuracyM : null, origin: it.pos.origin ?? 'manual' },
      { centerMap: true }
    );
  } else if (s.hasGps) usePosition({ lat: s.lat, lon: s.lon, accuracyM: s.accuracyM, origin: 'photo' }, { centerMap: true });
  else if (fromCamera) await useDevicePosition();
  else {
    showPosition();
    syncPositionMap(null, { centerMap: true });
  }
  const cur = currentItem();
  if (cur && !cur.scan) scanQueue.add(cur); // z. B. als doppelt aussortiert und trotzdem geöffnet
  if (cur?.scan?.status === 'queued') scanQueue.prioritize(cur);
  applyScan();
  showScan();
  draw();
  refreshErrors();
  renderBatch();
  $('h-kind').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/**
 * Gewählte Dateien: ein einzelnes Foto ohne Sammlung wie bisher; mehrere Fotos starten eine Sammlung,
 * bei laufender Sammlung kommen neue Fotos (auch aus der Kamera) hinten dazu.
 * Vorher werden alle Dateien kurz geprüft (Prüfsumme, Aufnahmezeit und Position, ohne Dekodieren):
 * doppelte und auf diesem Gerät schon eingereichte Fotos sortiert die Seite aus.
 */
async function onFiles(files, fromCamera) {
  if (!files.length) return fileStatus('Es kam kein Foto an. Bitte erneut wählen.', 'warn');
  if (state.busy) return;
  setBusy(true);
  const fresh = [];
  try {
    for (const [i, file] of files.entries()) {
      if (files.length > 1) fileStatus(`Prüfe Fotos: ${i + 1} von ${files.length} …`, 'loading');
      let keys = { sha: null, fingerprint: null, hasGps: false };
      try {
        keys = await fileKeys(file);
      } catch {
        /* nicht lesbar: fällt beim Öffnen auf */
      }
      fresh.push({ file, fromCamera, status: 'open', kind: null, savedName: null, ...keys });
    }
  } finally {
    setBusy(false);
  }
  const all = [...(state.batch?.items ?? []), ...fresh];
  const dups = findDuplicates(all, loadHistory()).filter((d) => d.index >= all.length - fresh.length);
  for (const d of dups) {
    const it = all[d.index];
    it.status = 'duplicate';
    it.note =
      d.reason === 'submitted'
        ? 'Dieses Foto wurde auf diesem Gerät schon eingereicht.'
        : `Doppelt: dasselbe Foto wie Nr. ${d.of + 1}${d.reason === 'same-photo' ? ' (gleiche Aufnahmezeit und Position)' : ''}.`;
  }

  if (!state.batch && fresh.length === 1) {
    // Einzelfoto: doppelt nur als Hinweis, einreichen bleibt möglich
    const note = fresh[0].note ?? null;
    state.singleKeys = fresh[0];
    scanQueue.add(fresh[0]);
    await onFile(fresh[0].file, fromCamera);
    state.dupNote = note;
    if (note) fileStatus(note, 'warn');
    return;
  }
  if (!state.batch) state.batch = { items: [], index: 0 };
  state.singleKeys = null;
  state.batch.items.push(...fresh);
  for (const it of fresh) if (it.status === 'open') scanQueue.add(it);
  const noGps = fresh.filter((it) => it.status === 'open' && !it.hasGps).length;
  fileStatus('');
  batchNote(
    `${fresh.length} ${fresh.length === 1 ? 'Foto' : 'Fotos'} geprüft` +
      (dups.length ? `, ${dups.length} doppelt aussortiert` : ', keine doppelten') +
      (noGps ? `, ${noGps} ohne Position (beim Bearbeiten setzen)` : '') +
      '.',
    dups.length || noGps ? 'warn' : 'ok'
  );
  const first = fresh.findIndex((it) => it.status === 'open');
  if (first >= 0) return openItem(state.batch.items.length - fresh.length + first);
  renderBatch();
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

const STATUS_DE = { open: 'offen', done: 'bereit', sent: 'eingereicht', skipped: 'übersprungen', duplicate: 'doppelt' };

/** Kurzer Prüfstand in der Liste der Sammlung. */
function scanLabel(it) {
  if (it.status === 'sent' || it.status === 'skipped' || it.status === 'duplicate') return '';
  const s = it.scan?.status;
  if (s === 'queued') return ' · Prüfung wartet';
  if (s === 'running') return ' · wird geprüft';
  if (s !== 'done') return '';
  const f = it.scan.result.findings.filter((x) => x.level === 'block');
  if (!f.length) return ' · geprüft';
  const text = countText(f.map((x) => ({ type: x.type === 'nsfw' ? 'anzüglich' : x.type })));
  // Übernommen und alles geschwärzt (oder bewusst trotzdem übernommen: rects null, dann bleibt der Befund stehen)
  const rb = it.status === 'done' && it.rects ? blocksOf(it, it.rects) : null;
  return rb && !rb.nsfw && !rb.open.length ? ` · geprüft, ${text} geschwärzt` : ` · Prüfung: ${text}`;
}

function renderBatch() {
  const b = state.batch;
  $('batch').hidden = !b;
  $('batch-nav').hidden = !b;
  $('save').textContent = b ? 'Übernehmen und weiter' : 'Foto einreichen';
  if (!b) return renderQuickbar();
  const sum = summarizeBatch(b.items, state.kinds.custom);
  $('batch-status').textContent =
    `Foto ${b.index + 1} von ${sum.total} · ${sum.done} bereit · ${sum.sent} eingereicht · ${sum.skipped} übersprungen` +
    (sum.duplicate ? ` · ${sum.duplicate} doppelt` : '') +
    ` · ${sum.open} offen` +
    (sum.open || !sum.done ? '' : ' · Alle bearbeitet: jetzt einreichen.');
  $('batch-list').replaceChildren(
    ...b.items.map((it, i) => {
      const li = document.createElement('li');
      if (i === b.index) li.setAttribute('aria-current', 'true');
      const btn = Object.assign(document.createElement('button'), { type: 'button', className: `secondary ${it.status}` });
      btn.textContent = `${it.file?.name || it.name || 'Foto'} – ${STATUS_DE[it.status]}${it.kind && (it.status === 'done' || it.status === 'sent') ? ` (${labelFor(state.kinds, it.kind)})` : ''}${scanLabel(it)}`;
      if (it.note) btn.title = it.note;
      btn.disabled = state.busy || it.status === 'sent' || !it.file; // wiederhergestellt: nur noch einreichen
      btn.addEventListener('click', () => openItem(i));
      li.append(btn);
      return li;
    })
  );
  $('submit').hidden = !sum.done && !$('submit-result').childElementCount;
  $('submit-all').hidden = !sum.done;
  $('submit-all').textContent =
    `${sum.done} ${sum.done === 1 ? 'Foto' : 'Fotos'} einreichen` + (sum.byKind.length ? ` (${sum.byKind.map((g) => `${g.names.length} × ${g.label}`).join(', ')})` : '');
  $('submit-all').disabled = state.busy;
  $('batch-clear').disabled = state.busy;
  $('batch-next').disabled = state.busy || nextOpen() < 0;
  $('batch-skip').disabled = state.busy || b.items[b.index].status !== 'open';
  renderQuickbar();
}

/** Feste Leiste unten (nur in der Sammlung, während ein Foto offen ist): Stand, Überspringen, Übernehmen. */
function renderQuickbar() {
  const b = state.batch;
  const show = Boolean(b && state.photo && !$('work').hidden);
  $('quickbar').hidden = !show;
  document.body.classList.toggle('has-quickbar', show);
  if (!show) return;
  const sum = summarizeBatch(b.items);
  const info = $('quick-info');
  const sc = currentItem()?.scan?.status;
  const warn = state.limitMsg
    ? 'Höchstzahl am Objekt erreicht'
    : !state.pos
      ? 'keine Position'
      : state.dupNote
        ? 'doppelt'
        : sc === 'queued' || sc === 'running'
          ? 'Prüfung läuft'
          : null;
  const kindLabel = state.kind ? labelFor(state.kinds, state.kind) : 'Art wählen';
  info.replaceChildren(
    `Foto ${b.index + 1} von ${sum.total} · `,
    state.kind === 'fire_hydrant' ? kindLabel : Object.assign(document.createElement('strong'), { className: 'kind-other', textContent: kindLabel }),
    ...(warn ? [' · ', Object.assign(document.createElement('span'), { className: 'warn', textContent: warn })] : [])
  );
  $('quick-take').disabled = state.busy;
  $('quick-skip').disabled = state.busy || b.items[b.index].status === 'sent';
}
$('quick-take').addEventListener('click', () => $('save').click());
$('quick-skip').addEventListener('click', () => {
  const it = state.batch?.items[state.batch.index];
  if (!it || state.busy) return;
  if (it.status === 'done') removeSaved([it.savedName]);
  if (it.status === 'open' || it.status === 'duplicate' || it.status === 'done') it.status = 'skipped';
  advance();
});

/** Sperrt Navigation und Fotoauswahl, solange ein Foto bereinigt oder eingereicht wird (async). */
function setBusy(busy) {
  state.busy = busy;
  $('save').disabled = busy || !state.photo;
  for (const id of PICKERS) $(id).disabled = busy;
  renderBatch();
}

/** Nach dem Übernehmen oder Überspringen: nächstes offenes Foto, sonst zum Einreichen. */
function advance() {
  const j = nextOpen();
  if (j >= 0) return openItem(j);
  $('work').hidden = true;
  renderBatch();
  $('batch').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

$('batch-next').addEventListener('click', () => {
  const j = nextOpen();
  if (j >= 0) openItem(j);
});
$('batch-skip').addEventListener('click', () => {
  state.batch.items[state.batch.index].status = 'skipped';
  advance();
});
$('batch-clear').addEventListener('click', () => {
  const { done } = summarizeBatch(state.batch.items);
  if (!confirm(done ? `Sammlung leeren? ${done} bereite(s) Foto(s) sind noch nicht eingereicht und gehen verloren.` : 'Sammlung leeren?')) return;
  removeSaved(state.batch.items.filter((it) => it.status === 'done').map((it) => it.savedName));
  scanQueue.clear();
  state.batch = null;
  batchNote('');
  state.photo?.bitmap.close?.();
  state.photo = null;
  setBatchResult();
  $('submit-status').textContent = '';
  resetResult();
  renderBatch();
  $('work').hidden = true;
});

/** Ergebnisbereich der Sammlung ersetzen und Download-Adressen des alten Inhalts freigeben. */
function setBatchResult(...nodes) {
  for (const u of state.batchUrls) URL.revokeObjectURL(u);
  state.batchUrls = [];
  $('submit-result').replaceChildren(...nodes);
}

$('submit-all').addEventListener('click', async () => {
  if (state.busy) return;
  const status = $('submit-status');
  // Erst einreichen, wenn die automatische Prüfung aller bereiten Fotos fertig ist (zurückgestellte fallen heraus)
  const pending = state.batch.items.filter((it) => it.status === 'done' && it.scanDone && (it.scan.status === 'queued' || it.scan.status === 'running'));
  if (pending.length) {
    setBusy(true);
    status.className = 'status loading';
    status.textContent = `Warte auf die automatische Prüfung (${pending.length} ${pending.length === 1 ? 'Foto' : 'Fotos'}) …`;
    try {
      for (const it of pending) scanQueue.prioritize(it);
      await Promise.all(pending.map((it) => it.scanDone));
    } finally {
      setBusy(false);
    }
    const back = pending.filter((it) => it.status !== 'done').length;
    if (back) {
      status.className = 'status warn';
      status.textContent = `Nicht eingereicht: ${back} ${back === 1 ? 'Foto wurde' : 'Fotos wurden'} von der Prüfung zurückgestellt (siehe Liste). Bitte bearbeiten oder überspringen, dann erneut einreichen.`;
      return;
    }
    status.textContent = '';
  }
  const ready = state.batch.items.filter((it) => it.status === 'done');
  const files = ready.map((it) => ({ kind: it.kind, name: it.savedName, bytes: it.bytes }));
  if (!accessReady(status)) {
    setBatchResult(); // erst alte Adressen freigeben, dann den neuen Kasten bauen
    $('submit-result').append(fallbackBox(files, state.batchUrls)); // Notweg ohne Token
    return;
  }
  if (!confirmRights()) {
    status.className = 'status warn';
    status.textContent = 'Nicht eingereicht: Die Rechtebestätigung fehlt.';
    return;
  }
  setBusy(true);
  status.className = 'status loading';
  try {
    const r = await submitPhotos({ token: state.token, repo: currentRepo(), files, rightsConfirmed: true, progress: (m) => (status.textContent = m) });
    for (const it of ready) Object.assign(it, { status: 'sent', pr: r.number, bytes: null });
    remember(ready);
    await removeSaved(ready.map((it) => it.savedName));
    status.className = 'status ok';
    status.textContent =
      `Eingereicht: ${r.added.length} Foto(s) im Pull Request #${r.number}.` +
      (r.existing.length ? ` ${r.existing.length} waren schon im Repo.` : '') +
      ' Jetzt muss eine zweite Person prüfen und freigeben.';
    setBatchResult(prLink(r.url, r.number)); // ein älterer Notweg-Kasten passt nicht mehr
  } catch (e) {
    status.className = 'status warn';
    status.textContent = e.message;
    if (e.tokenInvalid) $('access').open = true;
    setBatchResult();
    $('submit-result').append(fallbackBox(files, state.batchUrls));
  } finally {
    setBusy(false);
  }
});

// Warnung beim Verlassen, solange in der Sammlung noch Fotos offen oder nicht eingereicht sind
window.addEventListener('beforeunload', (e) => {
  if (!state.batch) return;
  const { open, done } = summarizeBatch(state.batch.items);
  if (open || done) e.preventDefault();
});

for (const id of PICKERS) {
  // Erst beim nächsten Öffnen leeren (dieselbe Datei bleibt erneut wählbar). Nicht direkt nach der Auswahl:
  // iOS gibt die ausgewählten Fotos sonst frei, bevor die Seite sie gelesen hat, und es passiert nichts.
  $(id).addEventListener('click', (e) => {
    e.target.value = '';
    // Steht hier, solange der iOS-Dialog offen ist, und erklärt nach dem Zurückkehren, was los war
    fileStatus(
      id === 'camera'
        ? 'Kamera ist offen …'
        : 'Fotoauswahl ist offen … Zeigt iOS auf dem Foto einen kleinen Kreis, holt es das Foto noch (z. B. aus iCloud). Das kann bei schwachem Netz dauern; erst danach kommt es hier an.',
      'loading'
    );
  });
  // Dialog ohne Auswahl geschlossen (Safari ab 16.4, Chrome, Firefox)
  $(id).addEventListener('cancel', () => fileStatus('Auswahl abgebrochen, es kam kein Foto an.', 'warn'));
  $(id).addEventListener('change', (e) => onFiles([...e.target.files], id === 'camera'));
}

/** Ergebnis der Vorprüfung (doppelte, ohne Position) über der Liste der Sammlung; bleibt stehen. */
function batchNote(text, kind) {
  $('batch-note').className = `status ${kind ?? ''}`;
  $('batch-note').textContent = text ?? '';
}

/** Sichtbare Meldung unter der Fotoauswahl (Laden, Fehler). */
function fileStatus(text, kind) {
  $('file-status').className = `status ${kind ?? ''}`;
  $('file-status').textContent = text ?? '';
}

// Unerwartete Fehler sichtbar machen statt still zu scheitern (sonst „passiert nichts“)
const showUnexpected = (err) => fileStatus(`Unerwarteter Fehler: ${err?.message ?? err}. Bitte Seite neu laden und erneut versuchen.`, 'warn');
window.addEventListener('error', (e) => showUnexpected(e.error ?? e.message));
window.addEventListener('unhandledrejection', (e) => showUnexpected(e.reason));

// --- Position ----------------------------------------------------------------

const ORIGIN_DE = { photo: 'aus dem Foto', device: 'vom Gerät', manual: 'von Hand' };

function usePosition(pos, { centerMap = false } = {}) {
  state.pos = pos;
  $('pos-text').value = `${pos.lat.toFixed(6)}, ${pos.lon.toFixed(6)}`;
  const item = state.batch?.items[state.batch.index];
  if (item) item.pos = { ...pos };
  showPosition();
  showObject(); // Weg vom Objekt zur Kamera
  syncPositionMap(pos, { centerMap });
  refreshErrors();
  checkLimit();
}

/**
 * Höchstzahl Fotos am Objekt prüfen: veröffentlichte (öffentliche Verzeichnisse) plus in dieser Sammlung
 * übernommene oder eingereichte Fotos derselben Art im Umkreis. Ohne Netz zählen nur die der Sammlung.
 */
let limitSeq = 0;
async function checkLimit() {
  const seq = ++limitSeq;
  const { pos, kind } = state;
  if (!pos || !kind) {
    state.limitMsg = null;
    refreshErrors();
    return null;
  }
  // Gezählt wird am Objekt, wenn seine Position gesetzt ist, sonst an der Kamera
  const at = state.object ?? pos;
  const cur = state.batch?.items[state.batch.index] ?? null;
  const others = (state.batch?.items ?? [])
    .filter((it) => it !== cur && (it.status === 'done' || it.status === 'sent') && it.pos)
    .map((it) => ({ ...(it.object ?? it.pos), kind: it.kind }));
  const pending = countAtObject({ lat: at.lat, lon: at.lon, kind }, others);
  let published = 0;
  try {
    if (Object.hasOwn(MAX_PHOTOS_PER_OBJECT, kind)) published = await publishedAt({ lat: at.lat, lon: at.lon, kind });
  } catch {
    /* Verzeichnis nicht erreichbar: nur die Sammlung zählt */
  }
  if (seq !== limitSeq) return state.limitMsg; // inzwischen anderes Foto, andere Art oder Position
  state.limitMsg = objectLimitMessage(kind, published, pending);
  refreshErrors(Boolean(state.limitMsg));
  return state.limitMsg;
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

// --- Objektposition (freiwillig) -------------------------------------------------

/** Objekt setzen oder (null) entfernen. */
function useObject(object, { centerMap = false } = {}) {
  state.object = object;
  const item = state.batch?.items[state.batch.index];
  if (item) item.object = object ? { ...object } : null;
  showObject();
  syncPositionMap(state.pos, { centerMap });
  refreshErrors();
  checkLimit();
}

/** Knöpfe, Eingabefeld und Statuszeile passend zu state.object und state.mapSets. */
function showObject() {
  const o = state.object;
  for (const v of ['camera', 'object']) $(`map-sets-${v}`).setAttribute('aria-pressed', String(state.mapSets === v));
  $('object-text').value = o ? `${o.lat.toFixed(6)}, ${o.lon.toFixed(6)}` : '';
  $('object-remove').disabled = !o;
  const el = $('object-status');
  el.className = 'status';
  if (!o) {
    el.textContent = 'Kein Objekt gesetzt: Das Foto zählt an der Kameraposition.';
    return;
  }
  const problem = state.pos ? objectPositionProblem(state.pos, o) : null;
  el.classList.add(problem ? 'warn' : 'ok');
  el.textContent = problem ? `${problem}.` : state.pos ? wayText(o, state.pos) : 'Objekt gesetzt, die Kameraposition fehlt noch.';
}

/** „Objekt gesetzt. Die Kamera stand 120 m östlich davon.“ */
function wayText(object, camera) {
  const m = distanceM(object.lat, object.lon, camera.lat, camera.lon);
  return m < 1 ? 'Objekt gesetzt, an derselben Stelle wie die Kamera.' : `Objekt gesetzt. Die Kamera stand ${Math.round(m)} m ${compassLabelDe(bearingDeg(object.lat, object.lon, camera.lat, camera.lon))} davon.`;
}

for (const v of ['camera', 'object']) {
  $(`map-sets-${v}`).addEventListener('click', () => {
    state.mapSets = v;
    showObject();
  });
}
$('object-remove').addEventListener('click', () => useObject(null));
$('object-manual').addEventListener('click', () => {
  const p = parseLatLonText($('object-text').value);
  if (!p) {
    $('object-status').className = 'status warn';
    $('object-status').textContent = 'Koordinaten nicht erkannt. Beispiel: 49.45395, 11.07755';
    return;
  }
  useObject(p, { centerMap: true });
});

let positionMap = null;
let positionMarker = null;
let objectPin = null; // Objekt laut einreichender Person (objectMarkers: Objekte aus OpenStreetMap)
let objectLine = null;
let objectMarkers = [];
let objectMarkerSeq = 0;
let leafletLoading = null;
let positionMapLoading = null;

function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (leafletLoading) return leafletLoading;
  leafletLoading = new Promise((resolve, reject) => {
    const cssUrl = new URL('../manage/vendor/leaflet/leaflet.css', import.meta.url).href;
    if (![...document.styleSheets].some((sheet) => sheet.href === cssUrl)) {
      document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: cssUrl }));
    }
    const script = Object.assign(document.createElement('script'), {
      src: new URL('../manage/vendor/leaflet/leaflet.js', import.meta.url).href
    });
    script.onload = () => resolve(window.L);
    script.onerror = () => {
      leafletLoading = null;
      reject(new Error('Leaflet konnte nicht geladen werden'));
    };
    document.head.append(script);
  });
  return leafletLoading;
}

async function syncPositionMap(pos, { centerMap = false } = {}) {
  const el = $('position-map');
  if (!state.photo) return;
  const seq = state.loadSeq;
  const fallback = [51.1657, 10.4515];
  try {
    if (!positionMap) {
      if (!positionMapLoading) {
        positionMapLoading = (async () => {
          const L = await loadLeaflet();
          if (!state.photo) return;
          const initial = state.pos ? [state.pos.lat, state.pos.lon] : fallback;
          const map = L.map(el, { scrollWheelZoom: false }).setView(initial, state.pos ? 18 : 6);
          positionMap = map;
          L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            referrerPolicy: 'strict-origin-when-cross-origin',
            attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende'
          }).addTo(map);
          map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
          positionMarker = L.marker(initial, {
            draggable: true,
            title: 'Kameraposition verschieben',
            zIndexOffset: 1000, // immer über den Objektsymbolen, sonst wäre es dort nicht zu sehen
            icon: L.divIcon({ className: 'move-cross', html: '<span></span>', iconSize: [44, 44], iconAnchor: [22, 22] })
          });
          objectPin = L.marker(initial, {
            draggable: true,
            title: 'Objekt verschieben',
            zIndexOffset: 900,
            icon: L.divIcon({ className: 'object-pin', html: '<span></span>', iconSize: [44, 44], iconAnchor: [22, 22] })
          });
          objectPin.on('dragend', () => {
            const { lat, lng } = objectPin.getLatLng();
            useObject({ lat, lon: lng });
          });
          objectLine = L.polyline([], { color: '#c2410c', weight: 2, dashArray: '6 5', interactive: false });
          map.on('click', (event) => {
            if (state.mapSets === 'object') return useObject({ lat: event.latlng.lat, lon: event.latlng.lng });
            positionMarker.setLatLng(event.latlng);
            setMapPosition(event.latlng);
          });
          positionMarker.on('dragend', () => setMapPosition(positionMarker.getLatLng()));
        })().catch((error) => {
          positionMapLoading = null;
          throw error;
        });
      }
      await positionMapLoading;
      if (!positionMap) return;
    }
    if (seq !== state.loadSeq) return;
    if (pos) {
      positionMarker.setLatLng([pos.lat, pos.lon]);
      if (!positionMap.hasLayer(positionMarker)) positionMarker.addTo(positionMap);
      if (centerMap) positionMap.setView([pos.lat, pos.lon], Math.max(18, positionMap.getZoom()));
    } else {
      positionMap.removeLayer(positionMarker);
      if (centerMap) positionMap.setView(fallback, 6);
    }
    positionMap.invalidateSize();
    syncObjectPin(pos, centerMap);
    await syncObjectMarkers(positionMap, pos, seq);
  } catch {
    if (seq === state.loadSeq) el.textContent = 'Karte nicht verfügbar. Position weiterhin über Koordinaten oder Geräteposition setzen.';
  }
}

/** Objekt und gestrichelte Linie zur Kamera zeichnen oder entfernen. */
function syncObjectPin(pos, centerMap) {
  const o = state.object;
  if (!o) {
    positionMap.removeLayer(objectPin);
    positionMap.removeLayer(objectLine);
    return;
  }
  objectPin.setLatLng([o.lat, o.lon]).addTo(positionMap);
  if (!pos) {
    positionMap.removeLayer(objectLine);
    if (centerMap) positionMap.setView([o.lat, o.lon], 18);
    return;
  }
  const both = [[o.lat, o.lon], [pos.lat, pos.lon]];
  objectLine.setLatLngs(both).addTo(positionMap);
  if (centerMap) positionMap.fitBounds(both, { maxZoom: 18, padding: [40, 40] });
}

const OBJECT_TAGS = Object.freeze({
  fire_hydrant: ['emergency', 'fire_hydrant'],
  suction_point: ['emergency', 'suction_point'],
  water_tank: ['emergency', 'water_tank'],
  defibrillator: ['emergency', 'defibrillator'],
  fire_station: ['amenity', 'fire_station']
});

// Suchradius für Objekte auf der kleinen Karte (Meter). Wachen fotografiert man aus größerer Entfernung, und ihr Punkt in
// OpenStreetMap kann mitten im Gebäude liegen: 60 m wie in OpenFireMap (Config.photos.radiusM.fire_station).
const objectRadiusM = (kind) => (kind === 'fire_station' ? 60 : DEFAULT_MATCH_RADIUS_M);

async function syncObjectMarkers(map, pos, photoSeq) {
  const request = ++objectMarkerSeq;
  const L = window.L;
  for (const marker of objectMarkers) map.removeLayer(marker);
  objectMarkers = [];
  $('legend-object').innerHTML = objectSymbol(state.kind);
  if (!pos) return;

  try {
    const tag = OBJECT_TAGS[state.kind];
    if (!tag) return;
    const { loadObjectsWithTags } = await import('../manage/objects.js');
    const latPad = (objectRadiusM(state.kind) / 111320) * 1.5;
    const lonPad = latPad / Math.max(0.2, Math.cos((pos.lat * Math.PI) / 180));
    const bbox = [pos.lat - latPad, pos.lon - lonPad, pos.lat + latPad, pos.lon + lonPad];
    const points = await loadObjectsWithTags(bbox, tag);
    if (request !== objectMarkerSeq || photoSeq !== state.loadSeq || !state.pos) return;

    const nearby = points
      .map((point) => ({ ...point, distance: distanceM(pos.lat, pos.lon, point.lat, point.lon) }))
      .filter((point) => point.distance <= objectRadiusM(state.kind))
      .sort((a, b) => a.distance - b.distance);
    const label = labelFor(state.kinds, state.kind);
    // Legende zeigt das Symbol des nächsten Objekts, z. B. „U“ beim Unterflurhydranten
    if (nearby.length) $('legend-object').innerHTML = objectSymbol(state.kind, nearby[0].tags);
    for (const point of nearby) {
      const marker = L.marker([point.lat, point.lon], {
        interactive: false,
        keyboard: false,
        title: `${label} laut OpenStreetMap`,
        icon: L.divIcon({
          className: 'map-object',
          html: objectSymbol(state.kind, point.tags),
          iconSize: [28, 28],
          iconAnchor: [14, 14]
        })
      }).addTo(map);
      objectMarkers.push(marker);
    }
  } catch {
    // Ohne OpenFireMap-Kacheln bleibt die Kameraposition auf der Basiskarte nutzbar.
  }
}

function setMapPosition(point) {
  usePosition({ lat: point.lat, lon: point.lng, accuracyM: null, origin: 'manual' });
}

async function useDevicePosition() {
  const seq = state.loadSeq;
  showPosition('Position wird ermittelt …');
  try {
    const p = await getDevicePosition();
    if (seq === state.loadSeq && state.pos?.origin !== 'manual') usePosition({ ...p, origin: 'device' }, { centerMap: true });
  } catch (e) {
    if (seq === state.loadSeq) showPosition(e.message);
  }
}

$('pos-photo').addEventListener('click', () => {
  const s = state.photo?.source;
  if (s?.hasGps) usePosition({ lat: s.lat, lon: s.lon, accuracyM: s.accuracyM, origin: 'photo' }, { centerMap: true });
});
$('pos-device').addEventListener('click', useDevicePosition);
$('pos-manual').addEventListener('click', () => {
  const p = parseLatLonText($('pos-text').value);
  if (!p) return showPosition('Koordinaten nicht erkannt. Beispiel: 49.45395, 11.07755');
  usePosition({ ...p, accuracyM: null, origin: 'manual' }, { centerMap: true });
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
  ctx.save();
  ctx.lineWidth = Math.max(2, 3 * scale);
  ctx.strokeStyle = '#facc15';
  for (const r of state.rects.filter((x) => x.auto)) ctx.strokeRect(r.x * scale, r.y * scale, r.w * scale, r.h * scale);
  ctx.strokeStyle = '#f97316';
  ctx.setLineDash([8, 6]);
  for (const r of state.hints) ctx.strokeRect(r.x * scale, r.y * scale, r.w * scale, r.h * scale);
  ctx.restore();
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
  } else {
    // Antippen ohne Ziehen: vorgeschlagene Fläche der Prüfung an dieser Stelle entfernen (Fehlalarm)
    const { x, y } = state.drag.start;
    const i = state.rects.findLastIndex((r) => r.auto && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
    if (i >= 0) {
      state.rects.splice(i, 1);
      resetResult();
    }
  }
  state.drag = null;
  draw();
  showScan();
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
  showScan();
});
$('clear').addEventListener('click', () => {
  if (state.rects.length && !confirm('Alle Schwärzflächen entfernen?')) return;
  state.rects = [];
  resetResult();
  draw();
  showScan();
});

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(draw, 150);
});

// --- Einreichen ----------------------------------------------------------------

function currentErrors() {
  const errors = validateBeforeSave({
    kind: state.kind,
    kinds: state.kinds.offered,
    lat: state.pos?.lat,
    lon: state.pos?.lon,
    object: state.object,
    checklist: state.checklist,
    width: state.photo?.width,
    height: state.photo?.height
  });
  if (state.limitMsg) errors.push(state.limitMsg);
  if (blocksOf(currentItem(), state.rects)?.nsfw) errors.push(blockText({ nsfw: true }));
  return errors;
}

function refreshErrors(show = false) {
  const errors = currentErrors();
  $('save').disabled = state.busy || !state.photo;
  if (show) $('errors').replaceChildren(...errors.map((t) => Object.assign(document.createElement('li'), { textContent: t })));
  else if (!errors.length) $('errors').replaceChildren();
  renderQuickbar();
  return errors;
}

function resetResult() {
  for (const u of state.urls) URL.revokeObjectURL(u);
  state.urls = [];
  state.submittedName = null;
  $('result').replaceChildren();
  $('save-status').textContent = '';
}

/** Bereinigtes JPEG aus dem aktuellen Stand. */
async function renderCurrent(rects) {
  const kind = state.kind;
  const s = state.photo.source;
  const info = {
    lat: state.pos.lat,
    lon: state.pos.lon,
    object: state.object,
    accuracyM: state.pos.accuracyM,
    bearingDeg: state.pos.origin === 'photo' ? s.bearingDeg : null,
    date: s.date
  };
  const { bytes, width, height } = await renderCleanJpeg(state.photo.bitmap, rects, info);
  return { bytes, width, height, info, kind, name: suggestFileName(kind, info.date, bytes) };
}

function describe({ bytes, width, height, info }) {
  const kept = [
    `Position ${info.lat.toFixed(6)}, ${info.lon.toFixed(6)}`,
    info.object ? `Objektposition ${info.object.lat.toFixed(6)}, ${info.object.lon.toFixed(6)}` : null,
    Number.isFinite(info.accuracyM) ? `Genauigkeit ±${Math.round(info.accuracyM)} m` : null,
    Number.isFinite(info.bearingDeg) ? `Blickrichtung ${Math.round(info.bearingDeg)}°` : null,
    info.date ? `Datum ${info.date}${state.photo.source.dateFromFile ? ' (Dateidatum)' : ''}` : null
  ].filter(Boolean);
  return `Bereinigt: ${width}×${height} px, ${Math.round(bytes.length / 1024)} KB. Enthalten: ${kept.join(', ')}. Entfernt: Kameradaten, Uhrzeit, Originalname, alle übrigen Metadaten.`;
}

$('save').addEventListener('click', async () => {
  if (state.busy) return;
  if (state.pos) await checkLimit();
  if (refreshErrors(true).length) {
    $('errors').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  const status = $('save-status');
  // Eintrag der Sammlung vor dem Warten festhalten (die Navigation ist zwar gesperrt, aber sicher ist sicher)
  const item = state.batch ? state.batch.items[state.batch.index] : null;
  const scanned = currentItem();
  // Einzelfoto geht sofort als Pull Request raus: vorher die Prüfung abwarten (Sammlung: läuft im Hintergrund weiter)
  if (!item && scanned?.scanDone && (scanned.scan.status === 'queued' || scanned.scan.status === 'running')) {
    setBusy(true);
    status.className = 'status loading';
    status.textContent = 'Warte auf die automatische Prüfung …';
    scanQueue.prioritize(scanned);
    try {
      await scanned.scanDone;
    } finally {
      setBusy(false);
      status.textContent = '';
    }
    if (refreshErrors(true).length) return;
  }
  const rb = blocksOf(scanned, state.rects);
  if (rb?.open.length) {
    const ok = confirm(
      `${blockText(rb)}\n\nSo wird das Foto bei der Veröffentlichung gesperrt, außer eine Prüferin gibt es als Fehlalarm frei.\n\n` +
        '„Abbrechen“: zurück zum Schwärzen. „OK“: trotzdem übernehmen.'
    );
    if (!ok) {
      $('canvas').scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
  }
  // Genau diese Flächen gehen ins JPEG. Wird die Prüfung während des Kodierens fertig, setzt applyScan neue Flächen
  // in state.rects, die im Bild fehlen: darum nie state.rects nach dem Warten verwenden.
  const takenRects = plainRects(state.rects);
  setBusy(true);
  let next = false;
  let out = null;
  let submitting = false;
  try {
    out = await renderCurrent(takenRects);

    if (item) {
      // Sammlung: nur übernehmen, eingereicht wird am Ende alles zusammen
      const before = item.status === 'done' ? item.savedName : null;
      // rects + note: Ist die Prüfung noch nicht fertig, sieht onScanChange damit später nach (und stellt ggf. zurück)
      Object.assign(item, {
        status: 'done',
        kind: out.kind,
        savedName: out.name,
        bytes: out.bytes,
        pos: { ...state.pos },
        object: out.info.object ? { ...out.info.object } : null,
        rects: rb?.open.length ? null : takenRects,
        note: item.status === 'duplicate' ? item.note : null
      });
      if (before && before !== out.name) await removeSaved([before]);
      if (!(await saveItem(item))) batchNote('Hinweis: Dieses Foto ließ sich im Browser nicht sichern (Speicher voll oder gesperrt). Bitte bald einreichen.', 'warn');
      // Prüfung während Kodieren/Sichern fertig geworden: onScanChange sah das Foto noch als „offen“
      recheckTaken(item);
      next = true;
      return;
    }

    if (state.submittedName === out.name) {
      status.className = 'status ok';
      status.textContent = 'Dieses Foto ist schon eingereicht.';
      return;
    }
    resetResult();
    const url = URL.createObjectURL(new Blob([out.bytes], { type: 'image/jpeg' }));
    state.urls.push(url);
    $('result').append(
      Object.assign(document.createElement('p'), { className: 'hint', textContent: describe(out) }),
      Object.assign(document.createElement('img'), { src: url, alt: 'Bereinigtes Foto' })
    );
    if (!accessReady(status)) {
      $('result').append(fallbackBox([out], state.urls));
      return;
    }
    status.className = 'status loading';
    submitting = true;
    const r = await submitPhotos({ token: state.token, repo: currentRepo(), files: [out], rightsConfirmed: state.checklist.rights === true, progress: (m) => (status.textContent = m) });
    state.submittedName = out.name;
    if (state.singleKeys) remember([state.singleKeys]);
    status.className = 'status ok';
    status.textContent = r.added.length
      ? `Eingereicht als Pull Request #${r.number}. Jetzt muss eine zweite Person prüfen und freigeben.`
      : 'Dieses Foto war schon im Repo.';
    $('result').prepend(prLink(r.url, r.number));
  } catch (e) {
    status.className = 'status warn';
    status.textContent = e.message;
    if (e.tokenInvalid) $('access').open = true;
    // Einreichen gescheitert (Token abgelaufen, keine Rechte, kein Netz): das fertige Foto trotzdem anbieten
    if (submitting && out) $('result').append(fallbackBox([out], state.urls));
  } finally {
    setBusy(false);
    if (next) advance();
  }
});

// --- Sicherung: fertige Fotos der letzten Sitzung wiederherstellen ---------------------

(async () => {
  const saved = await loadSaved();
  if (!saved.length || state.batch) return;
  state.batch = {
    items: saved.map((r) => ({
      file: null,
      name: r.name,
      fromCamera: false,
      status: 'done',
      kind: r.kind,
      savedName: r.savedName,
      bytes: r.bytes,
      sha: r.sha,
      fingerprint: r.fingerprint,
      hasGps: true,
      pos: r.pos,
      object: r.object ?? null
    })),
    index: 0
  };
  batchNote(
    `${saved.length} fertig bearbeitete${saved.length === 1 ? 's Foto' : ' Fotos'} aus der letzten Sitzung wiederhergestellt. Unten einreichen oder weitere Fotos dazunehmen.`,
    'ok'
  );
  renderBatch();
})();

// --- Arten des Herausgebers ------------------------------------------------------

useKinds(state.kinds); // sofort bedienbar, die Arten kommen gleich nach
loadKinds();
$('repo').addEventListener('change', loadKinds);
