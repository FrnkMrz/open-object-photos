# open-object-photos

Offene Objektfotos für Hydranten, Ansaugpunkte, Zisternen, Defibrillatoren, Feuerwachen und eigene Arten wie Sitzbänke oder Aussichtspunkte, zugeordnet nur über die GPS-Position.

> **Status: Phase 3.** Format, Builder, Reader, die Seite zum Schwärzen (auch iPhone-Fotos im HEIC-Format), Einreichen über GitHubs Upload-Seite und die Veröffentlichung mit Freigabe-Prüfung laufen. Pilotbetrieb mit `ff-rollhofen`. Anleitung für Wehren: [docs/anleitung.md](docs/anleitung.md).
> Plan: [docs/plan.md](docs/plan.md) · Format: [docs/format.md](docs/format.md) · Demo mit Testdaten: <https://frnkmrz.github.io/open-object-photos/>

## Entwicklung

```bash
npm install
npm test                  # Vitest
npm run make:test-photos  # synthetische Testfotos neu erzeugen
npm run make:example-photos  # Bilder der Beispielseite neu zeichnen
npm run build:site        # Demo-Seite, Reader, Schemas, Registry und Testverzeichnis nach dist/site
```

## Worum es geht

Vor Ort liegt Schnee oder Laub, der Unterflurhydrant ist nicht zu sehen. Eine Karten-App wie [OpenFireMap](https://openfiremap.org) zeigt das Foto, das jemand genau an dieser Stelle aufgenommen hat: Schild, Bordstein, Umgebung. Gibt es dort kein Foto, passiert nichts.

Dasselbe geht mit jedem Foto, das an einen Ort gehört. Herausgeber legen dafür eigene Arten fest, jede Anwendung wählt, welche sie zeigt: **[Eigene Arten und eigene Anwendungen](docs/eigene-anwendungen.md)**. Zum Ausprobieren und Kopieren: [Spazierweg mit Fotos](https://frnkmrz.github.io/open-object-photos/example/).

## Grundsätze

- **Zuordnung nur über Positionen.** Das Foto trägt seine GPS-Position, die App kennt die eigene Position oder die des angetippten Hydranten. Keine Tags in OpenStreetMap, keine Objekt-IDs.
- **Kein zentrales Hosting.** Feuerwehren, Gemeinden oder Vereine veröffentlichen ihre Fotos selbst als statisches Verzeichnis, z. B. kostenlos auf GitHub Pages. Apps lesen nur.
- **Abruf nur in der Nähe.** Fotos liegen in festen Zellen von etwa 100 × 100 m. Die genaue Position der Nutzerin oder des Nutzers wird nie übertragen.
- **Datenschutz im Foto.** Hausnummern, Kfz-Kennzeichen, Namensschilder und Gesichter werden geschwärzt. Kameradaten, Seriennummer und Uhrzeit werden entfernt, die GPS-Position bleibt.
- **Vier Augen.** Ein Foto wird erst veröffentlicht, wenn eine zweite Person es geprüft hat. Löschen entfernt es auch aus der veröffentlichten Geschichte.

## Bausteine

| Baustein | Zweck | Stand |
|---|---|---|
| `packages/core/` | Zellen, Geometrie, EXIF lesen/prüfen/schreiben | Phase 1 ✓ |
| `packages/builder/` | Erzeugt aus freigegebenen Fotos das statische Verzeichnis (Manifest, Zellen, Vorschauen) | Phase 1 ✓ |
| `packages/reader/` | JS-Bibliothek für Apps: Fotos in der Nähe einer Position finden | Phase 1 ✓ |
| `schema/`, `registry/` | JSON-Schemas, Liste bekannter Verzeichnisse | Phase 1 ✓ |
| `template/` | Vorlage-Repository für Feuerwehren | Entwurf |
| `site/example/` | Beispielseite ohne Feuerwehrbezug, zugleich Kopiervorlage | ✓ |
| `packages/redact/`, `site/upload/` | Schwärzen und Bereinigen im Browser; Webseite [Foto bearbeiten](https://frnkmrz.github.io/open-object-photos/upload/) (Einreichen per Pull Request folgt in Phase 3) | Phase 2 ✓ |
| `packages/redact/manage.js`, `site/manage/` | Webseite [Meine Fotos](https://frnkmrz.github.io/open-object-photos/manage/): Fotos im Quell-Repo ansehen und per Lösch-Pull-Request löschen | ✓ |
| `packages/publish/`, `template/` | Freigabe-Prüfung über die GitHub-API, Veröffentlichung ohne Geschichte ins öffentliche Repo; Vorlage für das private Quell-Repo | Phase 3a ✓ |
| Einreichen aus der Webseite | Ein Knopf: Pull Request per GitHub-API mit Fine-grained-Token der einreichenden Person (nur Quell-Repo, im Browser gespeichert); Sammlung für viele Fotos; Notweg über GitHubs Upload-Seite; kein Server | Phase 3b ✓ |
| `packages/scan/` | Inhaltsprüfung mit offenen ONNX-Modellen (anzüglich, Gesichter, Personen, Kennzeichen): Sperre im Check des Pull Requests und erneut beim Veröffentlichen, Fehlalarm-Freigabe per Prüfvermerk | Phase 7a ✓ |
| Hydrantenjäger-App | Aufnahme vor Ort mit denselben Modulen (eigenes Repo) | Phase 4 · in Arbeit |
| `apps/builder/` | Webseite: Ordner mit Fotos → fertiges Verzeichnis als ZIP, für eigenen Webspace | Phase 6 |

## English summary

Open photos of fire hydrants, suction points, water tanks, defibrillators and fire stations, matched only by GPS position. Publishers can define their own kinds (benches, viewpoints, …), and a photo can carry the position of the photographed object as well as the camera; see [docs/eigene-anwendungen.md](docs/eigene-anwendungen.md) (German) and the [live example](https://frnkmrz.github.io/open-object-photos/example/). No OpenStreetMap tags, no central hosting: each fire brigade publishes a static photo directory (e.g. on GitHub Pages). Apps fetch only the ~100 m cells around a location; the exact position never leaves the device. House numbers, licence plates, name signs and faces are redacted; camera metadata is stripped, GPS is kept. Every photo is reviewed by a second person before publication. Status: phase 3b (web submission and approval-checked publishing); Hydrantenjäger integration is in progress. See [docs/plan.md](docs/plan.md) and [docs/format.md](docs/format.md) (German).

## Lizenz

Code: [MIT](LICENSE). Die Fotos in den Verzeichnissen der Herausgeber tragen deren eigene Lizenz (empfohlen: CC0).

Mitgeliefert: Die Bearbeiten-Seite enthält [libheif](https://github.com/strukturag/libheif) (über [libheif-js](https://github.com/catdad-experiments/libheif-js), LGPL-3.0) als eigene, unveränderte Datei `packages/redact/vendor/libheif/libheif-bundle.mjs` mit Lizenztext daneben. Sie öffnet HEIC-Fotos in Browsern ohne eigene HEIC-Unterstützung (Chrome, Edge, Firefox) und wird nur dann geladen. Die Datei lässt sich durch einen eigenen Build ersetzen (Version in `package.json`).

### Hydranten Jäger einrichten

Beim Seitenbau erzeugt `scripts/setup-links.mjs` für jedes eindeutig registrierte Quell-Repo außerhalb der Testdaten einen Einrichtungslink und einen QR-Code. Unter **Meine Fotos → Hydranten Jäger per QR-Code einrichten** das Repo aufklappen und den Link oder das PNG teilen. Der Link enthält nur die öffentliche Repo-Kennung. Die App muss den Import über `#setup=owner/repo` unterstützen. Der persönliche GitHub-Zugang bleibt separat.

## Optionale GitHub-Anmeldung

[GitHub App und Cloudflare Worker für den Rollhofener Piloten](worker/README.md)

## Einbindung in eigene Anwendungen

[Eigene Arten festlegen und Fotos anzeigen](docs/eigene-anwendungen.md)

[Lokale AED-Übung, Browser-API und sichere Wiederaufnahme](docs/integration.md) · `npm run build:aed`
