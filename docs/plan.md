# Objektfotos: Projektplan

Stand: 07.12.2026. Entstanden als Planung im Projekt [OpenFireMap](https://github.com/FrnkMrz/OpenFireMapV2).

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
 Feuerwehr                                           Einsatzkraft vor Ort
 ──────────────────────────────────────────────      ────────────────────────────────────────────
 Hydrantenjäger-App oder Webseite (im Browser)       OpenFireMap
   └─ Art, Foto mit GPS, schwärzen,                  ├─ Tipp auf Hydrant  → Position des Hydranten
      EXIF bis auf GPS/Datum entfernen               │  oder „Fotos hier“ → eigene GPS-Position
 Pull Request ins private Quell-Repo                 ├─ Zellen im 100-m-Umkreis laden
   └─ Check + Freigabe durch 2. Person               └─ Fotos derselben Art, nach Abstand,
 GitHub Action baut Manifest und Zellen                 das nächste zuerst
   └─ öffentliches Repo der Wehr (Pages)         ──▶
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

## 4. Fotos aufnehmen, schwärzen, einreichen, prüfen

Aufnehmen, Speichern und Anzeigen sind getrennte Rollen. Egal auf welchem Weg ein Foto entsteht, am Ende liegt es im selben Verzeichnis der Wehr.

### 4.1 Gemeinsamer Bearbeitungsschritt

Alle Wege nutzen denselben Kern (`packages/core`, später ein Schwärz-Modul `packages/redact`), damit die Regeln überall gleich sind:

1. **Art wählen:** Hydrant, Defibrillator, Feuerwache.
2. **GPS-Pflicht:** Ohne GPS-Position kein Speichern. Fehlt sie im Foto, wird die Geräteposition beim Aufnehmen übernommen (mit Genauigkeit). Bei mehr als 20 m Ungenauigkeit Hinweis „GPS ungenau, kurz warten“.
3. **Tipp für gute Fotos:** 3 bis 8 m vom Objekt entfernt stehen, Objekt und Umgebung (Laterne, Bordstein, Baum, Schild) im Bild.
4. **Schwärzen:**
   - Automatische Vorschläge auf dem Gerät: Gesichter, Personen, Kfz-Kennzeichen. Dieselben offenen Modelle wie in der Inhaltsprüfung (4.6), im Browser. Gefundene Stellen sind vorausgewählt. Hausnummern und anderer Text vorerst nicht (4.6.4).
   - Manuell mit dem Finger oder der Maus ergänzen oder einen Vorschlag abwählen (z. B. das Hydrantenschild, das lesbar bleiben soll).
   - Deckend (Pixel überschrieben, keine Unschärfe), damit es nicht umkehrbar ist.
5. **Metadaten:** Neu kodieren. Danach enthält das Bild nur noch **GPS-Breite, -Länge, -Genauigkeit, Blickrichtung** (falls vorhanden) und das **Aufnahmedatum**. Kameramodell, Seriennummer, Uhrzeit, Software und das eingebettete EXIF-Vorschaubild fallen weg.
6. **Checkliste:** keine erkennbare Person, kein lesbares Kennzeichen, keine lesbare Hausnummer oder Name, Objekt zu sehen. Ohne alle Haken kein Speichern.
7. **Ergebnis:** ein sauberes JPEG, das die Builder-Prüfung besteht.

Die Verarbeitung passiert **immer auf dem Gerät**. Ein ungeschwärztes Foto verlässt nie das Handy oder den Rechner.

### 4.2 Wege zum sauberen Foto

**a) Hydrantenjäger-App (Haupt-Weg vor Ort).** Die App ist eine Web-App (Vite/PWA) und bindet den Kern direkt ein. Im App-Ablauf: Foto aufnehmen, schwärzen, Checkliste, dann einreichen (4.3). Damit entfällt ein eigenes Aufnahme-Werkzeug `apps/capture` im Projekt.

**b) Webseite „Foto bearbeiten und einreichen“ (`site/upload`, auf GitHub Pages unter `/upload/`).** Für Fotos, die schon auf dem Rechner oder Handy liegen. Für die Nutzerin sieht es aus wie ein Upload, die Verarbeitung läuft aber im Browser, es gibt keinen Server. Mehrere Fotos nacheinander, Art je Foto.

**c) Andere Apps** können den Kern ebenso einbinden. Maßgeblich ist nur, dass das Ergebnis die Builder-Prüfung besteht.

Bewusst **nicht** vorgesehen: ein Server, der Rohfotos annimmt und dort schwärzt. Er bekäme ungeschwärzte Fotos mit Gesichtern und Hausnummern, und wer ihn betreibt, wäre dafür datenschutzrechtlich verantwortlich.

