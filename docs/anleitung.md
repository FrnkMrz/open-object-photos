# Anleitung für Wehren: Fotos aufnehmen, einreichen, freigeben, löschen

Für alle, die Fotos von Hydranten, Ansaugpunkten, Zisternen, Defibrillatoren und Feuerwachen beitragen oder freigeben.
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

Die Bearbeiten-Seite und die Hydrantenjäger-App reichen Fotos mit einem Knopf ein. Dafür braucht die jeweilige App einen **Token**: einen Schlüssel, der nur
für das Quell-Repo gilt und nur Dateien hinzufügen und Pull Requests anlegen darf. Einmal je Person und Gerät.

1. In der Bearbeiten-Seite oder den Foto-Einstellungen des Hydrantenjägers „Token bei GitHub anlegen“ antippen und bei GitHub anmelden.
   Name, Laufzeit (1 Jahr) und Rechte sind schon ausgefüllt.
2. **Resource owner:** die Organisation der Wehr (z. B. `ff-rollhofen`).
3. **Repository access:** „Only select repositories“, dann nur das Quell-Repo (z. B. `fotos-quelle`).
4. **Permissions:** Prüfen, dass bei „Contents“ und „Pull requests“ jeweils „Read and write“ steht.
5. „Generate token“, den Token (beginnt mit `github_pat_`) kopieren. GitHub zeigt ihn nur einmal.
6. In der verwendeten App einfügen. Steht unter „Quell-Repo“ nur grauer Beispieltext, das Repo eintippen
   (z. B. `ff-rollhofen/fotos-quelle`). „Übernehmen“ wählen. „Auf diesem Gerät merken“ nur auf einem eigenen Gerät aktivieren. Sonst bleibt der Zugriff im aktuellen Tab und steht dort auch unter „Meine Fotos“ zur Verfügung.

Gut zu wissen:
 - Der Token geht nur an GitHub. Wer ihn hat, kann im Quell-Repo Fotos vorschlagen, aber nichts veröffentlichen:
  Veröffentlicht wird nur, was eine zweite Person freigibt.
- Verliert jemand das Gerät: Token unter GitHub → Settings → Developer settings → Personal access tokens widerrufen.
- Fordert GitHub eine Freigabe durch die Organisation an („pending approval“), gibt sie die Person frei, die die
  Organisation verwaltet (Organisation → Settings → Personal access tokens → Pending requests).
- Nach der gewählten Laufzeit (vorausgefüllt: 1 Jahr, bei manchen Organisationen kürzer, z. B. 90 Tage) läuft der Token
  ab. Beim nächsten Einreichen meldet die Seite „Der GitHub-Token gilt nicht mehr“ und klappt „GitHub-Zugang“ auf.
  Dann einen neuen Token anlegen (wie oben) oder bei GitHub unter Settings → Developer settings → Fine-grained tokens den
  alten mit „Regenerate token“ verlängern, einfügen, „Übernehmen“, erneut einreichen. Fertig bearbeitete Fotos einer
  Sammlung bleiben dabei erhalten.

## Mit dem Hydrantenjäger einreichen

Die Hydrantenjäger-App kann ein Foto direkt vor Ort aufnehmen. In ihren Einstellungen wählst du das Quell-Repo der
Wehr, richtest einen Fine-grained-Token mit Zugriff nur auf dieses Repo ein und aktivierst **Fotos an meine Feuerwehr
senden**. Danach führt dich die App durch Schwärzen und Checkliste. Ein Foto kann lokal gesammelt oder direkt
eingereicht werden; mehrere gespeicherte Fotos lassen sich gemeinsam als ein Pull Request senden. Die App behält nur
die bereinigte JPEG-Datei in ihrer lokalen Sammlung. GPS-Aufnahmeort, Genauigkeit, optionale Blickrichtung und Datum
bleiben in den zulässigen Bildmetadaten erhalten; Kameradaten und Uhrzeit werden entfernt.

Bei einem Verbindungsabbruch kann dieselbe Einreichung erneut geöffnet werden. Die App verwendet dafür dieselbe
Auftrags-ID: Ein schon angelegter Branch wird fortgesetzt und ein bereits angelegter Pull Request wieder angezeigt.
Wird dieser Pull Request geschlossen, bleiben die Fotos in der Sammlung. Eine neue Einreichung startet erst, wenn du
das ausdrücklich auswählst.

