# Objektfotos: Projektplan

Stand: 05.12.2026. Entstanden als Planung im Projekt [OpenFireMap](https://github.com/FrnkMrz/OpenFireMapV2).

## 1. Ziel und feste Vorgaben

Vor Ort liegt Schnee oder Laub, der Unterflurhydrant ist nicht zu sehen. Ich stehe ungefähr an der Stelle, die Karte zeigt den Hydranten, und ich will das Foto sehen, das jemand genau hier aufgenommen hat: Schild, Bordstein, Umgebung. Gibt es hier kein Foto, passiert nichts. Dasselbe gilt für Defibrillatoren und Feuerwachen.

Feste Vorgaben:

1. **Zuordnung nur über Positionen.** Das Foto hat seine GPS-Position, ich habe meine (oder die des angetippten Hydranten). Die App bringt beides zusammen. Keine OSM-IDs, keine Tags in OpenStreetMap, keine Objektauswahl beim Fotografieren.
2. **Kein Hosting durch OpenFireMap.** Wer Fotos veröffentlicht (Feuerwehr, Gemeinde, Verein), betreibt sein Verzeichnis selbst auf kostenlosem statischem Hosting. OpenFireMap liest nur.
3. **Abruf höchstens etwa 100 m um die Position.** Die genaue Position wird nie übertragen.
4. **GPS bleibt im Foto.** Kameradaten, Seriennummer, Uhrzeit und Software werden entfernt.
5. **Kein Zuschnitt.**
6. **Schwärzen:** Hausnummern, Kfz-Kennzeichen, Namensschilder und Gesichter werden unkenntlich gemacht.
7. **Art des Fotos:** Beim Aufnehmen wählt man nur die Art (Hydrant, Defibrillator, Feuerwache). So zeigt ein Tipp auf einen Hydranten nur Hydrantenfotos.

## 2. Ablauf im Überblick

```
 Feuerwehr                                         Einsatzkraft vor Ort
 ────────────────────────────────────────         ──────────────────────────────────────────
 Aufnahme-Werkzeug (im Browser, kein Server)       OpenFireMap
   └─ Foto mit GPS, Art wählen, Schwärzen,           ├─ Tipp auf Hydrant  → Position des Hydranten
      EXIF bis auf GPS/Datum entfernen               │  oder „Fotos hier“ → eigene GPS-Position
 Prüfung (zweite Person, im Browser)                 ├─ Zellen im 100-m-Umkreis laden
 Veröffentlichung (GitHub Action)                    └─ Fotos derselben Art, nach Abstand sortiert,
   └─ Verzeichnis auf GitHub Pages der Wehr  ─────▶      das nächste zuerst
```

## 3. Zuordnung: zwei Positionen zusammenbringen

### 3.1 Welche Position ist „meine“?

Zwei Wege, beide ohne IDs:

- **Tipp auf einen Hydranten in der Karte:** Suchpunkt ist die Kartenposition des Hydranten. Art ist „Hydrant“. Das geht auch, wenn man noch nicht dort ist.
- **Knopf „Fotos hier“:** Suchpunkt ist die eigene GPS-Position des Geräts (wie beim bestehenden Standort-Knopf). Art wählbar, Standard „Hydrant“. Das hilft, wenn der Hydrant in OSM fehlt oder falsch liegt: Das Foto findet sich trotzdem, weil es nur an der Position hängt.

### 3.2 Treffer bestimmen

1. Alle Fotos derselben Art im Umkreis von **30 m** um den Suchpunkt (Startwert, im Pilot nachjustieren).
2. Sortiert nach Abstand, das nächste zuerst. Mehrere Fotos zum Wischen.
3. Zu jedem Foto: Abstand und Richtung vom Suchpunkt („12 m nordöstlich“), Aufnahmedatum, bei vorhandener Blickrichtung ein kleiner Pfeil in der Karte, wo der Fotograf stand und wohin er schaute.
4. Nichts im Umkreis: kein Knopf, keine Meldung.

Warum das trägt, auch ohne IDs:

- Handy-GPS ist im Freien meist auf 3 bis 10 m genau. Das Foto zeigt die Umgebung, also erkennt man selbst, ob es der Hydrant vor einem ist.
- Stehen zwei Hydranten dicht beieinander, zeigt die App beide Fotos mit Abstand und Richtung. Das Bild klärt den Rest.
- Wird ein Hydrant in OSM verschoben, gelöscht oder neu angelegt, ändert sich an den Fotos nichts.

### 3.3 Abruf in festen 100-m-Zellen

Das Verzeichnis teilt die Fotos nach ihrer GPS-Position in **feste Zellen von etwa 100 × 100 m** (Web-Mercator-Kacheln der Stufe 18; in Deutschland 95 bis 110 m Kantenlänge).

Die App lädt die Zellen, die der 100-m-Kreis um den Suchpunkt berührt, aber nur die, in denen laut Manifest überhaupt Fotos liegen. Der Server sieht die Zelle, nie den Suchpunkt. Die Dateien sind statisch, also reicht jedes kostenlose Hosting, und das Gerät kann sie zwischenspeichern.

Wer den Zellabruf sieht (der Host, z. B. GitHub), weiß grob, in welchem 100-m-Feld jemand nachgesehen hat. Das steht so in der Datenschutzerklärung. Wer das vermeiden will, speichert das Gebiet vorher zu Hause (3.5).

### 3.4 „Foto vorhanden“ ohne Bildabruf

Das **Manifest** einer Wehr nennt nur die Zellen, in denen Fotos liegen, mit Anzahl je Art. Es ist klein (1.000 Zellen etwa 25 KB) und wird einmal je Sitzung geladen, wenn die Karte ein Gebiet der Wehr zeigt und die Fotofunktion an ist.

Damit kann das Popup ohne weitere Anfrage entscheiden, ob es „Fotos in der Nähe“ anbietet: nur wenn eine Zelle im Umkreis Fotos dieser Art hat.

### 3.5 Ladeumfang

| Datei | Größe | Wann |
|---|---|---|
| `manifest.json` | etwa 25 KB je 1.000 Zellen | einmal je Sitzung |
| Zellindex | unter 1 KB | beim Tipp auf „Fotos“ |
| Vorschau (480 px, WebP) | etwa 30 KB | beim Tipp, für die Fotos der Zellen |
| Foto (1600 px, JPEG) | etwa 250 KB | beim Öffnen eines Fotos in voller Größe |

Ohne Referrer und ohne Cookies (`referrerpolicy="no-referrer"`, `credentials: 'omit'`).

Optional „Fotos für dieses Gebiet speichern“: lädt alle Zellen eines Gebiets in den Gerätespeicher. Danach kein Abruf mehr vor Ort, auch ohne Netz. Größe vorab, Löschknopf.

## 4. Fotos aufnehmen, schwärzen, prüfen

### 4.1 Aufnahme-Werkzeug (läuft nur im Browser)

Kleine Web-App (PWA) im neuen Projekt für das Handy. Lädt nichts hoch.

1. **Art wählen:** Hydrant, Defibrillator, Feuerwache.
2. **Foto aufnehmen oder auswählen.** Ohne GPS-Position kein Speichern. Fehlt sie im Foto, übernimmt das Werkzeug die Geräteposition beim Aufnehmen (mit Genauigkeit). Ist die Genauigkeit schlechter als 20 m, Hinweis „GPS ungenau, kurz warten“.
3. **Tipp für gute Fotos:** 3 bis 8 m vom Objekt entfernt stehen, Objekt und Umgebung (Laterne, Bordstein, Baum, Schild) im Bild. Dann liegt die Fotoposition nah genug am Objekt.
4. **Schwärzen:**
   - Automatische Vorschläge auf dem Gerät: Gesichter und Personen, Kfz-Kennzeichen, Text und Ziffern (Hausnummern, Namensschilder, Klingeln). Kleines Erkennungsmodell im Browser (z. B. ONNX Runtime Web oder MediaPipe). Gefundene Stellen sind vorausgewählt.
   - Manuell mit dem Finger ergänzen oder einen Vorschlag abwählen (z. B. das Hydrantenschild, das lesbar bleiben soll).
   - Deckend (Pixel überschrieben, keine Unschärfe), damit es nicht umkehrbar ist.
5. **Metadaten:** Das Bild wird im Browser neu kodiert. Danach enthält es nur noch **GPS-Breite, -Länge, -Genauigkeit, Blickrichtung** (falls vorhanden) und das **Aufnahmedatum**. Kameramodell, Seriennummer, Uhrzeit, Software und das eingebettete EXIF-Vorschaubild fallen weg (sonst käme ein ungeschwärztes Kleinbild mit).
6. **Checkliste:** keine erkennbare Person, kein lesbares Kennzeichen, keine lesbare Hausnummer oder Name, Objekt zu sehen. Ohne alle Haken kein Speichern.
7. **Ergebnis:** das fertige JPEG. Art und Position stecken im Dateinamen bzw. in den EXIF-Daten, eine Zusatzdatei ist nicht nötig. Weitergabe an die Prüfer auf dem üblichen Weg der Wehr (Messenger, Mail).

### 4.2 Prüfung

Veröffentlicht wird nur, was **eine zweite Person** freigegeben hat. Das Prüf-Werkzeug (auch im Browser) zeigt das Bild mit Zoom, lässt die Erkennung noch einmal laufen und zeigt die Fotoposition auf der Karte (mit den Hydranten aus OSM als Orientierung, nur zur Ansicht). Knöpfe „freigeben“, „nachschwärzen“, „ablehnen“.

Geprüft wird: Ist noch eine Ziffernfolge, ein Kennzeichen oder ein Gesicht lesbar? Liegt die Fotoposition plausibel beim Objekt?

### 4.3 Urheber, Lizenz, Löschen

- Als Urheber erscheint die **veröffentlichende Stelle**, nicht die Person. Empfohlene Lizenz: CC0.
- Zwei Repositories je Wehr: **Quelle (privat)** mit Einreichungen und Prüfstatus, **Veröffentlichung (öffentlich)**, die eine GitHub Action bei jedem Lauf **ohne Geschichte** neu aufbaut. Ein gelöschtes Foto ist nach dem nächsten Lauf auch aus der Geschichte weg.
- „Foto melden“ im Fotodialog öffnet eine Mail an die Kontaktadresse aus dem Manifest (mit Foto-ID, ohne Standort der meldenden Person).

## 5. Verzeichnisformat

```
<basis-url>/
  manifest.json
  z18/<x>/<y>/index.json
  z18/<x>/<y>/<foto-id>.thumb.webp
  z18/<x>/<y>/<foto-id>.jpg
```

`manifest.json`:

```json
{
  "format": "open-object-photos/1",
  "publisher": "Freiwillige Feuerwehr Musterdorf",
  "contact": "fotos@ff-musterdorf.example",
  "license": "CC0-1.0",
  "bbox": [11.18, 49.10, 11.29, 49.16],
  "updated": "2027-01-15T18:00:00Z",
  "cells": { "139452/89950": { "fire_hydrant": 2 }, "139453/89950": { "defibrillator": 1 } }
}
```

`z18/<x>/<y>/index.json`:

```json
{
  "photos": [
    { "id": "a3f9c2", "kind": "fire_hydrant",
      "lat": 49.123510, "lon": 11.234470, "accuracy": 5, "bearing": 140,
      "date": "2027-01-14", "w": 1600, "h": 1200 }
  ]
}
```

Der Builder erzeugt beides aus den freigegebenen JPEGs (Position und Datum aus EXIF, Art aus dem Ordner bzw. Dateinamen). Die Zelle richtet sich nach der Fotoposition. Fotos nahe einer Zellgrenze findet die App trotzdem, weil sie alle Zellen im 100-m-Kreis lädt.

## 6. Wo die Fotos liegen

Jede Stelle wählt selbst, alles kostenlos:

| Hosting | Vorteil | Grenze |
|---|---|---|
| **GitHub Pages** (Empfehlung) | Vorlage-Repo mit fertiger Action | 1 GB je Seite, etwa 3.500 Fotos in voller Größe |
| Codeberg Pages | europäischer gemeinnütziger Anbieter | etwas mehr Handarbeit |
| Webspace der Gemeinde/Wehr | volle Kontrolle | Upload per FTP, CORS-Header nötig |

## 7. Das neue GitHub-Projekt

Arbeitsname **`open-object-photos`**. Öffentlich, Code MIT, Formatbeschreibung CC0. Enthält **keine Fotos**.

```
open-object-photos/
  README.md                 Idee, Ablauf, Einbindung (DE/EN)
  docs/
    format.md               Verzeichnisformat, JSON-Schema
    bildregeln.md           Wie fotografieren, was geschwärzt wird
    datenschutz.md          Datenflüsse, Löschung, Mustertext für Wehren und Apps
    anleitung-wehr.md       Einrichten, Fotografieren, Prüfen
  apps/capture/             Aufnahme-Werkzeug (PWA)
  apps/review/              Prüf-Werkzeug
  packages/reader/          JS-Bibliothek für Apps
  packages/builder/         freigegebene JPEGs → Verzeichnis, prüft EXIF auf Reste
  template/                 Vorlage-Repo für Wehren
  registry/publishers.json  bekannte Verzeichnisse (URL, bbox, Kontakt), per PR erweiterbar
```

Der Builder prüft beim Veröffentlichen jedes Bild: Enthält es andere EXIF-Felder als GPS und Datum, ein eingebettetes Vorschaubild oder gar keine GPS-Position, bricht der Lauf ab.

Schnittstelle des Readers:

```js
import { PhotoReader } from 'open-object-photos/reader';

const reader = new PhotoReader({ registryUrl });
await reader.loadManifestsFor(mapBounds);                       // nur Manifeste der Wehren im Bild
reader.hasPhotosNear({ lat, lon, kind, radiusM: 30 });          // ohne Abruf, aus dem Manifest
await reader.photosNear({ lat, lon, kind, radiusM: 30, signal });
// lädt die Zellen im 100-m-Kreis → [{ thumbUrl, imageUrl, distanceM, bearingFromPoint, photoBearing, date, publisher, license, contact }]
await reader.saveArea(bounds);                                  // optional, offline
await reader.clear();
```

## 8. Einbindung in OpenFireMap

Hinter `Config.photos.enabled` (Notbremse, zunächst aus):

1. **Einstellung „Objektfotos“** (aus), Speicherschlüssel `ofm_photos`. Beim Einschalten kurzer Hinweis: welche Hosts, was sie sehen (IP-Adresse und die 100-m-Zelle beim Ansehen).
2. **Manifeste:** ab Zoom 15 die Manifeste der Wehren laden, deren Gebiet im Ausschnitt liegt.
3. **Popup am Hydranten/AED/Wache:** Liegen laut Manifest Fotos dieser Art in der Nähe, Knopf „Fotos in der Nähe“. Sonst nichts. Die Bilder werden erst beim Tipp auf den Knopf geladen (entschieden 05.12.2026: Knopf als Standard). Eine Einstellung „Fotos sofort laden“ (aus, widerrufbar) kann sie später direkt im Popup zeigen; erst dieser Abruf verrät dem Host das 100-m-Feld.
4. **Knopf „Fotos hier“** (nur mit eingeschalteter Funktion, neben dem Standort-Knopf): sucht um die eigene GPS-Position.
5. **Fotodialog** über `registerDialog()`: Vorschau, voll beim Antippen, Wischen, Abstand und Richtung, Datum, Herausgeber, Lizenz, „Foto melden“. In der Karte ein Pfeil für Aufnahmeort und Blickrichtung. Mobil bildschirmfüllend.
6. **„Fotos für dieses Gebiet speichern“** im Menü, mit Größe vorab und Löschknopf.
7. **Datenschutzerklärung** im selben PR. **CSP:** `connect-src`/`img-src` für die Hosts aus der Registry.
8. **Ortsplan (später):** Anhang „Hydrantenblatt“ mit dem nächstgelegenen Foto je Hydrant.
9. **i18n** in allen 30 Sprachen, Hilfe-Seite DE/EN, E2E-Tests mit gestubbtem Verzeichnis.

## 9. Phasen

| Phase | Inhalt | Ergebnis |
|---|---|---|
| 0 | Entscheidungen (Abschnitt 10), Pilotwehr und Pilotgebiet | Klarheit |
| 1 | Repo, Format und Schema, Reader mit Tests, Builder mit EXIF-Prüfung, Vorlage-Repo | Testverzeichnis mit eigenen unkritischen Fotos auf GitHub Pages |
| 2 | Aufnahme-Werkzeug: Art, GPS-Pflicht, manuelles Schwärzen, EXIF bis auf GPS/Datum entfernen, Checkliste | Fotos lassen sich sauber erzeugen |
| 3 | Prüf-Werkzeug, Veröffentlichung ohne Geschichte, Löschtest | Veröffentlichen und Entfernen nachweisbar |
| 4 | OpenFireMap-Einbindung hinter Schalter, Datenschutzerklärung | Pilot im Testgebiet, Suchradius vor Ort einstellen |
| 5 | Automatische Erkennung (Gesichter, Kennzeichen, Ziffern) als Vorschlag | Weniger Handarbeit beim Schwärzen |
| 6 | Wintertest, Anleitung für Wehren, Registry öffnen, Gebiet speichern, Hydrantenblatt | Andere Wehren machen mit |

## 10. Offene Entscheidungen

1. **Name und Ort** des Projekts: `open-object-photos` unter `FrnkMrz` oder eigene GitHub-Organisation.
2. **Suchradius** für Treffer: Start 30 m, im Pilot prüfen.
3. **Abrufradius:** 100 m wie vorgegeben, oder 50 m (Zellen der Stufe 19).
4. **Aufnahmedatum:** Tag oder nur Monat behalten.
5. **Lizenz-Empfehlung** für Wehren: CC0 oder CC BY (nur Stelle als Urheber).
6. **Pilotwehr und Pilotgebiet.**
7. **Rechtlicher Blick** auf Mustertext und Bildregeln vor dem öffentlichen Einschalten.

## 11. Risiken

| Risiko | Gegenmaßnahme |
|---|---|
| Hausnummer oder Kennzeichen rutscht durch | automatische Vorschläge, deckendes Schwärzen, Checkliste, zweite Person mit Zoom, Meldeweg, Löschen ohne Geschichte |
| Ungeschwärztes EXIF-Vorschaubild | Neukodierung im Browser, Builder bricht bei EXIF-Resten ab |
| GPS ungenau (Häuserschlucht, Wald) | Genauigkeit im Foto gespeichert und angezeigt, Hinweis beim Aufnehmen, Treffer nach Abstand sortiert |
| Zwei Hydranten dicht beieinander | alle Fotos im Umkreis mit Abstand, Richtung und Blickpfeil, das Bild klärt den Rest |
| Zellabruf verrät den ungefähren Ort (etwa 100 m) | nur auf Tipp, Funktion standardmäßig aus, Gebiet vorab speicherbar, offen in der Datenschutzerklärung |
| Wehr pflegt ihr Verzeichnis nicht mehr | `updated` im Manifest, Datum an jedem Foto, Registry markiert verwaiste Verzeichnisse |
| GitHub ändert Bedingungen | reines statisches Verzeichnis, Umzug ohne Änderung der Apps |
