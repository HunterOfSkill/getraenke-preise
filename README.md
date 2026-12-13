# Getränke-Preise

Persönliche Preis-App für den Getränkekühlschrank. Zeigt für jedes Getränk den
günstigsten Preis über alle hinterlegten Links (Amazon inkl. aller Verkäufer,
Joybuy, andere Shops), mit Preisverlauf. **Rot = teurer, Grün = günstiger** als beim
letzten Update. Aktualisiert sich jeden Morgen automatisch.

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

## Getränke verwalten

Alles über Knöpfe in der App (öffnet ein kurzes GitHub-Formular):

- **+ Getränk**: Name, Packungsgröße und Links (einer pro Zeile). Ohne Link sucht die App
  selbst auf Amazon und schlägt passende Angebote vor.
- **+ Link hinzufügen** (in „Alle Angebote“): weiteren Shop-Link zu einem Getränk.
- **Übernehmen** bei einem Vorschlag: den gefundenen günstigeren Artikel mitverfolgen.
- **Getränk entfernen**: unten auf der Seite.

Nach dem Absenden trägt ein Bot das Getränk ein und schließt das Issue. Der Raspberry Pi holt die Preise dafür innerhalb von 30 Minuten.

## Wie die Preise geholt werden

- Läuft auf dem **Raspberry Pi** (`pi/run.sh`): täglich 6:23 Uhr alle Preise, alle 30 Minuten
  neu eingetragene Getränke. Einrichtung: `curl -fsSL https://raw.githubusercontent.com/HunterOfSkill/getraenke-preise/main/pi/setup.sh | bash`
- Protokoll auf dem Pi: `tail -50 ~/getraenke-preise.log`
- **Amazon**: Produktseite + Liste „Alle Angebote“ → günstigster Neuware-Preis inkl. Versand.
  Lieferadresse wird auf die PLZ aus `config.json` gesetzt.
- **Joybuy / andere Shops**: Preis aus den Produktdaten der Seite.
- **Montags** wird zusätzlich nach neuen, günstigeren Angeboten gesucht (gleiche Packungsgröße).
- Wird ein Shop an einem Tag blockiert, bleibt der letzte Preis stehen (mit ⚠-Hinweis).

## Dateien

| Datei | Inhalt |
|---|---|
| `drinks.json` | Deine Getränkeliste mit Links |
| `data/prices.json` | Preise und Verlauf (schreibt der Bot) |
| `config.json` | GitHub-Name, Repo-Name, PLZ |
| `scripts/update.mjs` | Holt die Preise |
| `scripts/issue.mjs` | Verarbeitet die Formulare |
