/**
 * Schwärzen und Bereinigen: Browser-Teil (Bild laden, auf Canvas zeichnen, Geräteposition).
 * Nichts davon schickt Daten weg; alles bleibt im Browser.
 */
import { extractSourceInfo, finalizeJpeg, OUTPUT_JPEG_QUALITY, OUTPUT_LONG_EDGE_PX, outputSize, scaleRects } from './core.js';

export * from './core.js';

/**
 * Lädt eine Bilddatei. Die EXIF-Ausrichtung wird beim Dekodieren angewendet, das Bitmap ist also aufrecht.
 * @param {File|Blob} file
 * @returns {Promise<{bitmap: ImageBitmap, width:number, height:number, source: ReturnType<typeof extractSourceInfo>}>}
 */
export async function loadPhoto(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type || 'image/jpeg')) {
    throw new Error('Bitte ein JPEG-, PNG- oder WebP-Bild wählen (HEIC-Fotos vom iPhone vorher als JPEG exportieren).');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const source = file.type === 'image/jpeg' || file.type === '' ? extractSourceInfo(bytes) : extractSourceInfo(new Uint8Array());
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Das Bild lässt sich nicht öffnen.');
  }
  if (!source.date && file.lastModified) {
    const d = new Date(file.lastModified);
    const p = (n) => String(n).padStart(2, '0');
    source.date = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    source.dateFromFile = true;
  }
  return { bitmap, width: bitmap.width, height: bitmap.height, source };
}

/**
 * Zeichnet das Bild verkleinert, schwärzt die Rechtecke deckend und kodiert neu.
 * @param {ImageBitmap} bitmap
 * @param {Array<{x:number,y:number,w:number,h:number}>} rects  in Bitmap-Koordinaten
 * @param {{lat:number, lon:number, accuracyM?:number|null, bearingDeg?:number|null, date?:string|null}} info
 * @returns {Promise<{bytes: Uint8Array, width:number, height:number}>}
 */
export async function renderCleanJpeg(bitmap, rects, info, maxEdge = OUTPUT_LONG_EDGE_PX) {
  const { width, height, scale } = outputSize(bitmap.width, bitmap.height, maxEdge);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  ctx.fillStyle = '#000';
  for (const r of scaleRects(rects, scale)) ctx.fillRect(r.x, r.y, r.w, r.h);
  const blob = await new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Kodieren fehlgeschlagen'))), 'image/jpeg', OUTPUT_JPEG_QUALITY)
  );
  const bytes = finalizeJpeg(new Uint8Array(await blob.arrayBuffer()), info);
  canvas.width = canvas.height = 0; // Speicher freigeben
  return { bytes, width, height };
}

/**
 * Aktuelle Geräteposition (nur lokal verwendet).
 * @returns {Promise<{lat:number, lon:number, accuracyM:number}>}
 */
export function getDevicePosition({ timeoutMs = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('Dieses Gerät liefert keine Position.'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracyM: Math.round(p.coords.accuracy * 10) / 10 }),
      (e) => reject(new Error(e.code === 1 ? 'Standortzugriff wurde abgelehnt.' : 'Position nicht verfügbar.')),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 }
    );
  });
}
