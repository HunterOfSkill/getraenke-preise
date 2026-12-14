# Getränke-Preise

Persönliche Preis-App für den Getränkekühlschrank. Zeigt für jedes Getränk den
günstigsten Preis über alle hinterlegten Links (Amazon inkl. aller Verkäufer,
Joybuy, andere Shops), mit Preisverlauf. **Rot = teurer, Grün = günstiger** als beim
letzten Update. Aktualisiert sich automatisch: morgens alle Preise samt Suche nach günstigeren
Angeboten, tagsüber (7–23 Uhr) etwa jede Stunde alle Preise.

## Einmalig einrichten

1. **Settings → Pages**: Unter *Build and deployment* bei *Source* „Deploy from a branch“,
   Branch `main`, Ordner `/ (root)` wählen → *Save*.
   Nach 1–2 Minuten ist die App unter `https://hunterofskill.github.io/getraenke-preise/` erreichbar.
2. **Settings → Actions → General**: ganz unten bei *Workflow permissions*
   „Read and write permissions“ wählen → *Save*.
3. **Zweite Person** (optional): *Settings → Collaborators → Add people*. Dann kann sie auch
   Getränke hinzufügen. Zum reinen Anschauen reicht der Link.
4. **Als App aufs Handy**: Seite öffnen →
   iPhone: Teilen → „Zum Home-Bildschirm“ · Android: Menü ⋮ → „App installieren“.
   Bei jedem Öffnen prüft die App kurz, ob es neue Preise oder eine neue App-Version gibt
   (Meldung unten: „Alles aktuell“ / „Neue Preise geladen“). Neue Versionen laden sich von selbst.

## Getränke verwalten

Alles über Knöpfe in der App (öffnet ein kurzes GitHub-Formular):

- **+ Getränk**: Name, Packungsgröße und Links (einer pro Zeile). Ohne Link sucht die App
  selbst auf Amazon und übernimmt den passenden Artikel automatisch.
- **+ Link hinzufügen** (in „Alle Angebote“): weiteren Shop-Link zu einem Getränk.
- **🎯 Wunschpreis** (auf der Karte): Preis eintippen → das Formular ist schon ausgefüllt, nur noch absenden.
  Bis der Bot ihn eingetragen hat, steht „⏳ wird gespeichert“ daneben.
- **Getränk entfernen**: unten auf der Seite.

**Sonstiges** (keine Getränke): In `drinks.json` mit `"extra": true` eingetragen, stehen sie in der App
immer ganz unten in einem eigenen Bereich. Verfolgt wird nur der eingetragene Link: ohne Suche nach
Alternativen und ohne Preis pro Liter. Mit `"autoName": true` übernimmt der Pi beim ersten Abruf einen
kurzen Namen aus dem Amazon-Titel. Kurzlinks wie `amzn.eu/d/…` löst er auf und speichert nur den sauberen Artikel-Link.

Nach dem Absenden trägt ein Bot die Änderung ein und schließt das Issue. Der Raspberry Pi holt die Preise für neue Getränke und Links innerhalb von 30 Minuten.

## Wie die Preise geholt werden

- Läuft als **Home-Assistant-Add-on** auf dem Raspberry Pi (`getraenke-addon/`): täglich 6:23 Uhr alle
  Preise, alle 30 Minuten neu eingetragene Getränke, tagsüber (7–23 Uhr) etwa stündlich alle Preise
  (`preiseAlleMinuten` in `config.json`, `0` = aus). Zeigt Amazon ein Captcha, pausiert das stündliche
  Abrufen 6 Stunden – Captchas werden nie umgangen. Einrichtung: in Home Assistant unter
  *Einstellungen → Add-ons → Add-on Store → ⋮ → Repositories* diese Repo-URL hinzufügen und
  „Getränke-Preise“ installieren. Protokoll im Reiter *Protokoll* des Add-ons.
- Ohne Home Assistant (normales Raspberry Pi OS): `curl -fsSL https://raw.githubusercontent.com/HunterOfSkill/getraenke-preise/main/pi/setup.sh | bash`
- **Amazon**: Produktseite + Liste „Alle Angebote“ → günstigster Neuware-Preis inkl. Versand.
  Der Pi ist nicht angemeldet; Amazon zeigt ihm „GRATIS Lieferung für qualifizierte Erstbestellung“.
  Deshalb gilt: Verschickt Amazon, ist der Versand mit Prime gratis (`prime` in `config.json`);
  verschickt der Händler selbst, steht in der App „zzgl. Versand“ (den Betrag zeigt Amazon erst angemeldet).
  Angebote ohne Liefertermin zählen nicht: Die führt Amazon in der Liste, man kann sie aber nicht bestellen.
  Als bester Preis zählen nur Amazon selbst und Händler mit mindestens 80 % positiven Bewertungen
  (`minBewertung` in `config.json`). Ist ein schlechter bewerteter Händler günstiger, steht das als
  Hinweis in der Karte. Gibt es ein Getränk nur bei solchen Händlern, zeigt die Karte den Preis mit ⚠.
  Lieferadresse wird auf die PLZ aus `config.json` gesetzt.
- **Joybuy / andere Shops**: Preis aus den Produktdaten der Seite.
- **Einmal am Tag** sucht der Pi nach günstigeren Angeboten derselben Sorte und Packungsgröße
  und verfolgt sie automatisch mit (höchstens 3 zusätzliche pro Getränk; was 3 Tage lang nicht
  lieferbar ist, fliegt wieder raus). Selbst eingetragene Links bleiben immer.
- **Preisverlauf**: Jede Karte zeigt den Verlauf des besten Preises (ein Punkt pro Tag) und
  verlinkt den Langzeit-Verlauf bei Keepa.
- **Kaufempfehlung** („🛒 Jetzt kaufen“, oben in der App und auf der Karte): Ein Getränk wird
  empfohlen, wenn sein Preis bei einem gut bewerteten Händler
  - mindestens 10 % (und 1 €) unter dem üblichen Preis liegt (Median der letzten 90 Tage), oder
  - so niedrig ist wie seit Beginn des Verlaufs nicht (mindestens 5 % unter dem üblichen Preis), oder
  - unter dem **🎯 Wunschpreis** liegt (gilt für alle Handys).

  Den üblichen Preis kennt die App nach einer Woche Preisverlauf, mit Wunschpreis geht es sofort.
- **Benachrichtigung**: Das Home-Assistant-Add-on schickt über die Home-Assistant-App eine Mitteilung,
  sobald ein Getränk empfohlen wird – einmal pro Angebot, noch einmal nur, wenn es um mindestens
  50 Cent günstiger wird, und nicht zwischen 22 und 8 Uhr. Antippen öffnet die Karte in der App.
  Einstellbar in der Add-on-Konfiguration (`benachrichtigung`: `alle`, `aus` oder bestimmte Geräte).
- Wird ein Shop an einem Tag blockiert, bleibt der letzte Preis stehen (mit ⚠-Hinweis).

## Dateien

| Datei | Inhalt |
|---|---|
| `drinks.json` | Deine Getränkeliste mit Links und Wunschpreisen |
| `scripts/version.mjs` | App-Version für die Admin-Ansicht. Bei jeder Code-Änderung `node scripts/bump-version.mjs` ausführen |
| `data/prices.json` | Preise und Verlauf (schreibt der Bot) |
| `config.json` | GitHub-Name, Repo-Name, PLZ |
| `scripts/update.mjs` | Holt die Preise |
| `scripts/issue.mjs` | Verarbeitet die Formulare |
| `scripts/notify.mjs` | Benachrichtigung über Home Assistant, wenn etwas günstig ist |
