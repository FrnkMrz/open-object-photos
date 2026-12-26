# Verzeichnisformat `open-object-photos/1`

Ein Fotoverzeichnis ist eine Sammlung statischer Dateien. Jeder Webspace mit HTTPS und CORS-Freigabe (z. B. GitHub Pages) reicht. Der Builder (`packages/builder`) erzeugt es aus einem Quellordner.

## Dateien

```
<basis-url>/
  manifest.json                     Herausgeber, Lizenz, Zellen mit Fotos
  z18/<x>/<y>/index.json            Fotos einer Zelle
  z18/<x>/<y>/<id>.jpg              Foto (unverändert, mit GPS-EXIF)
  z18/<x>/<y>/<id>.thumb.webp       Vorschau, längste Kante 480 px, ohne Metadaten
```

`<x>/<y>` sind Web-Mercator-Kacheln der Zoomstufe 18 (wie bei Kartenkacheln, in Mitteleuropa etwa 100 × 100 m). Ein Foto liegt immer in der Zelle der Kamera. Steht das fotografierte Objekt (`object`) in einer anderen Zelle, verweist `objectCells` im Manifest von dort hierher. `<id>` sind die ersten 16 Hex-Zeichen des SHA-256 der Bilddatei.

Schemas: [manifest](../schema/manifest.schema.json), [Zellindex](../schema/cell-index.schema.json), [publisher.json](../schema/publisher.schema.json), [Registry](../schema/registry.schema.json).

## manifest.json

```json
{
  "format": "open-object-photos/1",
  "publisher": "Freiwillige Feuerwehr Musterdorf",
  "contact": "fotos@ff-musterdorf.example",
  "license": "CC0-1.0",
  "licenseUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "zoom": 18,
  "bbox": [11.077204, 49.45341, 11.078657, 49.455209],
  "updated": "2026-12-05T17:17:33Z",
  "cells": {
    "139138/89519": { "fire_hydrant": 2, "defibrillator": 1 }
  }
}
```

- `cells` nennt nur Zellen, in denen Fotos liegen, mit Anzahl je Art. Damit weiß eine App ohne weiteren Abruf, ob es in der Nähe Fotos gibt, und fragt leere Zellen nie an.
- `objectCells` (optional): Verweise für Fotos, deren Objekt in einer anderen Zelle steht als die Kamera, z. B.
  `"objectCells": { "139138/89523": { "139138/89519": { "viewpoint": 1 } } }`: Das Objekt steht in `139138/89523`, das Foto
  liegt in `139138/89519`. Wer Fotos an einem Objekt sucht, lädt auch diese Zellen. Wer das Feld nicht kennt, findet die
  Fotos wie bisher an der Kamera.
- `kinds` (optional, darf leer sein): zeigt, dass der Herausgeber andere Arten und Objektpositionen zulässt, und nennt seine eigenen Arten, z. B. `"kinds": { "bench": { "label": "Sitzbank", "radiusM": 30 } }`.
  `label` ist Pflicht (höchstens 60 Zeichen), `radiusM` der Suchradius (1 bis 150). Eingebaute Arten stehen nie darin.
- `bbox` umfasst Kamera- und Objektpositionen.
- `test: true` markiert Testdaten. Apps zeigen sie nur auf ausdrücklichen Wunsch.
- `contact` ist der Meldeweg (Mail-Adresse oder URL).
- `imprintUrl` und `privacyUrl` (optional): Impressum und Datenschutzerklärung der veröffentlichenden Stelle, nur
  `https://`-Adressen (der Builder lehnt anderes ab). Die Startseite des Verzeichnisses verlinkt sie; Apps können sie
  neben Lizenz und Meldeweg anzeigen.
- Ein leeres Verzeichnis (alle Fotos gelöscht) hat `"cells": {}` und kein `bbox`. Sobald es Zellen gibt, ist `bbox` Pflicht.

## z18/x/y/index.json

```json
{
  "cell": "139138/89519",
  "photos": [
    { "id": "7f3c…", "kind": "fire_hydrant", "lat": 49.45395, "lon": 11.07755,
      "accuracy": 5, "bearing": 20, "date": "2026-12-05", "w": 1600, "h": 1200 }
  ]
}
```

| Feld | Bedeutung |
|---|---|
| `kind` | `fire_hydrant`, `suction_point` (Ansaugpunkt, seit 07.12.2026), `water_tank` (Zisterne bzw. Löschwasserbehälter, OSM `emergency=water_tank`, seit 07.12.2026), `defibrillator` oder `fire_station`. Dazu `photo` (allgemein) und eigene Arten aus `manifest.json` (seit 26.12.2026). Name: `^[a-z][a-z0-9_]{0,39}$`, nicht `all` oder `constructor`. Reader übergehen Arten, die sie nicht kennen. |
| `lat`, `lon` | GPS-Position der Kamera (6 Nachkommastellen) |
| `object` | Position des fotografierten Objekts, `{ "lat", "lon" }` (optional, seit 26.12.2026), höchstens 5 km von der Kamera |
| `accuracy` | GPS-Genauigkeit in Metern (optional) |
| `bearing` | Blickrichtung in Grad, 0 = Nord (optional) |
| `date` | Aufnahmedatum ohne Uhrzeit (optional) |
| `w`, `h` | Anzeigegröße in Pixeln (Ausrichtung berücksichtigt) |

Nicht enthalten, nirgends: Fotograf, Uhrzeit, Kamera, Gerät.

## Regeln für die Bilddatei

Der Builder veröffentlicht **nichts**, sobald ein einziges Foto eine Regel verletzt:

