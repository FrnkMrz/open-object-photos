# Anleitung für Wehren: Fotos aufnehmen, einreichen, freigeben, löschen

Für alle, die Fotos von Hydranten, Defibrillatoren und Feuerwachen beitragen oder freigeben.
Technischer Hintergrund: [plan.md](plan.md), Dateiformat: [format.md](format.md).

## Was du brauchst

- Ein GitHub-Konto mit Zugriff auf das **private Quell-Repo** deiner Wehr (z. B. `ff-rollhofen/fotos-quelle`).
  Den Zugriff gibt die Person, die das Repo verwaltet.
- Den Link zur Bearbeiten-Seite mit deinem Repo, z. B.
  `https://frnkmrz.github.io/open-object-photos/upload/?repo=ff-rollhofen/fotos-quelle`.
  Auf dem iPhone in Safari öffnen und über „Teilen“ → „Zum Home-Bildschirm“ ablegen.

## 1. Foto aufnehmen

- Das Objekt formatfüllend, aber mit etwas Umgebung, damit man es vor Ort wiederfindet.
- Möglichst keine Menschen, Autos und Hausnummern im Bild. Was trotzdem drauf ist, schwärzt du im nächsten Schritt.
- **iPhone:** Ortungsdienste für die Kamera einschalten (Einstellungen → Datenschutz → Ortungsdienste → Kamera → „Beim Verwenden“),
  sonst fehlt die Position im Foto. HEIC-Fotos (Standard) gehen direkt.

## 2. Bearbeiten (auf der Bearbeiten-Seite)

1. „Foto aufnehmen“ oder „Fotos aus Datei“.
2. Art wählen: Hydrant, Defibrillator oder Feuerwache.
3. Position: aus dem Foto (bevorzugt), sonst „Aktuelle Position des Geräts“ direkt am Objekt, sonst von Hand.
   Wählt man auf dem iPhone ein Foto aus der Mediathek, kann iOS den Standort vorher entfernen. Dann Geräteposition vor Ort nehmen.
4. Schwärzen: Rechtecke über Hausnummern, Kfz-Kennzeichen, Namen, Klingelschilder und Gesichter ziehen. Die Flächen sind deckend schwarz, nicht verwischt.
5. Checkliste abhaken, „Bereinigtes Foto speichern“.

Das gespeicherte Foto enthält nur noch Position, Genauigkeit, Blickrichtung und Datum. Kameradaten, Uhrzeit und der
Originalname sind entfernt. Die Seite schickt nichts ins Netz, alles passiert im Browser.

## 3. Einreichen

Unter „7. Einreichen“ auf der Bearbeiten-Seite:

1. „Upload-Seite auf GitHub öffnen“. Es öffnet sich GitHub im richtigen Ordner (z. B. `photos/fire_hydrant/`).
2. „choose your files“ und die gespeicherte Datei wählen (iPhone: „Durchsuchen“ → „Downloads“).
3. Unten **„Create a new branch for this commit and start a pull request“** wählen, „Commit changes“, auf der nächsten Seite „Create pull request“.

### Viele Fotos auf einmal (Sammlung)

1. Unter „Fotos aus Datei“ alle Fotos auf einmal wählen (iPhone: in der Mediathek mehrere antippen).
   Oben erscheint die Liste „Sammlung“ mit dem Stand jedes Fotos.
2. Jedes Foto wie oben bearbeiten und speichern, dann „Weiter zum nächsten Foto“. Die Art bleibt vom letzten Foto
   gewählt, die Checkliste musst du bei jedem Foto neu abhaken. Unbrauchbare Fotos „überspringen“.
   Mit „Foto aufnehmen“ kommen weitere Fotos hinten in die Liste.
3. Unter „7. Einreichen“ steht je Art eine Taste, z. B. „Hydrant: 7 Fotos hochladen“, mit den Namen der Dateien.
   Auf GitHubs Upload-Seite genau diese Dateien auf einmal wählen. Jede Art ist ein eigener Pull Request.

Die Sammlung lebt nur in diesem Browser-Tab: Neu laden oder Schließen leert sie, gespeicherte Dateien bleiben in „Downloads“.

Nie „Commit directly to the main branch“ (bei Admins vorausgewählt): Ein Foto ohne Pull Request stoppt die Veröffentlichung für alle Fotos.

## 4. Prüfen und freigeben (zweite Person)

1. Im Pull Request unter „Files changed“ das Foto ansehen, auch den Hintergrund.
2. Ist alles geschwärzt und das Objekt zu sehen: „Review changes“ → „Approve“, dann „Merge pull request“ → „Confirm merge“.
   Sonst „Request changes“ mit kurzem Hinweis.
3. Nach dem Merge läuft „Veröffentlichen“ (Reiter „Actions“). Nach ein bis zwei Minuten ist das Foto öffentlich.

Niemand gibt eigene Fotos frei. Ausnahmen stehen befristet in `reviewers.json` (`selfApproval`) und erscheinen im Protokoll als „Selbstfreigabe“.

## 5. Foto löschen

- **Normal:** Datei im Quell-Repo per Pull Request löschen (Datei öffnen → „…“ → „Delete file“ → neuer Branch und Pull Request), freigeben, mergen.
  Nach dem nächsten Lauf ist das Foto aus dem öffentlichen Verzeichnis und dessen Geschichte entfernt. Im privaten Quell-Repo bleibt es in der Geschichte.
- **Dringend** (z. B. trotz Schwärzen ein Gesicht oder Kennzeichen erkennbar): wie oben löschen, **zusätzlich**
  beim GitHub-Support die Entfernung aus dem öffentlichen Repo beantragen („Remove sensitive data“, mit Repo-Name).
  GitHub räumt alte, nicht mehr verknüpfte Commits erst verzögert auf. Bis dahin ist das Foto nur über die genaue
  Commit-Kennung abrufbar, aber nicht über das Verzeichnis oder eine App.
  Wer das Verzeichnis vorher kopiert hat, behält seine Kopie. Das lässt sich bei öffentlichen Daten nie ganz ausschließen.

## Meldungen von außen

Die Kontaktadresse aus `publisher.json` steht in jedem Manifest. Meldet jemand ein Problem mit einem Foto, wie unter „Dringend“ löschen.
