# open-object-photos

Offene Objektfotos für Hydranten, Defibrillatoren und Feuerwachen, zugeordnet nur über die GPS-Position.

> **Status: Planung.** Noch kein lauffähiger Code. Der vollständige Plan steht in [docs/plan.md](docs/plan.md).

## Worum es geht

Vor Ort liegt Schnee oder Laub, der Unterflurhydrant ist nicht zu sehen. Eine Karten-App wie [OpenFireMap](https://openfiremap.org) zeigt das Foto, das jemand genau an dieser Stelle aufgenommen hat: Schild, Bordstein, Umgebung. Gibt es dort kein Foto, passiert nichts.

## Grundsätze

- **Zuordnung nur über Positionen.** Das Foto trägt seine GPS-Position, die App kennt die eigene Position oder die des angetippten Hydranten. Keine Tags in OpenStreetMap, keine Objekt-IDs.
- **Kein zentrales Hosting.** Feuerwehren, Gemeinden oder Vereine veröffentlichen ihre Fotos selbst als statisches Verzeichnis, z. B. kostenlos auf GitHub Pages. Apps lesen nur.
- **Abruf nur in der Nähe.** Fotos liegen in festen Zellen von etwa 100 × 100 m. Die genaue Position der Nutzerin oder des Nutzers wird nie übertragen.
- **Datenschutz im Foto.** Hausnummern, Kfz-Kennzeichen, Namensschilder und Gesichter werden geschwärzt. Kameradaten, Seriennummer und Uhrzeit werden entfernt, die GPS-Position bleibt.
- **Vier Augen.** Ein Foto wird erst veröffentlicht, wenn eine zweite Person es geprüft hat. Löschen entfernt es auch aus der veröffentlichten Geschichte.

## Geplante Bausteine

| Baustein | Zweck |
|---|---|
| `apps/capture/` | Aufnahme-Werkzeug im Browser: Art wählen, Foto mit GPS, schwärzen, Metadaten bereinigen |
| `apps/review/` | Prüf-Werkzeug im Browser: zweite Person gibt frei |
| `packages/builder/` | Erzeugt aus freigegebenen Fotos das statische Verzeichnis (Manifest, Zellen, Vorschauen) |
| `packages/reader/` | JS-Bibliothek für Apps: Fotos in der Nähe einer Position finden |
| `template/` | Vorlage-Repository für Feuerwehren |
| `registry/` | Liste bekannter Verzeichnisse |

## English summary

Open photos of fire hydrants, defibrillators and fire stations, matched only by GPS position. No OpenStreetMap tags, no central hosting: each fire brigade publishes a static photo directory (e.g. on GitHub Pages). Apps fetch only the ~100 m cells around a location; the exact position never leaves the device. House numbers, licence plates, name signs and faces are redacted; camera metadata is stripped, GPS is kept. Every photo is reviewed by a second person before publication. The project is in the planning stage; see [docs/plan.md](docs/plan.md) (German).

## Lizenz

Code: [MIT](LICENSE). Die Fotos in den Verzeichnissen der Herausgeber tragen deren eigene Lizenz (empfohlen: CC0).
