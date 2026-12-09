# Fotoverzeichnis (Vorlage für das private Quell-Repo)

Vorlage für eine Feuerwehr, Gemeinde oder einen Verein, die Objektfotos nach dem Format von
[open-object-photos](https://github.com/FrnkMrz/open-object-photos) veröffentlichen.

Es braucht **zwei Repos**:

| Repo | Sichtbarkeit | Inhalt |
|---|---|---|
| `<konto>/fotos-quelle` (diese Vorlage) | privat | Fotos, `publisher.json`, `reviewers.json`, Geschichte |
| `<konto>/fotos` | öffentlich, GitHub Pages | nur das fertige Verzeichnis, ein Commit ohne Geschichte |

## Aufbau

```
publisher.json              Wer veröffentlicht, Kontakt für Meldungen, Bildlizenz, optional Impressum/Datenschutz
                            (imprintUrl, privacyUrl: https-Adressen, erscheinen auf der öffentlichen Übersichtsseite)
reviewers.json              Wer freigeben darf (GitHub-Namen), befristete Ausnahmen
photos/fire_hydrant/*.jpg   Hydranten
photos/suction_point/*.jpg  Ansaugpunkte
photos/water_tank/*.jpg     Zisternen (Löschwasserbehälter)
photos/defibrillator/*.jpg  Defibrillatoren
photos/fire_station/*.jpg   Feuerwachen
```

`reviewers.json`:

```json
{
  "reviewers": [
    "name-a",
    { "login": "name-b", "since": "2027-01-01" },
    { "login": "name-c", "since": "2026-12-01", "until": "2027-06-30" }
  ],
  "selfApproval": {
    "name-a": { "reason": "Aufbauphase, nur eine Person", "since": "2026-12-06", "until": "2027-03-31" }
  }
}
```

- `reviewers`: GitHub-Namen als Text (unbefristet) oder mit `since`/`until` (JJJJ-MM-TT, beide Tage eingeschlossen,
  Datum in UTC). Dieselbe Person darf mehrmals stehen (mehrere Zeiträume).
- `selfApproval` (optional): Diese Person darf eigene Pull Requests selbst mergen und damit freigeben (z. B. solange
  es nur eine Person gibt). Das Protokoll vermerkt es. `since`/`until` wie oben.
- **Maßgeblich ist der Zeitpunkt der Freigabe** (bei Selbstfreigabe: des Merges), nicht der Tag des Laufs. Jeder Lauf
  prüft alle Fotos neu. Darum Einträge **nie löschen**, sondern beenden: Ausnahme vorbei → `until` auf den letzten
  gültigen Tag setzen; Person scheidet aus → `until` an ihren Eintrag. Ihre früheren Freigaben bleiben gültig, neue
  zählen nicht mehr. Wer einen Eintrag ganz löscht, macht alle damit freigegebenen Fotos ungültig:
  „Veröffentlichen“ lässt sie aus (sie verschwinden aus dem öffentlichen Verzeichnis), bis sie neu freigegeben sind.
- Löscht jemand sein GitHub-Konto, erscheinen seine Bewertungen als `ghost` und zählen nicht mehr. Der Freigabe-Cache
  (siehe unten) hält die einmal geprüften Fakten fest, solange er nicht verfällt (GitHub löscht Caches nach 7 Tagen
  ohne Lauf). Sicher ist: betroffene Fotos von einer aktiven Prüferin neu freigeben lassen.

## Regeln für Fotos

- Fotos mit dem Bearbeiten-Werkzeug vorbereiten: https://frnkmrz.github.io/open-object-photos/upload/
  (schwärzen, Metadaten bereinigen, auch iPhone-Fotos im HEIC-Format).
- GPS-Position muss im Foto stehen. Sonst nichts: keine Kameradaten, keine Uhrzeit, kein eingebettetes Vorschaubild.
- Keine erkennbaren Personen, keine lesbaren Kfz-Kennzeichen, Hausnummern oder Namen.
- Längste Bildkante 640 bis 2048 Pixel.

## Ablauf

Ausführlich für Mitglieder: [Anleitung](https://github.com/FrnkMrz/open-object-photos/blob/main/docs/anleitung.md).
Link zur Bearbeiten-Seite für dieses Repo: `https://frnkmrz.github.io/open-object-photos/upload/?repo=<konto>/<repo>`.

1. Foto per Pull Request einreichen (Bearbeiten-Seite → „Foto einreichen“, einmal einen Token nur für dieses Repo
   eintragen, siehe Anleitung; dabei bestätigt die Person, das Foto selbst aufgenommen zu haben und es unter der Lizenz
   aus `publisher.json` freizugeben). „Fotos prüfen“ (`check.yml`) prüft Metadaten und Inhalt, nur im Pull Request.
2. Eine zweite Person aus `reviewers.json` gibt frei (Approve) und mergt.
3. „Veröffentlichen“ (`publish.yml`) prüft für jedes Foto die Freigabe über die GitHub-API, baut das
   Verzeichnis und schiebt es ohne Geschichte ins öffentliche Repo. Ein Foto ohne Freigabe (z. B. direkt
   gepusht) stoppt den ganzen Lauf.

### Caches (Actions-Minuten und API-Limit)

Beide Workflows halten Zwischenergebnisse im GitHub-Actions-Cache (nichts davon ist öffentlich):

- `scan-cache.json`: Ergebnis der Inhaltsprüfung je Fotoinhalt, Modell- und Regelstand. Unveränderte Fotos laufen nicht
  erneut durch die Modelle; das Protokoll nennt „N neu geprüft, M aus dem Cache“.
- `approval-cache.json` (nur `publish.yml`): GitHub-Fakten gemergter Pull Requests (Autor, Merge, Bewertungen). Ein Lauf
  ohne neue Fotos fragt GitHub dann gar nicht mehr. Die Regeln aus `reviewers.json` gelten trotzdem bei jedem Lauf neu.

Nur Läufe auf `main` schreiben die Caches, Pull Requests lesen sie nur. Fehlt ein Cache oder passt er nicht, prüft der
Lauf alles neu (dauert länger, Ergebnis gleich). Leeren: Reiter „Actions“ → „Caches“ → löschen.

### Werkzeug-Version

`check.yml` und `publish.yml` laden das Werkzeug `FrnkMrz/open-object-photos` in der Aufbauphase vom aktuellen
Stand (`ref: main`). Später lässt es sich auf einen festen Stand pinnen, siehe Anleitung „Werkzeug-Version“.

## Einrichtung

1. Öffentliches Repo `<konto>/fotos` mit einer README anlegen, Pages einschalten
   (Einstellungen → Pages → „Deploy from a branch“, `main`, `/`).
2. SSH-Schlüsselpaar erzeugen (`ssh-keygen -t ed25519 -N "" -f deploy_key`).
   Öffentlichen Teil im öffentlichen Repo als Deploy Key **mit Schreibrecht** eintragen,
   privaten Teil hier als Secret `FOTOS_DEPLOY_KEY`. Danach die Schlüsseldateien löschen.
3. Heißt das öffentliche Repo nicht `<konto>/fotos`: Variable `PUBLIC_REPO` setzen.

Danach liegt das Manifest unter `https://<konto>.github.io/fotos/manifest.json`. Für die Aufnahme in die
Liste bekannter Verzeichnisse bitte ein Issue im Projekt öffnen.
