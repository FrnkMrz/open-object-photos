/**
 * Reine Rechenschritte der Inhaltsprüfung: Einpassen ins Modellformat, Ausgaben der Modelle lesen,
 * überlappende Treffer zusammenfassen. Ohne Abhängigkeiten (läuft in Node und später im Browser).
 *
 * Boxen sind immer { x1, y1, x2, y2, score } in Pixeln des Bildes, das geprüft wurde.
 */

/**
 * Einpassen eines Bildes w×h in ein Quadrat size×size mit gleichem Seitenverhältnis.
 * center: Rand gleichmäßig verteilt (YOLOv9), sonst rechts/unten (YOLOX, YuNet).
 */
export function letterbox(w, h, size, center = false) {
  const r = Math.min(size / w, size / h);
  const nw = Math.round(w * r);
  const nh = Math.round(h * r);
  const padX = center ? (size - nw) / 2 : 0;
  const padY = center ? (size - nh) / 2 : 0;
  return { r, nw, nh, padX, padY, left: Math.max(0, Math.round(padX - 0.1)), top: Math.max(0, Math.round(padY - 0.1)) };
}

/**
 * Liegt die Box (Modellkoordinaten) überwiegend im Bildinhalt und nicht im grauen Rand?
 * Treffer an der Schnittkante eines Ausschnitts sind sonst häufig Fehlalarme (Kante zum Rand sieht aus wie ein Schild).
 */
export function mostlyInside(box, lb, minShare = 0.85) {
  const cx1 = lb.left;
  const cy1 = lb.top;
  const cx2 = lb.left + lb.nw;
  const cy2 = lb.top + lb.nh;
  const area = Math.max(0, box.x2 - box.x1) * Math.max(0, box.y2 - box.y1);
  if (!area) return false;
  const w = Math.max(0, Math.min(box.x2, cx2) - Math.max(box.x1, cx1));
  const h = Math.max(0, Math.min(box.y2, cy2) - Math.max(box.y1, cy1));
  return (w * h) / area >= minShare;
}

/**
 * Berührt die Box (Bildkoordinaten) eine innere Schnittkante des Ausschnitts? Solche Treffer sind meist Fehlalarme
 * an der Kante; ein echtes Objekt dort liegt ganz im überlappenden Nachbarausschnitt oder im ganzen Bild.
 */
export function touchesCut(box, region, imgW, imgH, margin = 0.02) {
  const mx = region.width * margin;
  const my = region.height * margin;
  const right = region.left + region.width;
  const bottom = region.top + region.height;
  return (
    (region.left > 0 && box.x1 <= region.left + mx) ||
    (region.top > 0 && box.y1 <= region.top + my) ||
    (right < imgW && box.x2 >= right - mx) ||
    (bottom < imgH && box.y2 >= bottom - my)
  );
}

/** Box aus Modellkoordinaten zurück ins Bild (inklusive Versatz eines Ausschnitts). */
export function toImage(box, lb, offsetX = 0, offsetY = 0) {
  return {
    ...box,
    x1: (box.x1 - lb.left) / lb.r + offsetX,
    y1: (box.y1 - lb.top) / lb.r + offsetY,
    x2: (box.x2 - lb.left) / lb.r + offsetX,
    y2: (box.y2 - lb.top) / lb.r + offsetY
  };
}

export function iou(a, b) {
  const w = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1));
  const h = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  const inter = w * h;
  const union = (a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - inter;
  return union > 0 ? inter / union : 0;
}

