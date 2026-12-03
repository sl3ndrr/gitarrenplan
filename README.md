# Gitarrenplan

Eine browserbasierte, druckfreundliche Übersicht für Gitarrenunterricht. Pläne, Gruppen und Teilnehmende werden ausschließlich im Local Storage des jeweiligen Browsers gespeichert. Es gibt keinen Server und keine Runtime-Abhängigkeiten.

## Funktionen

- Pläne anlegen, duplizieren, leeren und zurücksetzen
- Unterrichtstag und Raum einmal pro Plan festlegen. Gruppen behalten ihre manuelle Reihenfolge, bis du nach Uhrzeit sortierst.
- Betreuungsregeln pro Gruppe mit individuellen Regeln und Hinweisen pro Kind
- Teilnehmende im Editor, direkt in der Gruppe oder zeilenweise aus der Zwischenablage hinzufügen
- Gruppen und Teilnehmende mit der Maus ziehen oder über die Aktionsmenüs verschieben
- Bis zu zehn Änderungen rückgängig machen und wiederholen
- Alle Pläne als JSON sichern, bei einem Import hinzufügen oder komplett ersetzen
- A4-Betreuungsübersicht, Gruppenplan, Wochenübersicht und Anwesenheitsliste im Hoch- oder Querformat
- Zoom, Seitenauswahl, Doppelseite und Übersicht mit Belegung, Duplikaten, Zeitkonflikten und Sicherungsstatus

## Projektstruktur

~~~text
gitarrenplan/
├── index.html                  # Semantisches Dokument und Einstiegspunkt
├── css/
│   ├── tokens.css              # Farben, Abstände und gemeinsame Designwerte
│   ├── base.css                # Reset, Dokumentbasis, Fokus und Buttons
│   ├── editor.css              # Editor, Aktionen, Dialog und Toasts
│   ├── preview.css             # Semantische Bildschirm-/Dokumentvorschau
│   ├── print.css               # Physisches Seitenformat und Druck-Shell
│   ├── print-layout.css        # Gemeinsame Regeln für Druck und genaue Vorschau
│   ├── motion.css              # Bewegungen bei erlaubter Animation
│   ├── workspace.css           # Bedienelemente, Gruppenkarten und Dunkelmodus
│   ├── care.css                # Gemeinsames Papierlayout der Betreuungsübersicht
│   └── responsive.css          # Bildschirm-Breakpoints und reduzierte Bewegung
├── js/
│   ├── app.js                  # Initialisierung und Zusammensetzen der Anwendung
│   ├── config.js               # Konfiguration und Standardwerte
│   ├── state.js                # Gekapselter Store, Dispatch, Undo, Redo und Mehrtab-Schutz
│   ├── commands.js             # Fachliche Command-Handler
│   ├── storage.js              # Migration und Phase-1-Adapter
│   ├── persistence.js          # Fehlerisolierte Lese-/Schreiboperationen
│   ├── normalization.js        # Zentrale Validierung des Datenvertrags
│   ├── pagination.js           # Reine 2×2-/2×3-Paginierung für A4
│   ├── utils.js                # Reine Hilfsfunktionen
│   ├── print-formats.js        # Wochenübersicht und Anwesenheitsliste
│   ├── care-print.js           # Gemessene Paginierung und Ausgabe der Betreuungsübersicht
│   ├── group-editor.js         # Bearbeitbare Gruppenkarten
│   ├── render.js               # Erzeugt die Planseiten und Auswahlfelder
│   ├── ui/
│   │   ├── feedback.js         # Modal- und Toast-Komponenten
│   │   ├── motion.js           # FLIP, Ein- und Ausblenden
│   │   └── text-edit.js        # Debounce und gruppierte Text-Undo-Schritte
│   └── features/
│       ├── backup-notices.js   # Rohdatenhinweise, Sicherungsdatum und Erinnerung
│       ├── bulk-entry.js       # Vorschau der Sammelerfassung
│       ├── drag-drop.js        # Native Mausaktionen
│       ├── overview.js         # Belegung, Konflikte und Druckprüfung
│       ├── data-transfer.js    # JSON-Import und -Export
│       ├── editor.js           # Formularfelder der Planverwaltung
│       ├── history.js          # Undo-Verlauf
│       ├── lifecycle.js        # Print/Pagehide/Storage-Listener
│       ├── plan-actions.js     # Plan-Dialoge und Commands
│       ├── schedule-actions.js # Gruppen-, Teilnehmende- und Inline-Events
│       └── workspace.js        # Bildschirm-Skalierung und Editorbereiche
├── scripts/                    # Prüfung und Rendering der Beispiel-PDFs
├── tests/                      # Vitest-/jsdom-, Browser- und PDF-Regressionstests
└── docs/                       # Datenvertrag und Architektur
~~~