### 4.3 Einreichen

| Weg | Wer | Wie |
|---|---|---|
| **Direkt mit Anmeldung** | Mitglieder mit GitHub-Konto in der Organisation der Wehr | App oder Webseite legen das Foto als **Pull Request** im privaten Quell-Repo an (GitHub-Anmeldung im Browser, Zugriff nur auf dieses Repo) |
| **Ohne Konto** | alle anderen | sauberes JPEG speichern und auf dem üblichen Weg der Wehr (Messenger, Mail) an eine prüfende Person schicken, die es per Pull Request einstellt |
| **Eigener Webspace** (Weg B in 5.1) | wer kein GitHub nutzt | Fotos in einem Ordner sammeln, dann Builder-Webseite (5.3) |

Zu klären bei der Umsetzung: Die GitHub-Anmeldung aus einer reinen Browser-Seite braucht entweder einen fein eingeschränkten Zugangsschlüssel, den die Person selbst einmal anlegt, oder einen kleinen Anmeldedienst (GitHub App mit Token-Tausch). Das Zweite wäre doch ein Dienst, den jemand betreibt; darum zuerst den ersten Weg.

### 4.4 Prüfen (Vier Augen)

Veröffentlicht wird nur, was **eine zweite Person** freigegeben hat. Beim GitHub-Weg übernimmt das GitHub selbst:

- Jedes neue Foto kommt als Pull Request ins **private** Quell-Repo.
- Im kostenlosen GitHub-Plan lässt sich eine Pflicht-Freigabe für **private** Repos nicht einstellen (geprüft am 06.12.2026 bei `ff-rollhofen/fotos-quelle`: „Upgrade to GitHub Pro“). Darum sichert die **Veröffentlichung** das Vier-Augen-Prinzip selbst ab (4.4.1). Mit einem Bezahl- oder Gemeinnützigen-Plan kommt die Regel zusätzlich im Repo dazu.
- Die Prüferin sieht das Bild im Pull Request in voller Größe und kann zoomen.
- Ein automatischer Check im Pull Request führt den Builder aus: Metadaten, GPS, Bildgröße, später auch die Inhaltsprüfung (4.6). Rot heißt: nicht freigeben.
- Merge = Freigabe. Danach baut und veröffentlicht die Action automatisch (5.2).

#### 4.4.1 Freigabe-Prüfung bei der Veröffentlichung

Die Veröffentlichungs-Action im Quell-Repo veröffentlicht nur Fotos, deren Freigabe sie selbst nachweisen kann:

1. Für jedes Foto in `photos/` sucht sie über die GitHub-Schnittstelle den gemergten Pull Request, mit dem die Datei in genau diesem Stand (gleicher Inhalt) hinzugekommen ist.
2. Freigegeben ist ein Foto nur, wenn dieser Pull Request eine **Freigabe (Approve) von einer anderen Person als der einreichenden** hat, abgegeben **nach** dem letzten Commit im Pull Request.
3. Fotos ohne solchen Nachweis (direkt auf `main` gepusht, selbst gemergt, nachträglich geändert) werden **nicht** veröffentlicht. Seit 09.12.2026 lässt die Action sie aus und veröffentlicht alle übrigen: Ein einzelnes Foto hält die anderen nicht mehr auf. Ausgelassene Fotos stehen als Warnung an der Datei im Protokoll und mit Grund in der Zusammenfassung des Laufs (Abschnitt „Nicht veröffentlicht“); der Lauf bleibt grün. Da das Verzeichnis jedes Mal neu gebaut wird, fällt ein früher veröffentlichtes Foto dabei heraus. Abbruch ohne Änderung am öffentlichen Repo nur noch, wenn **kein** Foto eine Freigabe hat (Verdacht auf kaputtes `reviewers.json`), bei Fehlern der GitHub-Schnittstelle und bei Fehlern, die nicht an einem einzelnen Foto hängen oder vor der Inhaltsprüfung liegen (Quellordner unsauber, Metadaten-Regeln des Builders). Ablauf in `packages/publish/run.js`.
4. Wer prüfen darf, steht in einer Liste im Quell-Repo (`reviewers.json`, GitHub-Namen). Freigaben von anderen zählen nicht.
   - **Befristete Ausnahme Selbstfreigabe** (`selfApproval` in `reviewers.json`): Dort genannte Personen dürfen eigene Fotos ohne zweite Person freigeben. Als Nachweis gilt dann: Pull Request von dieser Person eingereicht **und** von ihr gemergt. GitHub erlaubt kein Approve des eigenen Pull Requests, darum zählt hier der Merge. Die Action vermerkt jede Selbstfreigabe im Protokoll. Für die Pilotwehr `ff-rollhofen` gilt das seit 06.12.2026 bis auf Weiteres nur für den Admin (`FrnkMrz`), solange es noch keine zweite prüfende Person gibt. Die Ausnahme endet mit `until` (letzter gültiger Tag); früher selbst freigegebene Fotos bleiben gültig.
   - **Zeitliche Gültigkeit (seit 07.12.2026):** Einträge in `reviewers` und `selfApproval` können `since`/`until` (JJJJ-MM-TT, UTC, Tage eingeschlossen) tragen. Maßgeblich ist der Zeitpunkt der Bewertung (`submitted_at`) bzw. bei Selbstfreigabe der Merge (`merged_at`), nicht der Tag des Laufs. Einträge werden beendet, nie gelöscht, sonst lehnt der nächste Lauf alle damit freigegebenen Fotos rückwirkend ab.
   - **API-Abfragen:** Die Fakten gemergter Pull Requests (Autor, Merge, Bewertungen) liegen in einem Cache (`--approval-cache`, im Workflow über `actions/cache`, nur von Läufen auf `main` geschrieben). Fehlende Commits sucht die Action erst in der seitenweise geladenen Liste geschlossener Pull Requests (Kopf- und Squash-Commit), dann einzeln; `merged_by` lädt sie nur für Selbstfreigaben nach. Ein Lauf ohne neue Fotos stellt keine Abfrage. Der Cache enthält nur GitHub-Fakten; die Regeln aus `reviewers.json` laufen bei jedem Lauf neu. Wer den Cache fälschen könnte, könnte auch die Workflows auf `main` ändern.