### Rechte am Foto

Alle Fotos erscheinen unter der Lizenz des Verzeichnisses (`publisher.json`, meist CC0 1.0: gemeinfrei, jede Nutzung
ohne Namensnennung). Darum bestätigt die Bearbeiten-Seite vor dem Einreichen: **„Ich habe die Fotos selbst aufgenommen
und gebe sie unter der Lizenz des Fotoverzeichnisses frei.“** Der Haken ist nie vorausgefüllt und gilt für die laufende
Sitzung. Ohne ihn lässt sich nichts einreichen. Der Pull Request enthält dazu einen Vermerk mit der Lizenz.
Fotos von anderen (auch aus dem Internet oder von Kameraden) bitte nicht einreichen: Die Person, die sie gemacht hat,
reicht sie selbst ein.

## 1. Foto aufnehmen

- Das Objekt formatfüllend, aber mit etwas Umgebung, damit man es vor Ort wiederfindet.
- **Zisterne** (unterirdischer Löschwasserbehälter): Man sieht oft nur Deckel, Saugrohr oder Hinweisschild. Dann das
  Schild bzw. den Anschluss zeigen, mit so viel Umgebung, dass man die Stelle wiederfindet.
- Möglichst keine Menschen, Autos und Hausnummern im Bild. Was trotzdem drauf ist, schwärzt du im nächsten Schritt.
- **Nur vom öffentlichen Straßenraum aus fotografieren** (Gehweg, Straße, öffentlicher Platz) und nicht in private
  Bereiche hinein: keine offenen Fenster, Haustüren, Carports, Garagen, Privatgärten oder Höfe. Steht der Hydrant auf
  oder vor einem Privatgrundstück, den Ausschnitt so wählen, dass vom Grundstück möglichst wenig zu sehen ist. Nicht über
  Zäune oder Hecken hinweg fotografieren und kein Grundstück betreten, um ein besseres Bild zu bekommen. Gebäude, die vom
  Straßenraum aus ohnehin zu sehen sind, dürfen im Hintergrund stehen (Panoramafreiheit); Einblicke ins Private nicht.
- **iPhone:** Ortungsdienste für die Kamera einschalten (Einstellungen → Datenschutz → Ortungsdienste → Kamera → „Beim Verwenden“),
  sonst fehlt die Position im Foto. HEIC-Fotos (Standard) gehen direkt.

## 2. Bearbeiten (auf der Bearbeiten-Seite)

Am **Mac** geht das in jedem Browser (Safari, Chrome, Edge, Firefox), auch mit HEIC-Fotos vom iPhone.
Am **iPhone** vor Ort am besten „Foto aufnehmen“: Fotos aus der Mediathek, die nur in iCloud liegen
(Einstellung „iPhone-Speicher optimieren“), muss iOS erst herunterladen, und das bleibt bei schwachem Netz hängen.

1. Am iPhone „Foto aufnehmen“ oder „Foto aus Mediathek“. Am Computer gibt es nur **„Fotos wählen“** (eins oder mehrere).
2. Art: Hydrant ist bei jedem Foto vorgewählt, sonst Ansaugpunkt, Zisterne, Defibrillator oder Feuerwache wählen. Die Wahl gilt nur für dieses Foto.
   Hat euer Verzeichnis eigene Arten, stehen sie vorn und nichts ist vorgewählt: Dann wählst du die Art bei jedem Foto selbst.
   Vor dem Einreichen nennt der Knopf die Arten, z. B. „25 Fotos einreichen (24 × Hydrant, 1 × Feuerwache)“.
3. Position: aus dem Foto (bevorzugt), sonst „Aktuelle Position des Geräts“ direkt am Objekt, sonst von Hand.
   Während die automatische Prüfung läuft, erscheint bei der Vorschau eine kleine Karte: Marker ziehen oder auf die Karte tippen,
   um die Kameraposition zu korrigieren. Wählt man auf dem iPhone ein Foto aus der Mediathek, kann iOS den Standort vorher
   entfernen. Dann Geräteposition vor Ort nehmen oder die Position auf der Karte setzen.
