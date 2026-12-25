import { CHECKLIST_DE, rectFromPoints } from '../../packages/redact/core.js';
import { preparePhoto } from '../../packages/redact/prepare.js';

const $ = id => document.getElementById(id);
const canvas = $('preview');
const ctx = canvas.getContext('2d');
const form = document.querySelector('form');
const sample = document.createElement('canvas');
sample.width = 1200;
sample.height = 720;
const art = sample.getContext('2d');
art.fillStyle = '#d4dedb';
art.fillRect(0, 0, 1200, 720);
art.fillStyle = '#00674b';
art.fillRect(90, 80, 550, 560);
art.fillStyle = 'white';
art.font = 'bold 180px sans-serif';
art.fillText('AED', 165, 345);
art.font = 'bold 56px sans-serif';
art.fillText('DEFIBRILLATOR', 136, 487);
art.fillStyle = '#253b34';
art.fillText('Musterweg 7', 750, 360);
art.font = '36px sans-serif';
art.fillText('Übungsbild', 750, 602);

let image = sample;
let start;
let revision = 0;
const rects = [];
for (const { id, text } of CHECKLIST_DE) {
  const label = document.createElement('label');
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.name = id;
  label.append(box, id === 'rights' ? 'Ich darf dieses Bild für den lokalen Test verwenden.' : text);
  $('checks').append(label);
}

function invalidate() {
  revision++;
  if ($('download').href) URL.revokeObjectURL($('download').href);
  $('download').removeAttribute('href');
  $('download').hidden = true;
  $('status').textContent = '';
}
function paint(draft) {
  ctx.drawImage(image, 0, 0);
  ctx.fillStyle = 'black';
  for (const r of rects) ctx.fillRect(r.x, r.y, r.w, r.h);
  if (draft) ctx.fillRect(draft.x, draft.y, draft.w, draft.h);
  $('undo').disabled = !rects.length;
}
function resetChecks() {
  invalidate();
  form.querySelectorAll('input[type=checkbox]').forEach(box => { box.checked = false; });
}
function load(next) {
  image.close?.();
  image = next;
  rects.length = 0;
  start = null;
  resetChecks();
  canvas.width = image.width;
  canvas.height = image.height;
  $('lat').value = image === sample ? '48.1' : '';
  $('lon').value = image === sample ? '11.5' : '';
  $('source').textContent = image === sample ? 'Übungsbild mit Testposition. Schwärze die Beispieladresse.' : 'Eigenes Bild. Bitte Position eintragen.';
  paint();
}
$('file').onchange = async () => {
  const file = $('file').files[0];
  if (!file) return;
  resetChecks();
  $('prepare').disabled = true;
  try {
    const next = await createImageBitmap(file);
    if ($('file').files[0] !== file) return next.close();
    load(next);
    $('prepare').disabled = false;
  } catch {
    if ($('file').files[0] === file) $('status').textContent = 'Bild nicht lesbar. Bitte ein anderes JPEG wählen.';
  }
};
const point = event => {
  const bounds = canvas.getBoundingClientRect();
  return [(event.clientX - bounds.left) * canvas.width / bounds.width,
    (event.clientY - bounds.top) * canvas.height / bounds.height];
};
const rect = event => rectFromPoints(...start, ...point(event), canvas.width, canvas.height);
canvas.onpointerdown = event => {
  if (!event.isPrimary) return;
  canvas.setPointerCapture(event.pointerId);
  start = point(event);
  resetChecks();
};
canvas.onpointermove = event => { if (event.isPrimary && start) paint(rect(event)); };
canvas.onpointerup = event => {
  if (!event.isPrimary || !start) return;
  const r = rect(event);
  if (r) rects.push(r);
  start = null;
  paint();
};
canvas.onpointercancel = () => { start = null; paint(); };
$('undo').onclick = () => { rects.pop(); resetChecks(); paint(); };
form.oninput = invalidate;
form.onsubmit = async event => {
  event.preventDefault();
  invalidate();
  const current = revision;
  try {
    if (image === sample && !rects.some(r => r.x <= 750 && r.x + r.w >= 1110 && r.y <= 315 && r.y + r.h >= 365)) {
      throw new Error('Bitte die ganze Beispieladresse mit einem Rechteck abdecken.');
    }
    const checklist = Object.fromEntries(CHECKLIST_DE.map(({ id }) => [id, form.elements[id].checked]));
    const info = { lat: $('lat').valueAsNumber, lon: $('lon').valueAsNumber };
    const file = await preparePhoto({ bitmap: image, kind: 'defibrillator', info, checklist, rects });
    if (current !== revision) return;
    $('download').href = URL.createObjectURL(new Blob([file.bytes], { type: 'image/jpeg' }));
    $('download').download = file.name;
    $('download').hidden = false;
    $('status').textContent = 'JPEG geprüft. Nur lokal vorbereitet, nicht eingereicht.';
    $('download').scrollIntoView({ block: 'center' });
  } catch (error) { if (current === revision) $('status').textContent = error.message; }
};
load(sample);