/** Non-Maximum-Suppression: von überlappenden Boxen bleibt die sicherste. */
export function nms(boxes, threshold = 0.45) {
  const sorted = [...boxes].sort((a, b) => b.score - a.score);
  const keep = [];
  for (const b of sorted) if (keep.every((k) => iou(k, b) <= threshold)) keep.push(b);
  return keep;
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/**
 * YuNet (OpenCV, Fassung 2023mar): Ausgaben cls_/obj_/bbox_ je Schrittweite 8, 16, 32 bei 640×640.
 * @param {Record<string, {data: Float32Array|number[]}>} out
 */
export function decodeYunet(out, { size = 640, minScore = 0.5 } = {}) {
  const boxes = [];
  for (const s of [8, 16, 32]) {
    const cols = size / s;
    const cls = out[`cls_${s}`].data;
    const obj = out[`obj_${s}`].data;
    const bbox = out[`bbox_${s}`].data;
    for (let i = 0; i < cls.length; i++) {
      const score = Math.sqrt(clamp01(cls[i]) * clamp01(obj[i]));
      if (score < minScore) continue;
      const r = Math.floor(i / cols);
      const c = i % cols;
      const cx = (c + bbox[i * 4]) * s;
      const cy = (r + bbox[i * 4 + 1]) * s;
      const w = Math.exp(bbox[i * 4 + 2]) * s;
      const h = Math.exp(bbox[i * 4 + 3]) * s;
      boxes.push({ x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2, score });
    }
  }
  return nms(boxes, 0.3);
}

/** COCO-Klassen, die die Prüfung braucht (Index in der YOLOX-Ausgabe). */
export const COCO = Object.freeze({ person: 0, bicycle: 1, car: 2, motorcycle: 3, bus: 5, truck: 7 });

/**
 * YOLOX (Ausgabe [1, 8400, 85], Objektwert und Klassen schon mit Sigmoid, Boxen noch relativ zum Raster).
 * @returns {Array<{x1,y1,x2,y2,score,cls:number}>}
 */
export function decodeYolox(data, { size = 640, classes = [COCO.person, COCO.car], minScore = 0.3 } = {}) {
  const boxes = [];
  let i = 0;
  for (const s of [8, 16, 32]) {
    const n = size / s;
    for (let gy = 0; gy < n; gy++) {
      for (let gx = 0; gx < n; gx++, i++) {
        const o = i * 85;
        const obj = data[o + 4];
        if (obj < minScore) continue;
        for (const k of classes) {
          const score = obj * data[o + 5 + k];
          if (score < minScore) continue;
          const cx = (data[o] + gx) * s;
          const cy = (data[o + 1] + gy) * s;
          const w = Math.exp(data[o + 2]) * s;
          const h = Math.exp(data[o + 3]) * s;
          boxes.push({ x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2, score, cls: k });
        }
      }
    }
  }
  return classes.flatMap((k) => nms(boxes.filter((b) => b.cls === k), 0.45));
}

/** Kennzeichen-Modell (YOLOv9 end2end): Zeilen [batch, x1, y1, x2, y2, klasse, wert]. */
export function decodePlates(data, { minScore = 0.3 } = {}) {
  const boxes = [];
  for (let o = 0; o + 7 <= data.length; o += 7) {
    const score = data[o + 6];
    if (score < minScore) continue;
    boxes.push({ x1: data[o + 1], y1: data[o + 2], x2: data[o + 3], y2: data[o + 4], score });
  }
  return boxes;
}

/** Wahrscheinlichkeit „anzüglich“ aus den zwei Logits [normal, nsfw]. */
export function nsfwProbability(logits) {
  const [a, b] = [logits[0], logits[1]];
  const m = Math.max(a, b);
  const ea = Math.exp(a - m);
  const eb = Math.exp(b - m);
  return eb / (ea + eb);
}

/**
 * Ausschnitte für kleine Gesichter und Kennzeichen: 2×2 mit Überlappung.
 * @returns {Array<{left:number, top:number, width:number, height:number}>}
 */
export function tiles(w, h, overlap = 0.2) {
  const tw = Math.round(w / (2 - overlap));
  const th = Math.round(h / (2 - overlap));
  const out = [];
  for (const top of [0, h - th]) for (const left of [0, w - tw]) out.push({ left, top, width: tw, height: th });
  return out;
}