4. Schwärzen: Rechtecke über Hausnummern, Kfz-Kennzeichen, Namen, Klingelschilder und Gesichter ziehen. Die Flächen sind deckend schwarz, nicht verwischt.
   Gesichter, Personen und Kennzeichen, die die automatische Prüfung gefunden hat, sind schon geschwärzt (gelb umrandet, siehe unten).
5. Checkliste: Die Haken sind vorausgefüllt. Trifft etwas nicht zu (z. B. Kennzeichen noch lesbar), erst schwärzen.
6. **„Foto einreichen“**.

Die Seite bereinigt das Foto und legt es direkt als Pull Request im Quell-Repo an. Danach erscheint „Pull Request #… ansehen“.
Das eingereichte Foto enthält nur noch Position, Genauigkeit, Blickrichtung und Datum. Kameradaten, Uhrzeit und der
Originalname sind entfernt. Das Original verlässt das Gerät nie.

## 3. Viele Fotos auf einmal (Sammlung)

1. „Mehrere Fotos“ (am Computer: „Fotos wählen“) und alle Fotos auf einmal wählen. iPhone: in der Mediathek mehrere antippen, dann oben rechts bestätigen. Mac: im Finder mit gedrückter ⌘-Taste anklicken, mit ⇧ einen Bereich, ⌘A alle im Ordner (Windows: Strg statt ⌘).
   Die Seite prüft alle Fotos kurz und sortiert **doppelte** aus: dieselbe Datei zweimal, dasselbe Foto in anderer Form
   (gleiche Aufnahmezeit und Position, z. B. HEIC und JPEG-Kopie) und Fotos, die auf diesem Gerät schon eingereicht wurden.
   Oben erscheint die Liste „Sammlung“ mit dem Stand jedes Fotos. Ein aussortiertes Foto lässt sich dort trotzdem öffnen.
2. Jedes Foto ansehen, bei Bedarf schwärzen, dann unten in der festen Leiste **„Übernehmen und weiter“**.
   Art und Haken sind vorausgefüllt, die Position kommt aus dem Foto. Unbrauchbare Fotos „Überspringen“.
   Mit „Foto aufnehmen“ kommen weitere Fotos hinten in die Liste.
   Ist die automatische Prüfung eines übernommenen Fotos erst danach fertig und findet etwas Ungeschwärztes, stellt die
   Seite das Foto wieder auf „offen“ (Hinweis über der Liste): noch einmal öffnen, die Fläche ist dann gesetzt.
3. Am Ende in der Sammlung **„N Fotos einreichen“**: alle Fotos landen in einem Pull Request (ein Commit, die Fotos
   werden parallel hochgeladen, 25 Fotos dauern so nur wenige Sekunden).

**Höchstens 3 Fotos je Feuerwehr-Objekt** (Feuerwache: 5); für eigene Arten und „Foto“ gibt es keine Grenze. Die Zuordnung läuft nur über GPS: Fotos derselben Art im Umkreis von 30 m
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

### Prüferinnen und Ausnahmen pflegen (`reviewers.json`)

„Veröffentlichen“ prüft bei jedem Lauf **alle** Fotos neu, aber gegen den **Zeitpunkt der Freigabe**: Es zählt, wer
an dem Tag der Bewertung (bei Selbstfreigabe: des Merges) als Prüferin eingetragen war. Einträge darum nie löschen,
sondern mit `until` beenden (Datum JJJJ-MM-TT, Tag eingeschlossen, UTC):

```json
{
  "reviewers": ["anna", { "login": "bernd", "until": "2027-06-30" }],
  "selfApproval": { "anna": { "reason": "Aufbauphase", "since": "2026-12-06", "until": "2027-01-31" } }
}
```

- **Aufbauphase vorbei:** bei `selfApproval` ein `until` mit dem letzten gültigen Tag setzen. Alle bisher selbst
  freigegebenen Fotos bleiben öffentlich, neue brauchen eine zweite Person.