- JPEG, längste Kante 640 bis 2048 px.
- EXIF enthält **nur**: Ausrichtung (IFD0) und GPS-Breite, -Länge, -Genauigkeit, -Blickrichtung, -Datum, dazu die Objektposition (`GPSDestLatitude`/`GPSDestLongitude` mit `Ref`, alle vier Felder oder keins). GPS-Position ist Pflicht.
- Kein EXIF-Kamerabereich (Kamera, Objektiv, Uhrzeit, Seriennummer), kein eingebettetes Vorschaubild (IFD1), kein XMP, kein IPTC, keine Kommentare, keine Zweitbilder (MPF), keine Daten nach dem Bildende.
- Erlaubt sind außerdem JFIF-, ICC-Farbprofil- und Adobe-Segmente (keine Personendaten).

`packages/core/jpeg-exif.js` enthält Prüfung (`checkPhotoMetadata`) und Bereinigung (`rewriteJpeg` + `buildExifSegment`), die auch das Aufnahme-Werkzeug nutzen wird.

## Quellordner für den Builder

```
publisher.json                 { "publisher", "contact", "license", "licenseUrl"?, "imprintUrl"?, "privacyUrl"?, "test"?, "kinds"? }
photos/fire_hydrant/*.jpg
photos/suction_point/*.jpg
photos/water_tank/*.jpg
photos/defibrillator/*.jpg
photos/fire_station/*.jpg
photos/photo/*.jpg             allgemeine Art
photos/<eigene art>/*.jpg      nur, wenn in publisher.json unter "kinds" festgelegt
```

```bash
node packages/builder/cli.js <quellordner> <zielordner>
```

Der Zielordner wird bei jedem Lauf vollständig neu geschrieben, gelöschte Fotos verschwinden. Ein fremder, nicht leerer Ordner wird nicht angetastet.

## Registry

`registry/publishers.json` listet bekannte Verzeichnisse mit Basis-URL und Gebiet (`bbox`). Apps laden nur die Manifeste der Verzeichnisse, deren Gebiet den Kartenausschnitt berührt. Das optionale Feld `sourceRepo` ordnet ein Verzeichnis seinem GitHub-Quell-Repo zu; Apps können damit repositorybezogene Fotoquoten korrekt berechnen. Neue Verzeichnisse per Pull Request.

## Abruf durch Apps (Reader)

`packages/reader/index.js` (ES-Modul ohne Abhängigkeiten):

```js
import { PhotoReader } from './packages/reader/index.js';

const reader = new PhotoReader({ registryUrl: 'https://frnkmrz.github.io/open-object-photos/registry/publishers.json' });
await reader.loadManifestsFor([west, south, east, north]);
reader.hasPhotosNear({ lat, lon, kind: 'fire_hydrant' });             // ohne Abruf
const hits = await reader.photosNear({ lat, lon, kind: 'fire_hydrant' });
// [{ distanceM, directionDeg, thumbUrl, imageUrl, date, accuracyM, photoBearingDeg, publisher, license, licenseUrl, contact, … }]
```

- Treffer im Umkreis von 30 m (`radiusM`, sonst der Radius des Herausgebers für die Art), nächstes zuerst. Gemessen wird bis zum Objekt, wenn seine Position bekannt ist, sonst bis zur Kamera.
- Ohne `kind`/`kinds` nur die fünf Feuerwehr-Arten; `kinds: 'all'` liefert alle. Alles Weitere: [Eigene Arten und eigene Anwendungen](eigene-anwendungen.md).
- Geladen werden die Zellen im Umkreis von 100 m (`fetchRadiusM`, höchstens 150 m), aber nur solche mit Fotos der gesuchten Arten laut Manifest.
- Ein Manifest, das sich nicht laden ließ, wird nicht von selbst erneut abgerufen. `loadManifestsFor(bounds, signal, { retryFailed: true })` versucht es noch einmal, etwa nach einer Kartenbewegung oder über einen Knopf.
- Zellen, die sich nicht laden ließen, fehlen in `photosNear` ohne Fehler und stehen in `reader.errors`. Nach einem Abbruch per `signal` ist das Ergebnis unvollständig: vor dem Anzeigen `signal.aborted` prüfen.
- Die Position wird nie übertragen; Abrufe ohne Cookies und Referrer.

Alle Fotos eines Kartenausschnitts, etwa für eine Karte „Objekte ohne Foto“:

```js
await reader.loadManifestsFor(bounds);
const { photos, cells, failedCells, failedPublishers } = await reader.photosInBounds(bounds, { kinds: ['fire_hydrant'], signal });
```

- Geladen werden alle Zellen, die das Rechteck berühren und laut Manifest Fotos der gesuchten Arten haben, höchstens 6 gleichzeitig. Die Liste kann deshalb Fotos knapp außerhalb des Rechtecks enthalten.
- `failedCells` nennt Zellen, deren Index nicht geladen werden konnte, und Zellen, deren Objekte von dort aus fotografiert wurden. Dort ist unbekannt, ob Fotos liegen: Eine App darf Objekte in deren Nähe nicht als „ohne Foto“ zeigen.
- `failedPublishers` nennt Verzeichnisse, deren Gebiet das Rechteck berührt, deren Manifest aber fehlt (Fehler oder noch nicht geladen). In ihrem Gebiet gilt dasselbe.
- Mehr als `MAX_BOUNDS_CELLS` (400) Zellabrufe: `TooManyCellsError`, bevor etwas abgerufen wird. Die App bittet dann, näher heranzuzoomen.
- Ein Abbruch per `signal` wirft `AbortError`. Zellen teilen sich den Zwischenspeicher mit `photosNear`.
