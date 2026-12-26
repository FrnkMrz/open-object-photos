# Fotos an Positionen: eigene Arten und eigene Anwendungen

Open Object Photos ist für Hydranten entstanden, funktioniert aber für **jedes Foto, das an einen Ort gehört**: Sitzbänke, Aussichtspunkte, Wegweiser, Bäume. Diese Anleitung zeigt, wie du solche Fotos veröffentlichst und in deiner Anwendung anzeigst.

**Zum Ausprobieren:** [Spazierweg mit Fotos](https://frnkmrz.github.io/open-object-photos/example/), eine Karte mit Bänken, Bäumen und einem Turm. Verein, Orte und Bilder sind erfunden.

| Du willst … | Abschnitt |
|---|---|
| das Prinzip verstehen | [So funktioniert es](#so-funktioniert-es) |
| eigene Fotos veröffentlichen | [Eigene Arten festlegen](#eigene-arten-festlegen) |
| Fotos von Dingen zeigen, die weiter weg stehen | [Kamera und Objekt](#kamera-und-objekt) |
| Fotos in einer App oder Webseite anzeigen | [Fotos anzeigen](#fotos-anzeigen) |
| eine fertige Karte übernehmen | [Fertige Vorlage](#fertige-vorlage) |
| eine bestehende Einbindung aktualisieren | [Verträglichkeit](#verträglichkeit) |

Genaue Dateibeschreibung: [format.md](format.md). Fotos im Browser schwärzen und einreichen: [integration.md](integration.md). Einrichtung der Repos, Freigabe und Löschen: [anleitung.md](anleitung.md).

## So funktioniert es

```
 Herausgeber (Verein, Gemeinde, Feuerwehr …)              Anwendung (Karte, App, Webseite)
 ───────────────────────────────────────────              ────────────────────────────────
 geprüfte Fotos + publisher.json
        │  Builder
        ▼
 Fotoverzeichnis: statische Dateien         ◄── HTTPS ──  Reader: „Was gibt es an dieser Stelle?“
 (z. B. GitHub Pages)                                     lädt nur Felder von etwa 100 × 100 m
```

- **Der Ort verbindet Foto und Anwendung.** Es gibt keine gemeinsame Datenbank und keine Objekt-Nummern.
- **Jeder Herausgeber hostet selbst** und legt Lizenz, Kontakt und Arten fest.
- **Die Art** (`kind`) sagt, was auf dem Foto ist. So zeigt der Tipp auf einen Hydranten nicht die Parkbank daneben.
- **Der genaue Suchpunkt bleibt auf dem Gerät.** Der Server sieht nur, welches Feld abgerufen wird.

## Eigene Arten festlegen

### Eingebaute Arten

| Art | Bedeutung |
|---|---|
| `fire_hydrant`, `suction_point`, `water_tank`, `defibrillator`, `fire_station` | Hydrant, Ansaugpunkt, Zisterne, Defibrillator, Feuerwache |
| `photo` | allgemein: einfach ein Foto an dieser Stelle |

Sie funktionieren ohne weitere Angaben und lassen sich nicht umbenennen.

### Eigene Arten

Trage sie in `publisher.json` unter `kinds` ein:

```json
{
  "publisher": "Wanderverein Musterdorf",
  "contact": "fotos@wanderverein.example",
  "license": "CC0-1.0",
  "kinds": {
    "bench": { "label": "Sitzbank" },
    "viewpoint": { "label": "Aussichtspunkt", "radiusM": 80 }
  }
}
```

| Angabe | Pflicht | Regel |
|---|---|---|
| Name (`bench`) | ja | Kleinbuchstaben, Ziffern und `_`, beginnt mit einem Buchstaben, höchstens 40 Zeichen. `all` und `constructor` sind reserviert. |
| `label` | ja | Anzeigename, höchstens 60 Zeichen |
| `radiusM` | nein | Suchradius in Metern, 1 bis 150. Ohne Angabe gelten 30 m. |

Höchstens 50 eigene Arten je Herausgeber. **Tipp:** Gibt es für das Objekt einen [OpenStreetMap-Begriff](https://wiki.openstreetmap.org/wiki/DE:Map_Features), nimm ihn als Namen (`bench`, `viewpoint`). Dann passen Fotos verschiedener Herausgeber zusammen.

Der Ordnername ist die Art:

```
publisher.json
photos/bench/bank-am-see.jpg
photos/viewpoint/felsen.jpg
photos/photo/dorfplatz.jpg
```

```bash
node packages/builder/cli.js <quellordner> <zielordner>
```

Ein Ordner, dessen Art nicht festgelegt ist, bricht den Lauf ab. So fällt ein Tippfehler auf, statt eine neue Art zu erzeugen.

### Fotos einreichen

Mit dem Eintrag `kinds` in `publisher.json` schaltest du die [Upload-Seite](https://frnkmrz.github.io/open-object-photos/upload/) und „Meine Fotos“ für dein Quell-Repo frei:

| `publisher.json` | Auswahl auf den Seiten | Objektposition |
|---|---|---|
| ohne `kinds` | die fünf Feuerwehr-Arten, Hydrant vorgewählt | nein |
| `"kinds": {}` | dazu die allgemeine Art „Foto“, Hydrant vorgewählt | ja |
| `"kinds": { "bench": … }` | deine Arten zuerst, dann „Foto“ und die Feuerwehr-Arten, nichts vorgewählt | ja |

**Reihenfolge bei einem bestehenden Quell-Repo:** zuerst die [Werkzeug-Version](anleitung.md#werkzeug-version) anheben, dann `kinds` eintragen. Eine ältere Version kennt das Feld nicht und bricht die Veröffentlichung ab. Genau deshalb bieten die Seiten ohne `kinds` nichts Neues an.

Die Seiten lesen die Arten mit deinem Token aus dem Quell-Repo, ohne Token aus dem öffentlichen Verzeichnis. Beim Einreichen wird noch einmal geprüft, ob Art und Objektposition zugelassen sind.

In eigenen Programmen nimmt `preparePhoto` die erlaubten Arten als `kinds` entgegen (ohne Angabe nur die Feuerwehr-Arten). `submitPhotos` liest sie selbst aus `publisher.json`.

### Was für alle Fotos gilt

Freie Arten ändern nichts an den Schutzregeln:

- Gesichter, Kennzeichen, Hausnummern und Namen sind geschwärzt, Kameradaten und Uhrzeit entfernt.
- Bei der Veröffentlichung über die [Vorlage](../template/README.md) laufen Inhaltsprüfung und Freigabe durch einen Menschen für jede Art gleich.
- Wer nur den Builder benutzt, bekommt allein die Prüfung der Bilddatei. Um Inhalt und Freigabe kümmert er sich dann selbst.

## Kamera und Objekt

Ein Foto kann zwei Positionen tragen:

```
        Objekt (object)                         Kamera (lat, lon)
             ●  ─────────── 120 m nach Osten ──────────  ◉
     hier wird das Foto gefunden                 hier stand der Mensch
```

| | Kamera | Objekt |
|---|---|---|
| Feld im Zellindex | `lat`, `lon` | `object: { lat, lon }` |
| Feld im Foto (EXIF) | `GPSLatitude`, `GPSLongitude` | `GPSDestLatitude`, `GPSDestLongitude` |
| Pflicht | ja | nein |

**Ist das Objekt bekannt, ist es der Bezugspunkt.** Die Suche misst bis zum Objekt. Die Datei selbst liegt in der Zelle der Kamera, damit auch ältere Apps sie finden; der Reader folgt dem Verweis im Manifest von selbst. Sonst gilt die Kameraposition. Für einen Hydranten aus 5 m Entfernung reicht das.

**Der Weg vom Objekt zur Kamera wird nicht gespeichert, sondern berechnet.** Der Reader liefert ihn als `cameraDistanceM` und `cameraDirectionDeg`. Wird eine Position korrigiert, stimmt er damit immer.

| Wann lohnt sich die Objektposition? | |
|---|---|
| Hydrant, Bank, Schild aus wenigen Metern | nicht nötig |
| Gebäude, Turm, Teich vom Weg aus | ja |
| Aussicht: gesucht wird der Standort, nicht der Berg | nein, die Kamera ist der richtige Punkt |

Regeln: Kamera und Objekt liegen höchstens 5 km auseinander (`MAX_OBJECT_DISTANCE_M`), sonst lehnt der Builder das Foto ab. „Position korrigieren“ auf „Meine Fotos“ verschiebt nur die Kamera, „Objekt ändern“ nur das Objekt.

### Objektposition setzen

**Auf der Upload-Seite:** neben „Tipp auf die Karte setzt:“ **„Objekt“** wählen und auf das Objekt tippen. **Bei veröffentlichten Fotos:** auf „Meine Fotos“ das Foto öffnen und **„Objekt setzen“** wählen. Beides ist [in der Anleitung](anleitung.md#objekt-auf-der-karte-setzen) beschrieben und braucht `kinds` in `publisher.json`.

In eigenen Programmen, im Browser beim Vorbereiten des Fotos:

```js
const file = await preparePhoto({
  bitmap, kind: 'defibrillator', rects, checklist,
  info: {
    lat: 49.45390, lon: 11.07915,                    // Kamera
    object: { lat: 49.45390, lon: 11.07750 }         // fotografiertes Objekt
  }
});
```

Für ein schon bereinigtes JPEG, im Browser oder in Node:

```js
import { buildExifSegment, readJpegMetadata, rewriteJpeg } from './packages/core/jpeg-exif.js';

const { lat, lon, accuracyM, bearingDeg, date, orientation } = readJpegMetadata(bytes);
const out = rewriteJpeg(bytes, buildExifSegment({
  lat, lon, orientation,
  accuracyM: accuracyM ?? undefined, bearingDeg: bearingDeg ?? undefined, date: date ?? undefined,
  object: { lat: 49.45390, lon: 11.07750 }
}));
```

Die Objektposition wird mit dem Foto öffentlich. Steht sie schon im Original, übernehmen die Werkzeuge sie nicht von selbst.

## Fotos anzeigen

Der Reader ist ein ES-Modul ohne Abhängigkeiten. Diese Seite zeigt alle Fotos an einem Punkt:

```html
<!doctype html>
<meta charset="utf-8">
<div id="fotos"></div>
<script type="module">
  import { PhotoReader } from 'https://frnkmrz.github.io/open-object-photos/packages/reader/index.js';

  const reader = new PhotoReader({
    publishers: [{ name: 'FF Rollhofen', url: 'https://ff-rollhofen.github.io/fotos/' }]
  });
  const punkt = { lat: 49.5656, lon: 11.3385 };

  // 1. Verzeichnisse für den Kartenausschnitt laden: [West, Süd, Ost, Nord]
  await reader.loadManifestsFor([punkt.lon - 0.01, punkt.lat - 0.01, punkt.lon + 0.01, punkt.lat + 0.01]);

  // 2. Fotos an diesem Punkt suchen
  const fotos = await reader.photosNear({ ...punkt, kinds: 'all', radiusM: 100 });

  // 3. Anzeigen, immer mit Herausgeber und Lizenz
  for (const f of fotos) {
    const bild = Object.assign(new Image(), { src: f.thumbUrl, alt: f.kindLabel ?? f.kind, referrerPolicy: 'no-referrer' });
    document.querySelector('#fotos').append(bild, `${f.publisher}, ${f.license}`);
  }
</script>
```

Für den Betrieb kopierst du `packages/reader` und `packages/core` besser aus einem festen Commit in dein Projekt, wie es [integration.md](integration.md#versionen-und-aktualisierung) beschreibt. Statt einzelner `publishers` geht auch `registryUrl`, die Liste aller eingetragenen Verzeichnisse.

### Fertige Vorlage

Die Beispielseite ist zugleich eine Kopiervorlage. Sie zeigt Punkte im Kartenausschnitt, Fotos zu einem Punkt oder einer beliebigen Stelle, den Weg zur Kamera und eine Auswahl der Arten.

| Kopieren | Zweck |
|---|---|
| `site/example/` | die Seite: `index.html`, `example.js`, `example.css` |
| `packages/reader/`, `packages/core/` | Suche im Fotoverzeichnis |
| `node_modules/leaflet/dist/` nach `manage/vendor/leaflet/` | Karte (Leaflet, kein CDN), mit `npm install` geladen |

Die Ordner bleiben zueinander so liegen, sonst die Pfade in `index.html` und `example.js` anpassen. Danach:

1. In `example.js` bei `DIRECTORY` Name und Adresse deines Verzeichnisses eintragen, `test: true` und `includeTest: true` entfernen.
2. Bei `START` Position und Zoom deiner Karte eintragen.
3. Liegt das Verzeichnis auf einer anderen Adresse, diese in `index.html` in der `Content-Security-Policy` bei `img-src` **und** `connect-src` ergänzen, z. B. `https://verein.github.io`.
4. Seite über einen Webserver öffnen, zum Testen z. B. `npx serve`. Ein Doppelklick auf die Datei reicht nicht, weil Browser dann keine Module laden.

Die Kartenbilder kommen direkt von OpenStreetMap. Beachte deren [Nutzungsregeln](https://operations.osmfoundation.org/policies/tiles/) und nenne den Dienst in deiner Datenschutzerklärung.

Die Bilder zeichnet `npm run make:example-photos`, das Quellverzeichnis `examples/walk-source/` zeigt ein `publisher.json` mit eigenen Arten.

### Welche Arten?

| Aufruf | Ergebnis |
|---|---|
| ohne `kind` und `kinds` | nur die fünf Feuerwehr-Arten |
| `kind: 'bench'` | nur Sitzbänke |
| `kinds: ['bench', 'photo']` | mehrere Arten |
| `kinds: 'all'` | alle Arten |

Das gilt für `photosNear` und `hasPhotosNear`. `photosInBounds` kennt nur `kinds`. `kind` und `kinds` zusammen sind ein Fehler.

`reader.availableKinds()` nennt nach dem Laden alle Arten, zu denen es Fotos gibt, z. B. für ein Auswahlmenü.

### Suchradius

1. `radiusM` aus deinem Aufruf
2. sonst der Radius, den der Herausgeber für die Art festgelegt hat
3. sonst 30 m

### Was ein Treffer enthält

| Feld | Bedeutung |
|---|---|
| `thumbUrl`, `imageUrl`, `width`, `height` | Vorschau und Foto, Größe des Fotos in Pixeln |
| `kind`, `kindLabel` | Art und Anzeigename. `kindLabel` ist `null` bei eingebauten Arten, die übersetzt deine App. |
| `lat`, `lon`, `accuracyM` | Kameraposition und ihre Genauigkeit |
| `object` | Objektposition oder `null` |
| `distanceM`, `directionDeg` | vom Suchpunkt zum Objekt, ohne Objektposition zur Kamera (nur `photosNear`) |
| `cameraDistanceM`, `cameraDirectionDeg` | vom Objekt zur Kamera, sonst `null` |
| `photoBearingDeg` | Blickrichtung der Kamera oder `null` |
| `date` | Aufnahmetag oder `null` |
| `publisher`, `license`, `licenseUrl`, `contact` | Herausgeber, Lizenz und Meldeweg |

Richtungen sind Grad: 0 = Norden, 90 = Osten. „Aufgenommen 120 m östlich“ wird so daraus:

```js
import { compassLabelDe } from './packages/reader/index.js';
if (f.object) text = `Aufgenommen ${Math.round(f.cameraDistanceM)} m ${compassLabelDe(f.cameraDirectionDeg)}`;
```

### Gute Praxis

- Mit `hasPhotosNear()` erst prüfen, ob es etwas gibt. Das braucht keinen Abruf.
- Bilder erst laden, wenn jemand sie sehen will: Der Abruf zeigt dem Host das ungefähre Gebiet und die IP-Adresse. Das gehört in deine Datenschutzerklärung.
- Texte aus Verzeichnissen (`kindLabel`, `publisher`) als Text einsetzen, nie als HTML. Sie stammen von Dritten.
- `reader.errors` auswerten: Ein nicht erreichbares Verzeichnis stört die anderen nicht, bleibt aber sonst unbemerkt.

## Verträglichkeit

Die Formatkennung bleibt `open-object-photos/1`.

| | Ältere Reader | Neuer Reader |
|---|---|---|
| Verzeichnis ohne die Neuerungen | wie bisher | gleiche Fotos und Abstände |
| Eigene Arten und `photo` | werden übergangen | nur auf Wunsch |
| Foto mit Objektposition | Abstand zur Kamera. Steht sie weit vom Objekt, wird das Foto oft nicht gefunden. | Abstand zum Objekt |

Beim Umstieg auf den neuen Reader:

- `kind: 'schreibfehler'` wirft keinen Fehler mehr, sondern liefert nichts. Nur ungültige Namen werfen.
- Wer Fotos selbst Objekten zuordnet (z. B. nach `photosInBounds`), misst zu `f.object ?? f`.

Wer Verzeichnisse mit einer festgelegten Werkzeug-Version veröffentlicht, muss diese erst anheben. Ältere Builder lehnen `kinds` und die Objektposition ab.

## Noch nicht möglich

- Die Objektposition lässt sich nur bei neuen und bei veröffentlichten Fotos setzen, nicht bei eingereichten, die noch auf Freigabe warten.
- Die Fotoseite des Verzeichnisses zeigt auf ihrer kleinen Karte nur den Aufnahmeort, nicht das Objekt.
- Anzeigenamen gibt es in einer Sprache.
