# Fotoverzeichnis (Vorlage)

> **Entwurf (Phase 1).** Noch nicht für echte Fotos verwenden: Das Aufnahme-Werkzeug zum Schwärzen (Phase 2),
> die Vier-Augen-Prüfung und die Veröffentlichung ohne Git-Geschichte (Phase 3) fehlen noch.
> Bis dahin landen Fotos, die hier eingecheckt werden, dauerhaft in der Git-Geschichte.

Vorlage für eine Feuerwehr, Gemeinde oder einen Verein, die Objektfotos nach dem Format von
[open-object-photos](https://github.com/FrnkMrz/open-object-photos) veröffentlichen.

## Aufbau

```
publisher.json              Wer veröffentlicht, Kontakt für Meldungen, Bildlizenz
photos/fire_hydrant/*.jpg   Hydranten
photos/defibrillator/*.jpg  Defibrillatoren
photos/fire_station/*.jpg   Feuerwachen
```

## Regeln für Fotos

- GPS-Position muss im Foto stehen. Sonst nichts: keine Kameradaten, keine Uhrzeit, kein eingebettetes Vorschaubild.
- Keine erkennbaren Personen, keine lesbaren Kfz-Kennzeichen, Hausnummern oder Namen.
- Längste Bildkante 640 bis 2048 Pixel.

Der Builder prüft das bei jedem Lauf und veröffentlicht **nichts**, solange ein einziges Foto die Regeln verletzt.

## Veröffentlichen

Der Workflow `.github/workflows/publish.yml` baut bei jedem Push auf `main` das Verzeichnis und stellt es über
GitHub Pages bereit (Einstellungen → Pages → Quelle „GitHub Actions“). Danach liegt das Manifest unter
`https://<konto>.github.io/<repo>/manifest.json`. Für die Aufnahme in die Liste bekannter Verzeichnisse
bitte ein Issue im Projekt öffnen.
