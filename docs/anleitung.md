# Anleitung für Wehren: Fotos aufnehmen, einreichen, freigeben, löschen

Für alle, die Fotos von Hydranten, Defibrillatoren und Feuerwachen beitragen oder freigeben.
Technischer Hintergrund: [plan.md](plan.md), Dateiformat: [format.md](format.md).

## Was du brauchst

- Ein GitHub-Konto mit Zugriff auf das **private Quell-Repo** deiner Wehr (z. B. `ff-rollhofen/fotos-quelle`).
  Den Zugriff gibt die Person, die das Repo verwaltet.
- Den Link zur Bearbeiten-Seite mit deinem Repo, z. B.
  `https://frnkmrz.github.io/open-object-photos/upload/?repo=ff-rollhofen/fotos-quelle`.
  Auf dem iPhone in Safari öffnen und über „Teilen“ → „Zum Home-Bildschirm“ ablegen.

## GitHub-Zugang einmal einrichten

Die Bearbeiten-Seite reicht Fotos mit einem Knopf ein. Dafür braucht sie einen **Token**: einen Schlüssel, der nur
für das Quell-Repo gilt und nur Dateien hinzufügen und Pull Requests anlegen darf. Einmal je Person und Gerät.

1. Auf der Bearbeiten-Seite „GitHub-Zugang“ aufklappen, „Token bei GitHub anlegen“ antippen und bei GitHub anmelden.
   Name, Laufzeit (1 Jahr) und Rechte sind schon ausgefüllt.
2. **Resource owner:** die Organisation der Wehr (z. B. `ff-rollhofen`).
3. **Repository access:** „Only select repositories“, dann nur das Quell-Repo (z. B. `fotos-quelle`).
4. **Permissions:** Prüfen, dass bei „Contents“ und „Pull requests“ jeweils „Read and write“ steht.
5. „Generate token“, den Token (beginnt mit `github_pat_`) kopieren. GitHub zeigt ihn nur einmal.
6. Auf der Bearbeiten-Seite einfügen. Steht unter „Quell-Repo“ nur grauer Beispieltext, das Repo eintippen
   (z. B. `ff-rollhofen/fotos-quelle`). „Auf diesem Gerät merken“ lassen, „Übernehmen“.

Gut zu wissen:
- Der Token geht nur an GitHub. Wer ihn hat, kann im Quell-Repo Fotos vorschlagen, aber nichts veröffentlichen:
  Veröffentlicht wird nur, was eine zweite Person freigibt.
- Verliert jemand das Gerät: Token unter GitHub → Settings → Developer settings → Personal access tokens widerrufen.
- Fordert GitHub eine Freigabe durch die Organisation an („pending approval“), gibt sie die Person frei, die die
  Organisation verwaltet (Organisation → Settings → Personal access tokens → Pending requests).
- Nach einem Jahr läuft der Token ab. Die Seite meldet das, dann einfach neu anlegen.

## 1. Foto aufnehmen

- Das Objekt formatfüllend, aber mit etwas Umgebung, damit man es vor Ort wiederfindet.
- Möglichst keine Menschen, Autos und Hausnummern im Bild. Was trotzdem drauf ist, schwärzt du im nächsten Schritt.
- **iPhone:** Ortungsdienste für die Kamera einschalten (Einstellungen → Datenschutz → Ortungsdienste → Kamera → „Beim Verwenden“),
  sonst fehlt die Position im Foto. HEIC-Fotos (Standard) gehen direkt.

## 2. Bearbeiten (auf der Bearbeiten-Seite)

Am **Mac** geht das in jedem Browser (Safari, Chrome, Edge, Firefox), auch mit HEIC-Fotos vom iPhone.
Am **iPhone** vor Ort am besten „Foto aufnehmen“: Fotos aus der Mediathek, die nur in iCloud liegen
(Einstellung „iPhone-Speicher optimieren“), muss iOS erst herunterladen, und das bleibt bei schwachem Netz hängen.

1. „Foto aufnehmen“ oder „Foto aus Mediathek“.
2. Art wählen: Hydrant, Defibrillator oder Feuerwache.
3. Position: aus dem Foto (bevorzugt), sonst „Aktuelle Position des Geräts“ direkt am Objekt, sonst von Hand.
   Wählt man auf dem iPhone ein Foto aus der Mediathek, kann iOS den Standort vorher entfernen. Dann Geräteposition vor Ort nehmen.
4. Schwärzen: Rechtecke über Hausnummern, Kfz-Kennzeichen, Namen, Klingelschilder und Gesichter ziehen. Die Flächen sind deckend schwarz, nicht verwischt.
5. Checkliste abhaken, **„Foto einreichen“**.

Die Seite bereinigt das Foto und legt es direkt als Pull Request im Quell-Repo an. Danach erscheint „Pull Request #… ansehen“.
Das eingereichte Foto enthält nur noch Position, Genauigkeit, Blickrichtung und Datum. Kameradaten, Uhrzeit und der
Originalname sind entfernt. Das Original verlässt das Gerät nie.

## 3. Viele Fotos auf einmal (Sammlung)

1. „Mehrere Fotos“ und alle Fotos auf einmal wählen (iPhone: in der Mediathek mehrere antippen, dann oben rechts bestätigen).
   Oben erscheint die Liste „Sammlung“ mit dem Stand jedes Fotos.
2. Jedes Foto wie oben bearbeiten, dann **„Übernehmen und weiter“**. Die Art bleibt vom letzten Foto gewählt,
   die Checkliste musst du bei jedem Foto neu abhaken. Unbrauchbare Fotos „überspringen“.
   Mit „Foto aufnehmen“ kommen weitere Fotos hinten in die Liste.
3. Am Ende in der Sammlung **„N Fotos einreichen“**: alle Fotos landen in einem Pull Request.

Die Sammlung lebt nur in diesem Browser-Tab: Neu laden oder Schließen leert sie, noch nicht eingereichte Fotos sind dann weg.

Ohne Token geht es auch: Nach einem Fehlversuch bietet die Seite „Ohne Token: Datei herunterladen und bei GitHub
hochladen“. Dort auf GitHubs Upload-Seite unbedingt „Create a new branch for this commit and start a pull request“
wählen, nie „Commit directly to the main branch“: Ein Foto ohne Pull Request stoppt die Veröffentlichung für alle Fotos.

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