5. Das Ergebnis jedes Laufs (welches Foto, welcher Pull Request, wer freigegeben hat) steht nur im Protokoll der Action, nicht öffentlich.

Damit kann ein Foto zwar ungeprüft ins private Repo gelangen, aber nie öffentlich werden.

Ein eigenes Prüf-Werkzeug (`apps/review`) ist damit zunächst nicht nötig. Später kann eine Prüfseite die Fotos zusätzlich auf einer Karte zeigen und die Erkennung noch einmal laufen lassen.

Geprüft wird: Ist noch eine Ziffernfolge, ein Kennzeichen oder ein Gesicht lesbar? Liegt die Fotoposition plausibel beim Objekt?

### 4.5 Urheber, Lizenz, Löschen

- Als Urheber erscheint die **veröffentlichende Stelle**, nicht die Person. Empfohlene Lizenz: CC0.
- Beim Einreichen bestätigt die Person auf der Bearbeiten-Seite, das Foto selbst aufgenommen zu haben und es unter der Lizenz des Verzeichnisses freizugeben (Pflicht-Haken, nie vorausgefüllt; Vermerk mit Lizenz aus `publisher.json` im Pull Request).
- Ungeschwärzte Altstände bleiben in der Geschichte des privaten Quell-Repos; Vorbeugung und Notfall-Bereinigung (inkl. Folgen für die Freigabe-Prüfung) in der Anleitung, Abschnitt „Ungeschwärzte Altstände im Quell-Repo“.
- Löschen: Foto im Quell-Repo entfernen (Pull Request, Freigabe). Die öffentliche Ausgabe wird bei jedem Lauf **ohne Geschichte** neu aufgebaut, das Foto ist danach auch dort weg. Im privaten Quell-Repo bleibt es in der Geschichte, die nur die Wehr sieht.
- „Foto melden“ im Fotodialog öffnet eine Mail an die Kontaktadresse aus dem Manifest (mit Foto-ID, ohne Standort der meldenden Person).

### 4.6 Automatische Inhaltsprüfung

Ziel: Anzügliche Bilder, Gesichter, erkennbare Personen und lesbare Kennzeichen kommen nie ins öffentliche Verzeichnis, auch wenn eine Prüferin etwas übersieht. Die Automatik ergänzt die zweite Person, sie ersetzt sie nicht.

Grundsätze:
- **Nur offene, frei lizenzierte Modelle** aus öffentlichen Repos, keine eigene KI und kein Bezahldienst (Google Vision, AWS Rekognition, Sightengine usw.: nicht offen, Fotos gingen an einen weiteren Anbieter).
- **Kein eigener Server.** Die Prüfung läuft im Browser (Vorschläge) und in GitHub Actions des Quell-Repos (Sperre). Das Foto liegt dort ohnehin, es geht an niemanden zusätzlich.
- Modelldateien mit fester Version und Prüfsumme (SHA-256), im Actions-Cache gehalten. Ein geändertes Modell ist eine bewusste Änderung per Pull Request.

