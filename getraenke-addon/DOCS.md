# Getränke-Preise

Holt die Preise aller Getränke aus der Getränke-App und lädt sie zu GitHub hoch: morgens alles,
tagsüber (7–23 Uhr) etwa jede Stunde alle Preise neu.

**Beim ersten Start** steht im Reiter **Protokoll** ein Schlüssel (Zeile beginnt mit `ssh-ed25519`).
Den einmal bei GitHub eintragen (Link steht im Protokoll, Haken bei „Allow write access“).
Danach läuft alles von selbst.

- **uhrzeit**: wann täglich alle Preise geholt werden (Standard 06:23).
- Neu eingetragene Getränke werden alle 30 Minuten abgerufen.
- Tagsüber ruft es etwa stündlich alle Preise neu ab (einstellbar mit `preiseAlleMinuten` in der
  `config.json` des Repos, `0` = aus). Blockiert Amazon, pausiert das für 6 Stunden.
- **benachrichtigung**: Wer eine Nachricht bekommt, wenn ein Getränk günstig ist („🛒 Jetzt kaufen“).
  - `alle` (Standard): alle Handys, auf denen die Home-Assistant-App angemeldet ist
  - `aus`: keine Benachrichtigungen
  - bestimmte Handys, z. B. `mobile_app_mein_iphone` (mehrere mit Komma). Die Namen stehen in
    Home Assistant unter *Entwicklerwerkzeuge → Aktionen*, wenn man nach `mobile_app` sucht.

  Zwischen 22 und 8 Uhr kommt nichts, dann erst morgens um 8. Jedes Angebot wird nur einmal gemeldet,
  noch einmal nur, wenn es um mindestens 50 Cent günstiger wird.