Für spätere Bilder, Logos oder andere statische Dateien kann ein Ordner namens assets direkt im Projektstamm angelegt werden. Da Git leere Ordner nicht versioniert, wird er erst dann eingecheckt, wenn er Inhalt hat.

## Lokal starten

Die Anwendung benötigt keinen Build-Schritt und keine Paketinstallation. Starte im Projektordner einen lokalen Webserver:

~~~bash
python3 -m http.server 8000
~~~

Anschließend im Browser öffnen:

~~~text
http://localhost:8000
~~~

Ein lokaler Server ist für JavaScript-Module nötig; das Öffnen der HTML-Datei per Dateipfad ist nicht vorgesehen.

Qualitätssicherung nutzt ausschließlich Dev-Abhängigkeiten:

~~~bash
npm install
npx playwright install chromium
npm run lint
npm run test:unit
npm run test:browser
npm run test:pdf
# oder vollständig:
npm run test:all
~~~

## Daten und Datenschutz

Die Namen der Teilnehmenden sind personenbezogene Daten. Der Browser speichert
sie lokal. Local Storage gilt für den gesamten Origin. Auf `nutzer.github.io`
teilen sich daher alle Projektseiten dieses Kontos den Speicher. Nutze für
Unterrichtsdaten möglichst eine eigene Domain für diese Anwendung.

Im Menü **Plan** lädt **Exportieren** alle Pläne als JSON-Sicherung in
Exportversion 4 herunter. Die Datei enthält auch Unterrichtstag, Raum und
Betreuungsdaten. Mit **Importieren** kannst du gesicherte Pläne hinzufügen
oder den Bestand ersetzen.
Ein versehentliches Ersetzen kannst du rückgängig machen. Die Anwendung zeigt
den letzten Export und erinnert nach zwölf weiteren Änderungen an eine Sicherung.

Bei beschädigten Daten erhältst du einen Hinweis mit einem Download der
Rohdaten. Ein neueres Speicherformat bleibt erhalten, und Speichern ist bis
zur Verwendung einer passenden App-Version gesperrt.

**Drucken / PDF** gibt das gewählte Ausgabeformat über den Browserdruck aus.
Für eine bearbeitbare Sicherung verwendest du **Exportieren**.

## Unterricht und Betreuung

Wähle unter **Unterricht** einen Wochentag und trage den Raum ein. Du kannst
einen unvollständigen Entwurf speichern. Neue Gruppen bekommen ihre Uhrzeit
und auf Wunsch eine Bezeichnung. In der Gruppenkarte übernimmt **Zeit
übernehmen** Beginn und Ende gemeinsam. **Nach Uhrzeit sortieren** ändert
die Reihenfolge ausdrücklich.

Öffne **Zeit und Betreuung bearbeiten**, um für eine Gruppe die Regel und
einen kurzen Zusatz einzutragen. In der Kinderzeile siehst du Name, Klasse
und vorhandene Ausnahmen. Öffne die Zeile per Klick oder Enter, um die
Angaben direkt zu bearbeiten. Ein Kind folgt der Regel seiner aktuellen
Gruppe. Seine eigene Regel und sein Hinweis bleiben beim Gruppenwechsel erhalten.

Neue Pläne öffnen mit der **Betreuungsübersicht**. Schalte
**Betreuungshinweise anzeigen** aus, um aus denselben Daten einen Aushang
zu drucken. Die Option erscheint bei der Betreuungsübersicht und gilt für
die Papieransicht und die mobile Liste. Der Plan merkt sich die Auswahl.
Alle Angaben bleiben in der Gruppenkarte und in der JSON-Sicherung erhalten.
**Notizspalte anzeigen** steuert die freie Schreibfläche unabhängig davon.

Bei alten Plänen mit mehreren oder ungeklärten Unterrichtstagen zeigt der
Plankopf die betroffenen Gruppen und ihre ursprünglichen Angaben. Wähle
einen Zieltag, trage den Unterrichtsraum ein und bestätige **Auf einen
Unterrichtstag umstellen**. Du kannst die Umstellung in einem Schritt
rückgängig machen.

## A4-Drucklayout und Fortsetzungen