- **Jemand scheidet aus:** `until` an den Eintrag. Seine früheren Freigaben bleiben gültig.
- **Jemand kommt dazu:** neuer Eintrag, gern mit `since`.
- Gelöschter Eintrag = alle damit freigegebenen Fotos gelten als nicht freigegeben, „Veröffentlichen“ lässt sie aus
  (sie verschwinden aus dem öffentlichen Verzeichnis). Hat gar kein Foto mehr eine Freigabe, bricht der Lauf ab und
  ändert nichts: Dann ist meist `reviewers.json` kaputt.
- Löscht eine Prüferin ihr GitHub-Konto, zählen ihre Freigaben spätestens nach dem Verfall des Freigabe-Caches nicht
  mehr (GitHub zeigt sie als `ghost`). Dann die betroffenen Fotos (Protokoll von „Veröffentlichen“) neu freigeben lassen.

### Automatische Inhaltsprüfung

**Schon auf der Bearbeiten-Seite:** Gleich nach der Auswahl prüft die Seite jedes Foto im Hintergrund, mit denselben
Modellen wie der Check im Pull Request (etwa 3 Sekunden je Foto am Mac). Beim ersten Mal lädt sie dafür einmalig rund
130 MB Prüfmodelle von der Seite selbst, danach liegen sie im Browser. Das Foto verlässt dabei das Gerät nicht.
- Gefundene Gesichter, Personen und Kennzeichen sind beim Öffnen schon geschwärzt, **gelb umrandet**. Ein Fehlalarm
  (z. B. ein Schild): die Fläche antippen, dann ist sie weg.
- **Orange gestrichelt:** unsicher, z. B. Hydrantenkappen, die wie kleine Gesichter aussehen. Selbst ansehen.
- Ist ein Fund beim Übernehmen nicht geschwärzt, fragt die Seite nach: So würde das Foto bei der Veröffentlichung gesperrt.
- Ein anzügliches Foto lässt sich nicht übernehmen.
- Hausnummern, Namen und Klingelschilder erkennt die Prüfung nicht. Die bleiben Handarbeit.
- Klappt die Prüfung im Browser nicht (alter Browser, Modelle nicht ladbar), steht das über dem Foto; einreichen geht
  trotzdem, die Sperre ist der Check im Pull Request.

**Im Pull Request:** Jeder Pull Request wird zusätzlich automatisch geprüft: anzügliche Bilder, Gesichter, erkennbare Personen und
Kfz-Kennzeichen. Das Ergebnis steht **als Kommentar direkt im Pull Request**: eine Tabelle mit jedem eingereichten
Foto, Ergebnis (in Ordnung, Hinweis, gesperrt) und Grund, z. B. „Sperre: Kennzeichen (84 %, bei x=282 y=198)“ oder
„Datei: GPS-Position fehlt“. Der Kommentar wird bei jedem neuen Lauf aktualisiert. Scheitert der Lauf selbst (z. B. Netz
beim Installieren), steht dort „Die Prüfung lief nicht vollständig“: dann liegt es nicht an den Fotos, „Re-run jobs“.
Gesperrte Fotos sind zusätzlich im Reiter „Files changed“ an der Datei markiert.

- **Rot (Sperre):** Das Foto wird nicht veröffentlicht, auch nach dem Merge nicht (die Veröffentlichung prüft noch einmal).
  Stelle im Foto schwärzen und neu einreichen. Geschwärzte Flächen erkennt die Prüfung nicht mehr.
  Die übrigen Fotos werden trotzdem veröffentlicht. Der Lauf „Veröffentlichen“ bleibt grün, zeigt aber eine gelbe Warnung
  an jedem ausgelassenen Foto; die Zusammenfassung des Laufs listet Datei und Befund unter „Nicht veröffentlicht“.
  War das Foto schon öffentlich (z. B. nach einer strengeren Prüfung), verschwindet es dort beim selben Lauf.
