# Open Object Photos in einer zweiten Anwendung

Fotos nur anzeigen oder eigene Arten veröffentlichen: [Eigene Arten und eigene Anwendungen](eigene-anwendungen.md). Diese Seite beschreibt das Vorbereiten und Einreichen von Fotos.

## Lokale Übung mit einem Defibrillator

Mit Node ab 20 im Projektordner `npm ci` und `npm run build:aed` ausführen.
Die erzeugte Datei `dist/aed/index.html` lässt sich direkt im Browser öffnen.
Sie enthält die gesamte Übung. Sie wird nicht durch den normalen Website-Build veröffentlicht.

1. Im Übungsbild die ganze Beispieladresse mit einem Rechteck abdecken.
2. Position und Bild prüfen, die zutreffenden Punkte bestätigen.
3. **Bereinigtes Bild vorbereiten** antippen und die JPEG-Datei lokal speichern.
4. Eine Schwärzung zurücknehmen. Der vorherige Download verschwindet und die Checkliste wird zurückgesetzt.

Die Übung benötigt weder Konto noch Kamera. Wer ein eigenes JPEG auswählt, muss die Koordinaten selbst eingeben.
Die Datei enthält die gewählte Position. Die lokale Übung erteilt keine Veröffentlichungslizenz.
Es gibt keinen Upload und keinen automatischen Zugriff auf Standort, Registry oder Repository.

## Schnittstellen

| Aufgabe | Modul und Vertrag |
| --- | --- |
| Öffentliche Fotos lesen | `packages/reader/index.js` exportiert `PhotoReader`. Registry und Quell-Repo explizit setzen. Mit `photosNear` feste Zellen abrufen und Treffer lokal filtern. Fehler in `reader.errors` auswerten. |
| Bild vorbereiten | `packages/redact/prepare.js` exportiert `preparePhoto`. Ein aufrechtes Bitmap, eine unterstützte Art, Koordinaten, die einzeln bestätigten Prüfpunkte und Rechtecke in Originalpixeln ergeben ein Objekt aus `kind`, `name` und JPEG-`bytes`. Die Anwendung schließt das Bitmap. |
| Eigene Oberfläche | `packages/redact/core.js` liefert `CHECKLIST_DE`, `validateBeforeSave`, `rectFromPoints` und `suggestFileName`. `browser.js` lädt Bilder und rendert geschwärzte JPEGs. Die Mindestgröße und erlaubten Arten stehen in `packages/core/constants.js`. |
| Einreichen | `packages/redact/github.js` exportiert `submitPhotos`. Die Anwendung übergibt das bestätigte Ziel, kurzlebigen Zugriff, bereinigte Dateien und eine stabile Auftrags-ID. `beforeUpload` prüft die Grenzen für neue Aufträge. Die Person muss der tatsächlichen Lizenz ausdrücklich zustimmen. Ein lokaler Test zählt dafür nicht. |

```js
import { preparePhoto } from './packages/redact/prepare.js';

const file = await preparePhoto({
  bitmap, kind: 'defibrillator',
  info: { lat, lon, date, object }, // lat/lon = Kamera; optional: Datum YYYY-MM-DD, Objektposition { lat, lon }
  rects, // [{ x, y, w, h }] in Pixeln des aufrechten Originals
  checklist // persons, plates, addresses, object, rights jeweils als Boolean
});
```

## Wiederaufnahme und Freigabe

Die Anwendung speichert bereinigte Dateien, Ziel und Auftrags-ID vor dem ersten Schreibzugriff.
Für unveränderte Inhalte dieselbe ID mit 16 bis 64 Hexzeichen wiederverwenden.
GitHub-Zugang getrennt halten. Weder Tokens noch Bilddaten ins Log schreiben.
Bei einem vorhandenen Zweig, einer verlorenen Erstellungsantwort oder einer späteren Wiederaufnahme
werden die tatsächlichen PR-Pfade geprüft. Nur Namen in `added` sind bestätigt. Pro Auftrag eindeutige
Dateinamen verwenden. Ein Fehler der Dateiabfrage lässt den Auftrag offen. Ein geschlossener, nicht
gemergter PR braucht eine bewusste neue Einreichung mit neuer ID.
Die serverseitigen Prüfungen und die Freigabe durch eine zweite Person bleiben erforderlich.

## Versionen und Aktualisierung

Das Format bleibt `open-object-photos/1`. Das Browsermodul wird als Quellcode aus einem festen
Commit eingebunden. Für die App `scripts/sync-oop.mjs` mit der geprüften Commit-ID nutzen, den Diff
und die Herkunft in der Modul-README kontrollieren. Vor Übernahme `npm run test:ci`, `npm run build:aed`
und `npm run build:site` im OOP-Projekt sowie die Foto- und Mobiltests der Anwendung ausführen.
Der Test für `preparePhoto` nutzt dieselbe Metadatenprüfung wie der Builder. Ein Browser-Test mit dem
Übungsbild prüft zusätzlich die tatsächlich geschwärzten Pixel. Keine Release-Tags für Teiländerungen.