Die Betreuungsübersicht setzt zwei unterschiedlich hohe Gruppenkarten pro
Zeile in Planreihenfolge. Sie misst die Zeilen in der tatsächlichen
Papierbreite. Passt eine Gruppe nicht auf eine Seite, trennt sie zwischen
Kindern und wiederholt Gruppenkopf und sichtbare Gruppenregel mit dem
Zusatz **Fortsetzung**. Eine einzelne letzte Karte behält ihre Spaltenbreite.

Der Gruppenplan behält das feste 2×2-Raster bis vier logische Gruppen.
Ab fünf Gruppen verwendet er auf allen Seiten ein 2×3-Raster. Die
Wochenübersicht zeigt mindestens die fünf Werktage und fasst längere
Namenslisten zusammen. Die Anwesenheitsliste bietet 8 bis 12 Datumsspalten.
Die gespeicherte Ausgabe bestehender Pläne bleibt ausgewählt.

Vor dem Öffnen des Druckdialogs übernimmt **Drucken / PDF** offene
Texteingaben und prüft die Seitenbegrenzungen. Das Papier bleibt im
Dunkelmodus des Arbeitsplatzes hell. Die Betreuungsübersicht verwendet
im Hochformat A4 mit 10 mm Seitenrändern.

Benachbarte Slots desselben Tages erhalten eine gemeinsame Tagesüberschrift. Bei gemischten Tagen bleiben beide Beschriftungen erhalten; die manuelle Gruppenreihenfolge wird nicht geändert. Tagesfarben haben auch bei freien Tagesnamen eine neutrale Rückfallfarbe.

Die Belegung zeigt `Teilnehmendezahl / max(Teilnehmendezahl, Mindest-Zeilen) Plätze`. Mindest-Zeilen sind keine Obergrenze. Die Kennzahlen zählen logische Gruppen und Teilnehmende jeweils einmal, unabhängig von Fortsetzungssegmenten.

Unter **Ansicht** zeigt **Genau so wird gedruckt** das gewählte Format
mit den Druckregeln. Das Menü enthält auch Zoom und Ausrichtung.
**Bearbeiten** und **Vorschau** wechseln auf schmalen Bildschirmen zwischen
den Arbeitsbereichen. In der Betreuungsübersicht zeigt **Liste** die
Gruppen einspaltig in lesbarer Größe. **Druckansicht** zeigt die A4-Seiten.
Auf größeren Geräten stehen Editor und Papier
nebeneinander. **Übersicht & Prüfung** führt von einem Befund zur
zugehörigen Gruppenkarte. Zoom und Dunkelmodus merkt sich dein Browser.

| Kürzel | Aktion |
| --- | --- |
| N | Neue Gruppe |
| S | Zur Namenseingabe |
| Strg/Cmd+Z | Rückgängig |
| Strg/Cmd+Umschalt+Z | Wiederholen |
| Strg/Cmd+P | Eingaben speichern und Druck prüfen |
| Strg/Cmd mit +, − oder Mausrad in der Vorschau | Zoomen |
| ? | Hilfe zu Tastenkürzeln |

Das Druckkürzel greift auch während der Eingabe. Wenn der Druck über
das Browsermenü gestartet wird, kann der Browserdialog nicht von der App
unterbrochen werden. Eine Überlaufmeldung erscheint dann nach dem Schließen.

GitHub Actions führt Lint, Unit- und Browser-Tests sowie den PDF-Test aus.
Die Prüfbelege enthalten Bildschirmansichten von 375 bis 3440 px und die
Druckbeispiele. Für `npm run test:pdf` müssen `pdfinfo`, `pdftotext` und
`pdftoppm` von Poppler im Suchpfad liegen. Playwright startet standardmäßig
einen lokalen Python-Webserver. Mit `GITARRENPLAN_TEST_URL` kann die Suite
einen bereits laufenden Testserver verwenden. Für den
historischen Vorher-Vergleich benötigt der Browser-Test Commit `d6898a3`
in der lokalen Git-Historie.

## Auf GitHub veröffentlichen

Die App ist eine rein statische Website und kann direkt über GitHub Pages ausgeliefert werden. In den Repository-Einstellungen unter Pages den Branch main und den Ordner /(root) wählen.

## Mitwirkende

[<img src="https://avatars.githubusercontent.com/u/267193182?s=64&v=4" width="32" height="32" alt="Codex-Profilbild">](https://github.com/codex)

[Codex](https://github.com/codex) hat zu diesem Projekt beigetragen.
