# Anleitung für Wehren: Fotos aufnehmen, einreichen, freigeben, löschen

Für alle, die Fotos von Hydranten, Ansaugpunkten, Defibrillatoren und Feuerwachen beitragen oder freigeben.
Technischer Hintergrund: [plan.md](plan.md), Dateiformat: [format.md](format.md).

## Was du brauchst

- Ein GitHub-Konto mit Zugriff auf das **private Quell-Repo** deiner Wehr (z. B. `ff-rollhofen/fotos-quelle`).
  Den Zugriff gibt die Person, die das Repo verwaltet.
- Den Link zur Bearbeiten-Seite mit deinem Repo, z. B.
  `https://frnkmrz.github.io/open-object-photos/upload/?repo=ff-rollhofen/fotos-quelle`.
  Am einfachsten über den Knopf „Neue Fotos hochladen“ auf der Seite eures Fotoverzeichnisses
  (z. B. https://ff-rollhofen.github.io/fotos/); oben auf der Bearbeiten-Seite führt ein Link dorthin zurück.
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
2. Art: Hydrant ist bei jedem Foto vorgewählt, sonst Ansaugpunkt, Defibrillator oder Feuerwache wählen. Die Wahl gilt nur für dieses Foto.
   Vor dem Einreichen nennt der Knopf die Arten, z. B. „25 Fotos einreichen (24 × Hydrant, 1 × Feuerwache)“.
3. Position: aus dem Foto (bevorzugt), sonst „Aktuelle Position des Geräts“ direkt am Objekt, sonst von Hand.
   Wählt man auf dem iPhone ein Foto aus der Mediathek, kann iOS den Standort vorher entfernen. Dann Geräteposition vor Ort nehmen.
4. Schwärzen: Rechtecke über Hausnummern, Kfz-Kennzeichen, Namen, Klingelschilder und Gesichter ziehen. Die Flächen sind deckend schwarz, nicht verwischt.
5. Checkliste: Die Haken sind vorausgefüllt. Trifft etwas nicht zu (z. B. Kennzeichen noch lesbar), erst schwärzen.
6. **„Foto einreichen“**.

Die Seite bereinigt das Foto und legt es direkt als Pull Request im Quell-Repo an. Danach erscheint „Pull Request #… ansehen“.
Das eingereichte Foto enthält nur noch Position, Genauigkeit, Blickrichtung und Datum. Kameradaten, Uhrzeit und der
Originalname sind entfernt. Das Original verlässt das Gerät nie.

## 3. Viele Fotos auf einmal (Sammlung)

1. „Mehrere Fotos“ und alle Fotos auf einmal wählen (iPhone: in der Mediathek mehrere antippen, dann oben rechts bestätigen).
   Die Seite prüft alle Fotos kurz und sortiert **doppelte** aus: dieselbe Datei zweimal, dasselbe Foto in anderer Form
   (gleiche Aufnahmezeit und Position, z. B. HEIC und JPEG-Kopie) und Fotos, die auf diesem Gerät schon eingereicht wurden.
   Oben erscheint die Liste „Sammlung“ mit dem Stand jedes Fotos. Ein aussortiertes Foto lässt sich dort trotzdem öffnen.
2. Jedes Foto ansehen, bei Bedarf schwärzen, dann unten in der festen Leiste **„Übernehmen und weiter“**.
   Art und Haken sind vorausgefüllt, die Position kommt aus dem Foto. Unbrauchbare Fotos „Überspringen“.
   Mit „Foto aufnehmen“ kommen weitere Fotos hinten in die Liste.
3. Am Ende in der Sammlung **„N Fotos einreichen“**: alle Fotos landen in einem Pull Request (ein Commit, die Fotos
   werden parallel hochgeladen, 25 Fotos dauern so nur wenige Sekunden).

**Höchstens 3 Fotos je Objekt** (Feuerwache: 5). Die Zuordnung läuft nur über GPS: Fotos derselben Art im Umkreis von 30 m
gelten als dasselbe Objekt. Gezählt werden schon veröffentlichte Fotos und die in dieser Sammlung. Ist die Grenze erreicht,
nimmt die Seite das Foto nicht an: überspringen oder ein schlechteres Foto vorher aus dem Quell-Repo löschen.

Fertig bearbeitete Fotos sichert die Seite im Browser (nur auf diesem Gerät), bis sie eingereicht sind. Lädt die Seite neu
oder scheitert das Einreichen, sind sie beim nächsten Öffnen wieder da und lassen sich einreichen. Noch nicht bearbeitete
Fotos der Sammlung gehen beim Neuladen verloren und müssen neu gewählt werden. „Sammlung leeren“ löscht auch die Sicherung.

Lehnt GitHub ein Foto vorübergehend ab, versucht die Seite es bis zu dreimal erneut. Scheitert es trotzdem, nennt die
Meldung GitHubs eigene Begründung.

Ohne Token geht es auch: Nach einem Fehlversuch bietet die Seite „Ohne Token: Datei herunterladen und bei GitHub
hochladen“. Dort auf GitHubs Upload-Seite unbedingt „Create a new branch for this commit and start a pull request“
wählen, nie „Commit directly to the main branch“: Ein Foto ohne Pull Request stoppt die Veröffentlichung für alle Fotos.

## 4. Prüfen und freigeben (zweite Person)

1. Im Pull Request unter „Files changed“ das Foto ansehen, auch den Hintergrund.
2. Ist alles geschwärzt und das Objekt zu sehen: „Review changes“ → „Approve“, dann „Merge pull request“ → „Confirm merge“.
   Sonst „Request changes“ mit kurzem Hinweis.
3. Nach dem Merge läuft „Veröffentlichen“ (Reiter „Actions“). Nach ein bis zwei Minuten ist das Foto öffentlich.

Niemand gibt eigene Fotos frei. Ausnahmen stehen befristet in `reviewers.json` (`selfApproval`) und erscheinen im Protokoll als „Selbstfreigabe“.

### Automatische Inhaltsprüfung

Jeder Pull Request wird zusätzlich automatisch geprüft: anzügliche Bilder, Gesichter, erkennbare Personen und
Kfz-Kennzeichen. Das Ergebnis steht im Check „Fotos prüfen“ (Reiter „Checks“, Zusammenfassung).

- **Rot (Sperre):** Das Foto wird nicht veröffentlicht, auch nach dem Merge nicht (die Veröffentlichung prüft noch einmal).
  Stelle im Foto schwärzen und neu einreichen. Geschwärzte Flächen erkennt die Prüfung nicht mehr.
- **Hinweis:** veröffentlicht wird trotzdem. Die genannte Stelle beim Prüfen genau ansehen. Typisch: Hydrantenkappen mit
  zwei Löchern hält die Erkennung für kleine Gesichter.
- **Fehlalarm** (kein Gesicht, kein Kennzeichen): Eine Prüferin, nicht die einreichende Person, gibt im Pull Request unter
  „Review changes“ eine Bewertung mit dem Text **Erkennung geprüft** ab (z. B. „Erkennung geprüft: Plakat, keine Person“),
  dazu wie immer „Approve“. Die Veröffentlichung lässt das Foto dann durch und vermerkt das im Protokoll.
  **Bei anzüglichen Bildern gibt es keine Ausnahme.**

Die Prüfung nutzt nur offene Modelle (Liste in `packages/scan/models.js`) und läuft in GitHub Actions des eigenen Quell-Repos.
Die Fotos gehen dabei an niemanden sonst. Sie ersetzt die zweite Person nicht: Modelle übersehen auch mal etwas.

## 5. Foto löschen

- **Normal:** Auf der Seite **„Meine Fotos“** (`https://frnkmrz.github.io/open-object-photos/manage/`, Link auch oben auf der
  Bearbeiten-Seite) stehen alle Fotos des Quell-Repos mit Vorschau, Art, Datum und Link zur Karte (öffnet OpenFireMap
  auf Zoom 18 gleich mit dem Foto), dazu eingereichte Fotos, die noch auf Freigabe warten (gestrichelt, mit PR-Nummer).
  Eingereichte Fotos löschen nimmt sie aus ihrem Pull Request; bleibt keins übrig, wird er geschlossen. Fotos ankreuzen,
  „Löschen“, bestätigen. Das ist ein Commit direkt auf `main`, ohne Pull Request und ohne zweite Person: Wegnehmen braucht
  keine Freigabe. Gleicher Token wie beim Einreichen („Contents: Read and write“).
  Ohne die Seite geht es auch bei GitHub: Datei öffnen → „…“ → „Delete file“ → Commit.
  Nach dem nächsten Lauf ist das Foto aus dem öffentlichen Verzeichnis und dessen Geschichte entfernt. Im privaten Quell-Repo bleibt es in der Geschichte.
- **Dringend** (z. B. trotz Schwärzen ein Gesicht oder Kennzeichen erkennbar): wie oben löschen, **zusätzlich**
  beim GitHub-Support die Entfernung aus dem öffentlichen Repo beantragen („Remove sensitive data“, mit Repo-Name).
  GitHub räumt alte, nicht mehr verknüpfte Commits erst verzögert auf. Bis dahin ist das Foto nur über die genaue
  Commit-Kennung abrufbar, aber nicht über das Verzeichnis oder eine App.
  Wer das Verzeichnis vorher kopiert hat, behält seine Kopie. Das lässt sich bei öffentlichen Daten nie ganz ausschließen.

## Doppelte Fotos

Wird dasselbe Foto zweimal eingereicht (z. B. einmal einzeln und einmal in einer Sammlung), erkennt das der Lauf
„Veröffentlichen“. Doppelt ist ein Foto nur, wenn alles übereinstimmt: gleiche Art, exakt dieselben Aufnahmedaten
(Position, Blickrichtung, Genauigkeit, Datum) und fast gleicher Bildinhalt (auch wenn anders geschwärzt oder neu
gespeichert). Ein zweites, eigenes Foto derselben Stelle ist nie doppelt, auch wenn es ähnlich aussieht.
Veröffentlicht wird nur das zuerst eingereichte Foto, das spätere nicht.
Der Lauf und die Prüfung im Pull Request zeigen dazu eine Warnung „Doppeltes Foto“ an der Datei.
Das spätere Foto danach wie unter „Foto löschen“ aus dem Quell-Repo entfernen, damit es nicht liegen bleibt.

## Meldungen von außen

Die Kontaktadresse aus `publisher.json` steht in jedem Manifest. Meldet jemand ein Problem mit einem Foto, wie unter „Dringend“ löschen.