- **Datei-Problem** (z. B. Foto kleiner als 640 px an der langen Seite, keine GPS-Position): Der Check im Pull Request
  wird rot. Wird trotzdem gemergt, lässt die Veröffentlichung nur dieses Foto aus, die übrigen erscheinen. Die
  Upload-Seite lehnt zu kleine Fotos schon beim Übernehmen ab.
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
  „Löschen“, bestätigen. Für veröffentlichte Fotos legt die Seite einen **Lösch-Pull-Request** an (Zweig `loeschen/…`,
  Titel „Löschen: … Fotos“) und mergt ihn gleich selbst: Wegnehmen braucht keine zweite Person, und jede Löschung ist
  als Pull Request nachvollziehbar. Gleicher Token wie beim Einreichen („Contents“ und „Pull requests“: Read and write).
  Ist `main` durch eine Regel geschützt, die eine Freigabe verlangt (Branch Ruleset „Require a pull request before
  merging“ mit Freigaben), bleibt der Lösch-Pull-Request offen: Die Seite zeigt den Link und markiert die Fotos mit
  „Löschung wartet auf Freigabe“. Eine zweite Person gibt ihn frei und mergt, erst dann verschwinden die Fotos.
  In der öffentlichen Fotogalerie führt „Foto löschen“ direkt hierher und wählt das betreffende Foto voraus; oben
  öffnet „Fotos verwalten und löschen“ die Liste für mehrere Fotos. Die Löschung wird erst nach Auswahl und Bestätigung ausgelöst.
  Ohne die Seite geht es auch bei GitHub: Datei öffnen → „…“ → „Delete file“ → „Create a new branch … and start a pull
  request“ → mergen.
  Nach dem nächsten Lauf ist das Foto aus dem öffentlichen Verzeichnis und dessen Geschichte entfernt. Im privaten Quell-Repo bleibt es in der Geschichte.
- **Dringend** (z. B. trotz Schwärzen ein Gesicht oder Kennzeichen erkennbar): wie oben löschen, **zusätzlich**
  beim GitHub-Support die Entfernung aus dem öffentlichen Repo beantragen („Remove sensitive data“, mit Repo-Name).
  GitHub räumt alte, nicht mehr verknüpfte Commits erst verzögert auf. Bis dahin ist das Foto nur über die genaue
  Commit-Kennung abrufbar, aber nicht über das Verzeichnis oder eine App.
  Wer das Verzeichnis vorher kopiert hat, behält seine Kopie. Das lässt sich bei öffentlichen Daten nie ganz ausschließen.

## Position eines Fotos korrigieren

Liegt der blaue Aufnahmepunkt falsch (z. B. auf der Wiese statt an der Straße):

1. Auf der Seite **„Meine Fotos“** aufs Foto tippen (Großansicht: Foto groß, Karte daneben, Blättern mit den Knöpfen, Pfeiltasten oder Wischen) und dort **„Position korrigieren“** wählen, (nur für veröffentlichte Fotos). Zum Löschen auswählen geht über das Kästchen unter dem Bild.
2. In der Karte das Fadenkreuz ziehen oder auf die richtige Stelle der Karte tippen. Der graue Ring zeigt die alte Position, rote Punkte die Objekte aus OpenStreetMap (z. B. Hydranten).
3. **„Position speichern“.** Die Seite schreibt die neue GPS-Position ins Foto (Bild, Blickrichtung und Datum bleiben) und legt einen Pull Request im Quell-Repo an (Zweig `position/…`).
4. Der Pull Request wird **nicht** automatisch gemergt: Wie jedes geänderte Foto braucht er die Freigabe einer zweiten Person. Danach läuft „Veröffentlichen“ und die Karte zeigt den neuen Ort.

Kürzer geht es aus der öffentlichen Fotoseite: Im großen Foto steht neben dem Bild eine Karte (blauer Punkt = Aufnahmeort,
roter Punkt = das Objekt aus den Kacheln von OpenFireMap). Ein Klick auf **„Position korrigieren“** macht aus dem blauen
Punkt ein Fadenkreuz; die roten Punkte bleiben stehen. Fadenkreuz ziehen (oder auf die Karte tippen), dann
**„Übernehmen und speichern …“**: „Meine Fotos“ öffnet die Großansicht mit der neuen Position schon eingetragen, dort nur noch
**„Position speichern“** (dort liegt das Token, die öffentliche Seite speichert selbst nichts). Mehr als 500 m vom alten
Punkt übernimmt die Seite nicht. Die roten Punkte setzen voraus, dass die Pipeline die Seite per CORS zulässt
(`https://ff-rollhofen.github.io` bzw. die Pages-Adresse der Wehr in der R2-CORS-Regel, für „Meine Fotos“ auch
`https://frnkmrz.github.io`); ohne Freigabe fehlt nur der rote Punkt.

