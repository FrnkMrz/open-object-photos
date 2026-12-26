# GitHub-Anmeldung für Open Object Photos

Die private GitHub App **Open Object Photos Rollhofen** ist nur auf
`ff-rollhofen/fotos-quelle` installiert. Inhalte und Pull Requests benötigen Schreibzugriff.
Die Anmeldung erfolgt im Namen des Benutzers mit dessen eigenen Rechten.
Webhooks sind aus. Die Registrierung ist bereits abgeschlossen.

## Betrieb

Im Verzeichnis `worker` mit dem passenden Cloudflare-Konto anmelden und
`npx wrangler@4.177.0 deploy --config wrangler.jsonc` ausführen.
`GET /health` meldet nur, ob beide Secrets vorhanden sind.
Zum Wechseln ein neues GitHub App Client Secret anlegen, über
`npx wrangler@4.177.0 secret put CLIENT_SECRET` hinterlegen, die Anmeldung testen
und das alte Secret bei GitHub löschen. Keine Geheimnisse in den Client oder ins Git schreiben.
Die Installation lässt sich in den Organisationseinstellungen sperren oder entfernen.

Für eine **neue** Installation zuerst eigene Organisation, Namen, Worker-Host,
App-Origin und Rücksprung in den beiden Skripten und Wrangler anpassen. Einen eigenen
Worker mit Durable Object bereitstellen. Dann einmalig `node register.mjs` starten,
die lokale URL öffnen und als Organisationsadmin bestätigen. Der lokale Helfer überträgt
CLIENT_ID und CLIENT_SECRET über die Standardeingabe an Wrangler. Den generierten
privaten Schlüssel benötigt dieser Ablauf nicht. Nur das gewünschte Repo auswählen,
ablaufende Benutzer-Tokens aktiviert lassen und App-CSP und Zielprüfung anpassen.
[GitHub-Manifest](https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-from-a-manifest)

## Übergabe

Die App sendet eine zufällige PKCE-S256-Challenge per Formular an /begin.
Der Worker bindet sie mit einem zehn Minuten gültigen HttpOnly-Cookie an den
OAuth-State. /callback prüft beides und hinterlegt den Code maximal drei Minuten
zur einmaligen Abholung. Die Rückleitung auf /#photo-return enthält keine Zugangsdaten.
Der Ausgangsbrowser sendet den geheimen Verifier an /finish. Bei 202 steht die Antwort
noch aus, bei 403 ist die Anmeldung gescheitert. Nur bei Erfolg gibt der Worker
den kurzlebigen Benutzerzugang zurück. Er speichert keine Tokens und verwirft den
Refresh-Token. Keine Request-URLs, Bodies oder Cookies protokollieren.
Fotos gehen direkt an GitHub. Bei getrennten iOS-Fenstern muss die ursprüngliche
App eventuell wieder in den Vordergrund geholt werden.
[GitHub-Benutzerzugang](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app)

## Fehler beim Rücksprung

Bei `/finish` mit Status 502 unterscheidet der Worker einen fehlgeschlagenen
Abruf (`exchange_unreachable`), eine HTTP-Fehlerantwort (`exchange_http`
mit Statusnummer) und unlesbares JSON (`exchange_format`). Er sendet das
Formular an GitHub explizit URL-kodiert mit eigener Client-Kennung.
Für die Diagnose nur den Fehlernamen und die Statusnummer verwenden.
Keine Anmeldecodes, URLs mit Parametern, Cookies oder Token protokollieren.
Nach einem Fehler die Anmeldung neu starten, da der Code nur einmal gilt.

Beim Token-Austausch nutzt der Worker `redirect: 'manual'`. Damit folgt er
keiner Weiterleitung und behandelt auch 3xx als Fehler. Der Modus `error`
wird mit dem eingestellten Kompatibilitätsdatum ohne Zusatzflag abgelehnt.