#### 4.6.1 Was geprüft wird

| Prüfung | Modell (seit 07.12.2026 in `packages/scan/models.js`, feste Version und Prüfsumme) | Lizenz | Folge |
|---|---|---|---|
| Anzüglich | [Falconsai/nsfw_image_detection](https://huggingface.co/Falconsai/nsfw_image_detection) als ONNX (int8, [onnx-community](https://huggingface.co/onnx-community/nsfw_image_detection-ONNX)) | Apache 2.0 | **Sperre** ab 50 %, keine Ausnahme |
| Gesichter | [YuNet](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) (OpenCV Zoo, 2023mar) | MIT | **Sperre** ab 70 % und 40 px Höhe; kleinere nur Hinweis (darunter ist niemand erkennbar, und Hydrantenkappen mit zwei Löchern sehen aus wie Gesichter) |
| Personen | [YOLOX-S](https://github.com/Megvii-BaseDetection/YOLOX) (COCO, Klasse „person“) | Apache 2.0 | **Sperre** ab 50 % und 15 % der Bildhöhe, darunter Hinweis |
| Kennzeichen | Kennzeichen-Detektor aus [open-image-models](https://github.com/ankandrew/open-image-models) (YOLOv9-t 640, ONNX) | MIT (Repo; die Gewichte liegen im Release des Repos ohne eigene Lizenzangabe) | **Sperre** ab 50 % |
| Autos | YOLOX-S (Klasse „car“) | Apache 2.0 | kein Befund: Autos sind auf Straßenfotos normal, entscheidend ist das Kennzeichen |

Alle Modelle sind ONNX-Dateien: In GitHub Actions laufen sie mit `onnxruntime-node`, im Browser (Stufe 2) später mit `onnxruntime-web`, also dieselben Dateien und dieselbe Auswertung (`packages/scan/decode.js` ist ohne Abhängigkeiten). Gesichter und Kennzeichen werden zusätzlich in vier überlappenden Ausschnitten gesucht, damit kleine Stellen im Hintergrund nicht untergehen; Treffer an Schnittkanten der Ausschnitte zählen nicht.

Geschwärzte Stellen sind schwarze Flächen, dort findet die Erkennung nichts mehr. Ein sauber geschwärztes Foto besteht die Prüfung also.

Schwellenwerte (`packages/scan/rules.js`) sind an den 18 Pilotfotos aus Rollhofen eingestellt (keine Sperre, 3 Hinweise auf Hydrantenkappen) und an Beispielbildern mit Gesichtern, Personen und Kennzeichen (alle gesperrt, nach Schwärzen nicht mehr).

#### 4.6.2 Zwei Stufen

1. **Sperre in GitHub Actions** (zuerst bauen):
   - Der Check im Pull Request läuft die Modelle über jedes neue Foto und zeigt die Befunde mit Bildausschnitt im Check-Protokoll. Rot heißt: nicht freigeben.
   - Ergebnisse je Fotoinhalt liegen in einem Scan-Cache (`--scan-cache`, Schlüssel = SHA-256 des Fotos + Prüfsummen der Modelle + Schwellen aus `rules.js` + `SCAN_VERSION` in `packages/scan/cache.js`). Unveränderte Fotos laufen nicht erneut durch die Modelle, die Modelle werden dann gar nicht geladen. Wer `scan.js`/`decode.js` ändert, erhöht `SCAN_VERSION`. Der Check läuft nur noch im Pull Request (nicht zusätzlich auf `main`), die Veröffentlichung prüft ohnehin alles.
   - Im kostenlosen GitHub-Plan lassen sich Pflicht-Checks für private Repos nicht erzwingen (wie die Pflicht-Freigabe, 4.4). Darum läuft dieselbe Prüfung **noch einmal in der Veröffentlichungs-Action** (4.4.1). Ein gesperrtes Foto wird nicht veröffentlicht (bzw. fällt aus dem öffentlichen Verzeichnis), die übrigen schon (seit 09.12.2026; vorher brach der ganze Lauf ab). Datei und Befund stehen als Warnung im Protokoll und in der Zusammenfassung, der Lauf bleibt grün. Fotos ohne Freigabe prüft die Action gar nicht erst, sie fehlen ohnehin.
2. **Vorschläge im Browser** (Upload-Seite seit 09.12.2026; Modelldateien unter `<pages>/models/`, geladen mit Prüfsumme und im Cache Storage des Browsers gehalten): Upload-Seite und Hydrantenjäger laufen dieselben Modelle auf dem Gerät. Gefundene Gesichter, Personen und Kennzeichen sind als Schwärz-Rechtecke vorausgewählt, ein anzügliches Bild lässt sich nicht übernehmen. Das spart Arbeit und erspart Ablehnungen, ist aber keine Sicherung: Wer will, kann den eigenen Browser umgehen. Die Sperre ist Stufe 1.

#### 4.6.3 Fehlalarme

Ein Modell kann etwas für ein Gesicht halten, das keins ist (Plakat, Statue, Muster). Ausnahme nur so:
- Eine Person aus `reviewers.json`, nicht die einreichende, gibt im Pull Request eine Bewertung mit dem Text **„Erkennung geprüft“** ab, für den letzten Stand (bei befristeter Selbstfreigabe darf das die einreichende Person selbst).
- Die Veröffentlichungs-Action prüft diesen Nachweis wie die Freigabe in 4.4.1 und vermerkt jede Ausnahme im Protokoll.
- **Anzügliche Bilder sind von der Ausnahme ausgenommen.** Ein Fehlalarm dort wird durch ein neues Foto gelöst.

#### 4.6.4 Bewusst noch nicht

- **Hausnummern und anderer Text:** Jedes Hydrantenschild enthält Ziffern, eine Regel „kein Text im Bild“ würde fast jedes Foto sperren. Bleibt vorerst bei Checkliste und zweiter Person; später höchstens ein Hinweis „Text gefunden“.
- Erkennung von Namen, Klingelschildern, Fensterblicken: nicht verlässlich automatisierbar, Sache der Prüferin.

## 5. Verzeichnisformat

```
<basis-url>/
  manifest.json
  z18/<x>/<y>/index.json
  z18/<x>/<y>/<foto-id>.thumb.webp
  z18/<x>/<y>/<foto-id>.jpg
  index.html                       Startseite für Menschen (nur bei der Veröffentlichung aus dem Quell-Repo)
```

Die Startseite (`packages/publish/index-page.js`) zeigt Herausgeber, Stand, Lizenz, Kontakt und alle Fotos als Vorschaubilder mit Link zur Karte. Sie ist kein Teil des Formats: Programme lesen nur `manifest.json` und die Zellen.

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

## 6. Wo die Fotos liegen und wer das Manifest baut

Ein Verzeichnis ist nur ein **Ordner mit Dateien auf einem Webserver**. Das Manifest schreibt **niemand von Hand**: Der Builder nimmt einen Ordner mit Fotos und erzeugt Manifest, Zellen und Vorschaubilder. Vorher prüft er jedes Foto.

### 6.1 Weg A: GitHub (Empfehlung, kostenlos)

**Konten:**
- **Eine GitHub-Organisation der Wehr** (kostenlos), z. B. `ff-musterdorf`. So hängt nichts am Privatkonto einer einzelnen Person.
- **Persönliche GitHub-Konten** (kostenlos) für alle, die prüfen und freigeben, mindestens zwei. Wer nur fotografiert, braucht keins (4.3).

**Zwei Repositories in der Organisation** (aus der Vorlage erstellt):
- `fotos-quelle` (**privat**): `publisher.json` und `photos/<art>/*.jpg`. Nur die Wehr sieht es. Muss privat sein, damit abgelehnte oder ungeprüfte Fotos nie öffentlich in einer Git-Geschichte stehen.
- `fotos` (**öffentlich**): nur das fertige Verzeichnis, über GitHub Pages erreichbar, z. B. `https://ff-musterdorf.github.io/fotos/`.

Warum zwei: GitHub Pages direkt aus einem privaten Repo ist kostenpflichtig. Darum baut die Action im privaten Repo und schreibt das Ergebnis als einzelnen Commit ohne Geschichte (Force-Push) ins öffentliche Repo. Dafür wird einmal ein Schlüssel hinterlegt (Deploy-Key mit Schreibrecht nur auf `fotos`). Die Vorlage bringt eine Anleitung dafür mit. (Gemeinnützige Organisationen bekommen bei GitHub teils kostenlose Bezahlpläne; dann ginge es auch mit einem Repo und die Pflicht-Freigabe ließe sich zusätzlich im Repo einstellen. Prüfen.)

### 6.2 Ablauf bei Weg A

1. Foto wird eingereicht (Pull Request im Quell-Repo, 4.3).
2. Der automatische Check prüft das Foto.
3. Zweite Person gibt frei (Merge).
4. Die Action baut das Verzeichnis (Manifest automatisch) und veröffentlicht es ins öffentliche Repo.
5. Wenige Minuten später sehen OpenFireMap und andere Apps das Foto.

### 6.3 Weg B: eigener Webspace (Gemeinde-Server, Strato, IONOS …)

- **Konto:** der vorhandene Webspace mit FTP-Zugang. Kein GitHub nötig.
- Die Fotos liegen in einem Ordner auf dem eigenen Rechner (`photos/<art>/…`).
- **Builder-Webseite** (`apps/builder`, auf GitHub Pages): Ordner auswählen, „Verzeichnis bauen“, die Seite prüft alle Fotos, baut Manifest, Zellen und Vorschaubilder **im Browser** und liefert eine ZIP-Datei. Diese entpackt man per FTP auf den Webspace. Keine Kommandozeile, kein Node.
- Alternativ für Technikaffine: `npx`/`node packages/builder/cli.js` auf dem eigenen Rechner.
- Der Webserver muss Abrufe von fremden Seiten erlauben (CORS-Header, eine Zeile in `.htaccess`). Die Anleitung enthält die Zeile.
- Vier Augen nur als Absprache, technisch nicht erzwungen.
- Löschen: Foto aus dem Ordner nehmen, neu bauen, neu hochladen (alten Inhalt vorher löschen).

### 6.4 Weg C: Cloud-Speicher

Cloudflare R2, Amazon S3 o. Ä. gehen ebenso (Konto beim Anbieter, CORS einstellen, Builder-Ergebnis hochladen), sind für Feuerwehren aber unnötig kompliziert. Nextcloud-Freigaben eignen sich schlecht, weil sie keine festen Ordner-Adressen liefern.

### 6.5 Registry

Damit Apps ein Verzeichnis finden, wird es einmal in `registry/publishers.json` im Projekt eingetragen (Name, Adresse, optional Gebiet), per Issue oder Pull Request. Geprüft wird einmal je Wehr (Adresse erreichbar, Manifest gültig, Kontakt plausibel), nicht je Foto.

**Gebiet und Überschneidungen** (Entscheidung 07.12.2026):

- Das Gebiet (`bbox`) im Register ist nur ein Vorfilter, keine Zuständigkeit. Jede Wehr darf überall fotografieren; Gebiete dürfen sich überschneiden.
- Es ist freiwillig. Fehlt es, lädt der Reader das Manifest des Verzeichnisses einmal je Sitzung, egal wo die Karte steht (wenige KB); das tatsächliche Gebiet steht im Manifest und wächst bei jeder Veröffentlichung von selbst mit. Ein festes Gebiet lohnt erst bei sehr vielen Verzeichnissen.
- Übergang: Ältere Reader (z. B. die Kopie in OpenFireMap bis zu ihrer Aktualisierung) verlangen das Gebiet. Darum steht bei Rollhofen vorerst `[-180, -90, 180, 90]` (= überall), das wirkt in alten und neuen Readern gleich. OpenFireMap nutzt den neuen Reader seit 07.12.2026 (OpenFireMapV2 #319: Fotodialog neueste zuerst, höchstens 6; Foto-Links ohne Grenze); das Gebiet „überall“ bleibt, bis andere Apps nachgezogen haben.
- Mehrere Verzeichnisse am selben Objekt: Der Reader legt die Fotos zusammen, jedes mit Herausgeber, Lizenz und Kontakt; Meldungen gehen an die jeweilige Wehr. `MAX_PHOTOS_PER_OBJECT` (3, Wachen 5) gilt je Verzeichnis. Apps zeigen über alle Verzeichnisse höchstens `MAX_PHOTOS_SHOWN` (6), neueste zuerst (`photosNear({ order: 'newest', limit })`). Doppelte Fotos verschiedener Wehren werden nicht erkannt, erst bei Bedarf.

### 6.6 Grenzen

| Hosting | Grenze |
|---|---|
| GitHub Pages | 1 GB je Seite, etwa 3.500 Fotos in voller Größe; danach Verzeichnis auf mehrere Repos/Gebiete teilen |
| Codeberg Pages | wie GitHub, etwas mehr Handarbeit (europäischer gemeinnütziger Anbieter) |
| Webspace | je nach Tarif |

## 7. Das neue GitHub-Projekt

Arbeitsname **`open-object-photos`**. Öffentlich, Code MIT, Formatbeschreibung CC0. Enthält **keine Fotos**.

```
open-object-photos/
  README.md                 Idee, Ablauf, Einbindung (DE/EN)
  docs/
    format.md               Verzeichnisformat, JSON-Schema
    bildregeln.md           Wie fotografieren, was geschwärzt wird
    datenschutz.md          Datenflüsse, Löschung, Mustertext für Wehren und Apps
    anleitung-wehr.md       Einrichten (Weg A und B), Fotografieren, Prüfen
  packages/core/            Zellen, Geometrie, EXIF prüfen und schreiben (Browser und Node)
  packages/redact/          Schwärzen und Neukodieren im Browser, von App und Webseite genutzt
  packages/reader/          JS-Bibliothek für Apps
  packages/builder/         freigegebene JPEGs → Verzeichnis, prüft EXIF auf Reste
  apps/upload/              Webseite: Fotos bearbeiten, schwärzen, einreichen
  apps/builder/             Webseite: Ordner → fertiges Verzeichnis als ZIP (Weg B)
  template/                 Vorlage für Wehren: Quell-Repo mit Prüf-Check und Veröffentlichung ins öffentliche Repo
  registry/publishers.json  bekannte Verzeichnisse (URL, bbox, Kontakt), per PR erweiterbar
```

Die Aufnahme vor Ort übernimmt die **Hydrantenjäger-App** (eigenes Repo); sie bindet `packages/core` und `packages/redact` ein.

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

**Öffnung für andere Themen (seit 26.12.2026):** Schritt 1 (Kern: freie Arten, Objektposition, [Anleitung](eigene-anwendungen.md)) und Schritt 2 (Upload-Seite und „Meine Fotos“ mit den Arten des Herausgebers und Setzen der Objektposition, freigeschaltet durch `kinds` in `publisher.json`) sind gebaut, ebenso Schritt 3 ([Beispielseite](https://frnkmrz.github.io/open-object-photos/example/) ohne Feuerwehrbezug als Kopiervorlage, `site/example/`).

| Phase | Inhalt | Ergebnis |
|---|---|---|
| 0 | Entscheidungen (Abschnitt 10), Pilotwehr und Pilotgebiet | Pilotwehr `ff-rollhofen`, Lizenz CC0; Rest siehe Abschnitt 10 |
| 1 | Repo, Format und Schema, Reader mit Tests, Builder mit EXIF-Prüfung, Vorlage-Entwurf, Testverzeichnis | erledigt (PR #1) |
| 2 | `packages/redact`: GPS-Pflicht, manuelles Schwärzen, Neukodieren, Checkliste; Webseite `site/upload` (veröffentlicht unter `/upload/`) mit Speichern des sauberen JPEGs | erledigt: Fotos lassen sich sauber erzeugen, ohne Konto |
| 3a | Vorlage fertig: privates Quell-Repo mit Prüf-Check im Pull Request, Veröffentlichung ohne Geschichte ins öffentliche Repo **nur mit nachgewiesener Freigabe durch eine zweite Person** (4.4.1, `packages/publish/`), Löschtest; Bearbeiten-Seite liest iPhone-Fotos (HEIC) | erledigt 06.12.2026: Weg A läuft für `ff-rollhofen` (https://ff-rollhofen.github.io/fotos/), doppelte Fotos werden beim Veröffentlichen übersprungen |
| 3b | Einreichen aus `site/upload/` mit einem Knopf: Zugangsschlüssel (Fine-grained-Token, nur Quell-Repo, einmal je Gerät eingetragen), Fotos als Pull Request; Sammlung mehrerer Fotos, doppelte aussortiert, Wiederholung bei vorübergehender Ablehnung, fertige Fotos im Browser gesichert; Notweg ohne Token über GitHubs Upload-Seite; Anleitung `docs/anleitung.md`. Die Seite ist für den Rechner gedacht, am iPhone übernimmt das Phase 4 | erledigt 07.12.2026: Fotos aus Rollhofen eingereicht und veröffentlicht |
| 4 | Hydrantenjäger-App: Aufnahme, Schwärzen und Einreichen mit denselben Modulen | Aufnahme direkt vor Ort |
| 5 | OpenFireMap-Einbindung hinter Schalter, Datenschutzerklärung | Stufe 1 erledigt 07.12.2026 (OpenFireMap #314, #315): Schalter „Objektfotos“ (Standard aus), Knopf im Popup, Datenschutzerklärung. Offen: Tippen am iPhone bestätigen, Suchradius im Pilot prüfen, „Fotos hier“, Gebiet speichern, Hilfe-Seite |
| 6 | Builder-Webseite `apps/builder` (Weg B), Anleitung für Webspace | Wehren ohne GitHub können mitmachen |
| 7a | Inhaltsprüfung als Sperre (4.6): Modelle auswählen und Lizenzen prüfen, Check im Pull Request und erneut in der Veröffentlichung, Fehlalarm-Freigabe, Schwellen an Pilotfotos einstellen | gebaut 07.12.2026 (`packages/scan/`): anzügliche Bilder, Gesichter, Personen und Kennzeichen werden nicht veröffentlicht. Offen: echtes anzügliches Testbild (bewusst nicht beschafft), Kennzeichen-Gewichte-Lizenz beim Autor bestätigen |
| 7b | Dieselben Modelle im Browser (Upload-Seite, Hydrantenjäger): Schwärz-Vorschläge, anzügliche Bilder nicht übernehmbar | Upload-Seite gebaut 09.12.2026: Prüfung startet gleich nach der Auswahl im Hintergrund (Worker, onnxruntime-web), gleicher Ablauf wie der Check (`packages/scan/pipeline.js`), Funde vorausgewählt, Nachfrage bei ungeschwärzten Funden, zu früh übernommene Fotos werden zurückgestellt. Modelle liegen auf GitHub Pages (`/models/`, Prüfsumme). Offen: Hydrantenjäger |
| 8 | Wintertest, Anleitung für Wehren, Registry öffnen, Gebiet speichern, Hydrantenblatt, optional Prüfseite mit Karte | andere Wehren machen mit |

## 10. Offene Entscheidungen

1. **Name und Ort** des Projekts: `open-object-photos` unter `FrnkMrz` oder eigene GitHub-Organisation.
2. **Suchradius** für Treffer: Start 30 m, im Pilot prüfen.
3. **Abrufradius:** 100 m wie vorgegeben, oder 50 m (Zellen der Stufe 19).
4. **Aufnahmedatum:** Tag oder nur Monat behalten.
5. **Lizenz-Empfehlung** für Wehren: CC0 oder CC BY (nur Stelle als Urheber).
6. **Pilotwehr und Pilotgebiet.**
7. **Rechtlicher Blick** auf Mustertext und Bildregeln vor dem öffentlichen Einschalten.
8. **GitHub-Anmeldung aus App und Webseite:** selbst angelegter, eingeschränkter Zugangsschlüssel (kein Dienst nötig) oder GitHub App mit kleinem Anmeldedienst (bequemer, aber ein Dienst, den jemand betreibt).
9. **Gemeinnützigen GitHub-Plan** für Wehren prüfen (dann ginge es mit einem Repo statt zwei).
10. **Inhaltsprüfung (4.6):** Lizenz der Kennzeichen-Gewichte beim Autor bestätigen lassen; Schwellen nach mehr Pilotfotos nachstellen.

## 11. Risiken

| Risiko | Gegenmaßnahme |
|---|---|
| Hausnummer oder Kennzeichen rutscht durch | Kennzeichen: automatische Sperre (4.6); beide: Vorschläge, deckendes Schwärzen, Checkliste, zweite Person mit Zoom, Meldeweg, Löschen ohne Geschichte |
| Jemand reicht anzügliche Bilder oder Fotos mit Gesichtern ein | Einreichen nur mit Token der Wehr, automatische Sperre im Check und in der Veröffentlichung (4.6), zweite Person, keine Ausnahme bei anzüglichen Bildern |
| Erkennung irrt (Fehlalarm oder Übersehen) | Fehlalarm: Freigabe durch Prüferin mit Protokoll; Übersehen: zweite Person bleibt Pflicht, Schwellen im Pilot einstellen |
| Ungeschwärztes EXIF-Vorschaubild | Neukodierung im Browser, Builder bricht bei EXIF-Resten ab |
| GPS ungenau (Häuserschlucht, Wald) | Genauigkeit im Foto gespeichert und angezeigt, Hinweis beim Aufnehmen, Treffer nach Abstand sortiert |
| Zwei Hydranten dicht beieinander | alle Fotos im Umkreis mit Abstand, Richtung und Blickpfeil, das Bild klärt den Rest |
| Zellabruf verrät den ungefähren Ort (etwa 100 m) | nur auf Tipp, Funktion standardmäßig aus, Gebiet vorab speicherbar, offen in der Datenschutzerklärung |
| Wehr pflegt ihr Verzeichnis nicht mehr | `updated` im Manifest, Datum an jedem Foto, Registry markiert verwaiste Verzeichnisse |
| GitHub ändert Bedingungen | reines statisches Verzeichnis, Umzug ohne Änderung der Apps |