Die Datei bekommt dabei einen neuen Namen und eine neue Kennung (beides hängt am Inhalt). Alte Links auf das Foto laufen darum ins Leere.

## Objekt auf der Karte setzen

Standest du weiter weg (z. B. bei einem Gebäude, Turm oder Teich), kannst du zusätzlich angeben, **wo das fotografierte Objekt steht**. Das Foto erscheint dann am Objekt statt an deinem Standort. Bei einem Hydranten aus wenigen Metern ist das nicht nötig.

Die Knöpfe dafür gibt es nur, wenn euer Verzeichnis es zulässt (`kinds` in `publisher.json`, siehe [Fotos einreichen](eigene-anwendungen.md#fotos-einreichen)).

**Bei einem neuen Foto (Bearbeiten-Seite):**

1. Bei der Karte neben „Tipp auf die Karte setzt:“ **„Objekt“** wählen.
2. Auf das Objekt tippen. Es erscheint eine orange Raute, eine gestrichelte Linie führt zur Kamera (blaues Fadenkreuz). Beide lassen sich ziehen.
3. Unter „4. Position“ steht, wie weit die Kamera entfernt war. Dort kannst du die Koordinaten auch eintippen oder das Objekt wieder entfernen.

**Bei einem veröffentlichten Foto („Meine Fotos“):**

1. Aufs Foto tippen und **„Objekt setzen“** wählen, bei vorhandenem Objekt „Objekt ändern“.
2. Auf der Karte auf das Objekt tippen, dann **„Objekt speichern“**. „Objekt entfernen“ nimmt die Angabe wieder heraus.
3. Es entsteht ein Pull Request (Zweig `position/…`), der wie eine Positionskorrektur auf die Freigabe einer zweiten Person wartet.

Kamera und Objekt dürfen höchstens 5 km auseinander liegen. Die Objektposition wird mit dem Foto öffentlich.

## Art eines Fotos ändern

Ist ein Foto falsch zugeordnet (z. B. als Hydrant statt als Feuerwache):

1. Auf der Seite **„Meine Fotos“** aufs Foto tippen und in der Großansicht **„Art ändern“** wählen.
2. Die richtige Art auswählen (zur Wahl stehen die Arten eures Verzeichnisses), **„Art speichern“**.
3. Bei einem **veröffentlichten** Foto entsteht ein Pull Request (Zweig `art/…`), der wie eine Positionskorrektur auf Freigabe wartet. Ein **eingereichtes** Foto wird direkt in seinem offenen Pull Request geändert; war der schon freigegeben, braucht er die Freigabe erneut.

Bild, Position und Datum bleiben gleich, nur Ordner und Dateiname ändern sich. Solange für ein Foto eine Änderung oder Löschung wartet, nimmt die Seite keine zweite an.

## Ort eines Fotos ändern

Unter welchem Ort ein Foto steht, bestimmt OpenStreetMap automatisch, je Feld von rund 100 m. Am Ortsrand kann das ein Weiler sein, zu dem das Foto nicht gehört. So änderst du es:

1. Auf der Seite **„Meine Fotos“** unter „Ordnen“ **„Nach Ort“** wählen, die Fotos ankreuzen (oder „Alle auswählen“ an der Gruppe) und unten **„Ort ändern“**. Für ein einzelnes Foto geht das auch in der Großansicht.
2. Den richtigen Ort aus der Liste wählen, **„Ort speichern“**. Zur Wahl stehen die Orte, die schon vorkommen, und je Gemeinde „ohne Ortsteil“. Eintippen ist nicht möglich.
3. Es entsteht ein Pull Request (Zweig `ort/…`), der nur die Datei `orte.json` ändert. Weitere Ortsänderungen kommen in denselben Pull Request, solange er offen ist.

Nach dem Mergen zeigt „Meine Fotos“ den neuen Ort nach dem Neuladen, die öffentliche Galerie nach der nächsten Veröffentlichung. Dafür muss die Werkzeug-Version (`ref`) in `check.yml` und `publish.yml` des Quell-Repos `orte.json` schon kennen.

Der Ort gilt für die Stelle, nicht für die einzelne Datei: also für alle Fotos im selben Feld, auch für künftige. Position und Bild bleiben gleich. Eingereichte Fotos bekommen ihren Ort erst mit der Veröffentlichung.

## Doppelte Fotos

Wird dasselbe Foto zweimal eingereicht (z. B. einmal einzeln und einmal in einer Sammlung), erkennt das der Lauf
„Veröffentlichen“. Doppelt ist ein Foto nur, wenn alles übereinstimmt: gleiche Art, exakt dieselben Aufnahmedaten
(Position, Blickrichtung, Genauigkeit, Datum) und fast gleicher Bildinhalt (auch wenn anders geschwärzt oder neu
gespeichert). Ein zweites, eigenes Foto derselben Stelle ist nie doppelt, auch wenn es ähnlich aussieht.
Veröffentlicht wird nur das zuerst eingereichte Foto, das spätere nicht.
Der Lauf und die Prüfung im Pull Request zeigen dazu eine Warnung „Doppeltes Foto“ an der Datei.
Das spätere Foto danach wie unter „Foto löschen“ aus dem Quell-Repo entfernen, damit es nicht liegen bleibt.

## Werkzeug-Version

Die Workflows `check.yml` und `publish.yml` laden das Werkzeug von `FrnkMrz/open-object-photos` über dieselbe feste
Commit-Kennung (40 Zeichen). Eine neue Version wird bewusst per Pull Request im Quell-Repo in beiden Workflows
übernommen. Scheitert „Veröffentlichen“ danach, lässt sich die Änderung mit „Revert“ zurücknehmen.

## Ungeschwärzte Altstände im Quell-Repo (Datenschutz)

**Warum alte Stände bleiben:** Das öffentliche Repo `fotos` wird bei jedem Lauf ohne Geschichte neu geschrieben; was
dort gelöscht oder nachgeschwärzt wird, ist danach weg. Das private Quell-Repo `fotos-quelle` dagegen behält jede
Fassung jedes Fotos in seiner Git-Geschichte, auch die vor dem Nachschwärzen (Beispiel: Kennzeichen in 4 Fotos, erst
mit Pull Request #12 geschwärzt). Sehen kann das nur, wer Zugriff auf das private Repo hat. Die Geschichte umzuschreiben
ist kein Routineschritt: Es ändert die Commit-Kennungen, und an ihnen hängt die Freigabe-Prüfung.

**Vorbeugen ist der eigentliche Schutz:**
- Vor dem Einreichen auf der Bearbeiten-Seite das ganze Bild ansehen, auch den Hintergrund; im Zweifel großzügig schwärzen.
- Die Prüferin sieht im Pull Request jedes Foto an, bevor sie freigibt. Rote Befunde der Inhaltsprüfung erst schwärzen,
  dann erneut einreichen (neuer Pull Request); den alten Pull Request ohne Merge schließen. Ein nie gemergter Zweig
  wird gelöscht und taucht in `main` nicht auf (GitHub räumt unverknüpfte Commits verzögert auf).
- Zweige werden nach dem Merge automatisch gelöscht (Einstellung „Automatically delete head branches“).
- Kreis der Personen mit Zugriff auf das Quell-Repo klein halten.

**Notfall: ein Foto muss ganz aus `fotos-quelle` verschwinden** (z. B. ein Gesicht in einer gemergten Fassung, und die
betroffene Person verlangt Löschung). Nur von einer Person mit Admin-Rechten, nach Absprache in der Wehr:
1. Foto normal löschen (Seite „Meine Fotos“ oder Pull Request). Der nächste Lauf nimmt es aus dem öffentlichen Repo.
   Bei Bedarf zusätzlich wie unter „Foto löschen → Dringend“ den GitHub-Support für das öffentliche Repo anschreiben.
2. Alle offenen Pull Requests vorher mergen oder schließen; niemand reicht währenddessen ein.
3. Geschichte des Quell-Repos bereinigen, z. B. mit `git filter-repo --invert-paths --path photos/<art>/<datei>.jpg`
   in einem frischen Klon, dann `git push --force --all` (Schutzregel für `main` dafür kurz lockern).
4. **Folge für die Freigabe-Prüfung:** Alle Commits ab dem ersten Auftauchen der Datei bekommen neue Kennungen. Ihre
   Fotos lassen sich keinem gemergten Pull Request mehr zuordnen, „Veröffentlichen“ lässt sie aus (Warnung, die
   Zusammenfassung listet sie) und nimmt sie aus dem öffentlichen Verzeichnis. Betroffen sind meist alle Fotos, die nach der gelöschten Datei dazukamen oder geändert wurden. Darum
   vorher die betroffenen Fotos über „Meine Fotos“ herunterladen; nach der Bereinigung sie dort löschen und über die
   Bearbeiten-Seite neu einreichen (neue Datei, neuer Pull Request), von einer zweiten Person freigeben und mergen
   lassen. Den Freigabe-Cache unter „Actions → Caches“ löschen. Bis dahin fehlen diese Fotos im öffentlichen
   Verzeichnis; die übrigen bleiben.
5. Beim GitHub-Support die Entfernung der alten Commits aus dem Quell-Repo beantragen („Remove sensitive data“, mit den
   alten Commit-Kennungen): Ohne das sind sie über die genaue Kennung noch eine Weile abrufbar. Alle Klone auf
   Rechnern von Mitgliedern löschen und neu klonen.

## Impressum und Datenschutz

Die öffentliche Übersichtsseite (`https://<konto>.github.io/fotos/`) zeigt neben „Meldungen“ und im Seitenfuß Links zu
Impressum und Datenschutzerklärung, wenn sie in `publisher.json` stehen:

```json
{
  "publisher": "Freiwillige Feuerwehr Musterdorf",
  "contact": "fotos@ff-musterdorf.example",
  "license": "CC0-1.0",
  "licenseUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "imprintUrl": "https://www.ff-musterdorf.example/impressum",
  "privacyUrl": "https://www.ff-musterdorf.example/datenschutz"
}
```

- Beide Felder sind freiwillig, aber für eine öffentliche Seite einer Wehr oder eines Vereins in Deutschland zu empfehlen.
  Meist genügen die Seiten der eigenen Webseite.
- Nur vollständige `https://`-Adressen; `http://`, `javascript:` und Ähnliches lehnt der Lauf „Veröffentlichen“ ab.
- Die Datenschutzerklärung sollte das Fotoverzeichnis kurz erwähnen: Hosting über **GitHub Pages** (GitHub Inc., USA;
  GitHub speichert beim Abruf technische Daten wie die IP-Adresse), Kartenkacheln von `tile.openstreetmap.org` sowohl in den
  Fotodetails sowie in der Bearbeiten-Seite (dort werden beim Öffnen eines Fotos OpenStreetMap-Kartenkacheln und nahe Objektpunkte aus der OpenFireMap-Pipeline für den sichtbaren Kartenausschnitt geladen),
  welche Daten die Fotos enthalten (Position, Datum, keine Personen), Lizenz und der **Melde- und Löschweg** (Kontaktadresse
  aus `publisher.json`, Löschung über das Quell-Repo, siehe „Foto löschen“).

In der Bearbeiten-Seite zeigt ein blaues, verschiebbares Fadenkreuz die Kameraposition. Passende Objekte in der Nähe aus den OpenStreetMap-Daten erscheinen mit denselben Symbolen wie auf OpenFireMap (z. B. „U“ für Unterflurhydrant, „O“ für Überflurhydrant), falls sie dort erfasst und in der Pipeline verfügbar sind. Die Symbole sind Orientierungshilfen und können fehlen oder veraltet sein. OpenStreetMap und die OpenFireMap-Pipeline erhalten beim Laden der Karte die IP-Adresse und den abgefragten Kartenausschnitt; das Foto wird dafür nicht übertragen.

## Meldungen von außen

Die Kontaktadresse aus `publisher.json` steht in jedem Manifest. Meldet jemand ein Problem mit einem Foto, wie unter „Dringend“ löschen.
