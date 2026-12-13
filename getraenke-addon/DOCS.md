# Getränke-Preise

Holt jeden Morgen die Preise aller Getränke aus der Getränke-App und lädt sie zu GitHub hoch.

**Beim ersten Start** steht im Reiter **Protokoll** ein Schlüssel (Zeile beginnt mit `ssh-ed25519`).
Den einmal bei GitHub eintragen (Link steht im Protokoll, Haken bei „Allow write access“).
Danach läuft alles von selbst.

- **uhrzeit**: wann täglich alle Preise geholt werden (Standard 06:23).
- Neu eingetragene Getränke werden alle 30 Minuten abgerufen.
