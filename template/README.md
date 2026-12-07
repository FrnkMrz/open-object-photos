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
publisher.json              Wer veröffentlicht, Kontakt für Meldungen, Bildlizenz
reviewers.json              Wer freigeben darf (GitHub-Namen), befristete Ausnahmen
photos/fire_hydrant/*.jpg   Hydranten
photos/suction_point/*.jpg  Ansaugpunkte
photos/defibrillator/*.jpg  Defibrillatoren
photos/fire_station/*.jpg   Feuerwachen
```

`reviewers.json`:

```json
{ "reviewers": ["name-a", "name-b"] }
```

Optional `"selfApproval": { "name-a": { "reason": "…", "since": "JJJJ-MM-TT" } }`: Diese Person darf eigene
Pull Requests selbst mergen und damit freigeben (z. B. solange es nur eine Person gibt). Das Protokoll vermerkt es.

## Regeln für Fotos

- Fotos mit dem Bearbeiten-Werkzeug vorbereiten: https://frnkmrz.github.io/open-object-photos/upload/
  (schwärzen, Metadaten bereinigen, auch iPhone-Fotos im HEIC-Format).
- GPS-Position muss im Foto stehen. Sonst nichts: keine Kameradaten, keine Uhrzeit, kein eingebettetes Vorschaubild.
- Keine erkennbaren Personen, keine lesbaren Kfz-Kennzeichen, Hausnummern oder Namen.
- Längste Bildkante 640 bis 2048 Pixel.

## Ablauf

Ausführlich für Mitglieder: [Anleitung](https://github.com/FrnkMrz/open-object-photos/blob/main/docs/anleitung.md).
Link zur Bearbeiten-Seite für dieses Repo: `https://frnkmrz.github.io/open-object-photos/upload/?repo=<konto>/<repo>`.

1. Foto per Pull Request einreichen (Bearbeiten-Seite → „Foto einreichen“, einmal einen Token nur für dieses Repo eintragen, siehe Anleitung). „Fotos prüfen“ (`check.yml`) prüft die Metadaten-Regeln.
2. Eine zweite Person aus `reviewers.json` gibt frei (Approve) und mergt.
3. „Veröffentlichen“ (`publish.yml`) prüft für jedes Foto die Freigabe über die GitHub-API, baut das
   Verzeichnis und schiebt es ohne Geschichte ins öffentliche Repo. Ein Foto ohne Freigabe (z. B. direkt
   gepusht) stoppt den ganzen Lauf.

## Einrichtung

1. Öffentliches Repo `<konto>/fotos` mit einer README anlegen, Pages einschalten
   (Einstellungen → Pages → „Deploy from a branch“, `main`, `/`).
2. SSH-Schlüsselpaar erzeugen (`ssh-keygen -t ed25519 -N "" -f deploy_key`).
   Öffentlichen Teil im öffentlichen Repo als Deploy Key **mit Schreibrecht** eintragen,
   privaten Teil hier als Secret `FOTOS_DEPLOY_KEY`. Danach die Schlüsseldateien löschen.
3. Heißt das öffentliche Repo nicht `<konto>/fotos`: Variable `PUBLIC_REPO` setzen.

Danach liegt das Manifest unter `https://<konto>.github.io/fotos/manifest.json`. Für die Aufnahme in die
Liste bekannter Verzeichnisse bitte ein Issue im Projekt öffnen.
