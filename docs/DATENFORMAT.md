# Datenformat und Grenzen

Die Anwendung speichert den vollständigen Zustand atomar unter
`gitarrenunterricht_state_v3`. Das Objekt hat diese Form:

```json
{
  "version": 5,
  "revision": 12,
  "updatedAt": "2026-09-04T12:00:00.000Z",
  "plans": [
    {
      "id": "plan-klee",
      "name": "Gitarrenunterricht",
      "meta": { "scheduleMode": "single", "day": "Freitag", "room": "Klangraum 4" },
      "layout": { "output": "care", "showCareInstructions": true },
      "groups": []
    }
  ],
  "activePlanId": "plan-klee"
}
```

Ein Commit normalisiert und validiert zunächst eine Kopie des aktuellen
Zustands. Erst danach wird der vollständige Zustand mit genau einem
`localStorage.setItem` geschrieben. Schlägt Validierung, Serialisierung oder
Speicherung fehl, bleibt der Laufzeit-Zustand unverändert.

Jeder erfolgreiche lokale Schreibvorgang erhöht `revision` und aktualisiert
`updatedAt`. Vor einem Write wird ein bereits gespeicherter neuerer Zustand
erkannt. Valide neuere Zustände aus dem `storage`-Event werden automatisch
übernommen, solange keine lokale Texteingabe offen ist; andernfalls wird eine
explizite Konfliktentscheidung verlangt.

## Plan-Gestaltung

Jeder Plan kann zusätzlich zur `meta`-Struktur eine planweite
`appearance`-Struktur enthalten:

```json
{
  "colorIntensity": 100,
  "showOccupancy": true,
  "titleBoxPadding": 20
}
```

- `colorIntensity` ist ein ganzzahliger Prozentwert von 0 bis 100.
- `showOccupancy` steuert die Belegungsanzeige in sämtlichen Gruppen des Plans.
- `titleBoxPadding` ist der vertikale Innenabstand der Titel-Farbbox in Pixeln
  und liegt zwischen 0 und 48.

Fehlende Gestaltungswerte werden beim Laden alter Daten mit den Standardwerten
ergänzt; dadurch bleiben bestehende Sicherungen ohne Migration nutzbar.

## Unterrichtstag, Raum und Gruppen

Der Plankopf wird in `plan.meta` gespeichert. `location` bleibt der freie
Ort oder die Einrichtung. `room` ist der Unterrichtsraum. `day` ist ein
deutscher Wochentagsname von Montag bis Sonntag oder leer. `contact`
enthält den optionalen Kontakt zur Lehrkraft. Leere Kopfdaten sind zulässig.

Im Modus `meta.scheduleMode: "single"` beziehen alle Gruppen den Tag und
Raum aus dem Plankopf. Ein alter Plan mit mehreren oder ungeklärten Tagen
verwendet `"legacy"`. In diesem Modus hält jede Gruppe ihre ursprüngliche
Tagesangabe in `day`. Für Anzeige und Zeitprüfung werden gebräuchliche
Abkürzungen wie `Do.` als Donnerstag ausgewertet. Die Umstellung auf
einen Tag aktualisiert den Plankopf und entfernt die gruppenbezogenen Tage
in einem Undo-Schritt.

Gruppen speichern `start`, `end`, `label` und das kompatible Anzeigefeld
`time`. Zeitgrenzen verwenden `HH:MM` oder einen leeren String. Neue
oder geänderte feste Zeiten benötigen beide Grenzen und `start < end`.
Die Oberfläche speichert das Paar in einem Command. Alte Freitextzeiten
bleiben als Bezeichnung bearbeitbar. Bei einem ungültigen Bestandsintervall
kann die Lehrkraft beide Grenzen im Gruppeneditor korrigieren.

Gruppen und `groups[].students[]` haben die optionalen Felder `careRule`
und `careNote`. Die Regelwerte lauten `independent` (selbstständig),
`send` (bitte schicken) und `pickup` (Lehrkraft holt ab). Ein leerer
Wert entspricht auf Gruppenebene keiner Angabe. Auf Kindebene übernimmt
das Kind damit die Gruppenregel. Eine gesetzte Kindregel und der freie
Kindhinweis gehen beim Gruppenwechsel mit dem Kind mit.

## Ausgabeformat

`plan.layout` speichert diese Einstellungen pro Plan:

| Feld | Werte | Standard |
| --- | --- | --- |
| `minRows` | 0–20 | 6 |
| `orientation` | `portrait`, `landscape` | `portrait` |
| `output` | `care`, `groups`, `week`, `attendance` | Neue Pläne `care`, Altpläne ohne Auswahl `groups` |
| `attendanceColumns` | 8–12 Datumsspalten | 10 |
| `showNotes` | Freie Schreibfläche in der Betreuungsübersicht, im Gruppenplan und in der Anwesenheitsliste | `false` |
| `showCareInstructions` | Sichtbarkeit der Gruppenregeln und individuellen Betreuungsangaben in der Ausgabe | `true` |
| `showUpdatedAt` | Letzte Planänderung im Betreuungskopf oder in der Fußzeile der übrigen Formate | `true` |
| `monochrome` | Preset für S/W-Druck | `false` |

`plan.updatedAt` ist der ISO-Zeitpunkt der letzten inhaltlichen Änderung.
Bei älteren Daten ohne Planzeitpunkt dient der gespeicherte App-Zeitpunkt
als Ausgangswert. Undo und Redo stellen den Zeitstempel des jeweiligen
Snapshots wieder her.

Mindestzeilen sind eine Druckeinstellung der bisherigen Raster- und
Listenformate. Der Betreuungsschalter ändert ausschließlich die Darstellung
und erhält die Einträge im Datenbestand und im Export.

Letzter Export, Sicherungserinnerung, Zoom, Dunkelmodus und Editorbereiche sind
Geräteeinstellungen mit eigenen Local-Storage-Schlüsseln.

## Harte Grenzen

| Bereich | Höchstwert |
| --- | ---: |
| JSON-Importdatei | 2 MiB (2.097.152 Bytes) |
| Pläne | 50 |
| Gruppen je Plan | 100 |
| Teilnehmende je Gruppe | 100 |
| Teilnehmende insgesamt | 5.000 |
| Plan- und Personennamen | 80 Zeichen |
| Andere Text-Metadaten | 160 Zeichen |

Alle Textfelder werden als einzeilige Strings normalisiert. Zeilenumbrüche
werden durch Leerzeichen ersetzt, skalare Zahlen und Wahrheitswerte sicher in
Strings umgewandelt und Objektwerte durch den jeweiligen Standardwert ersetzt.
Fehlende oder doppelte Plan-, Gruppen- und Teilnehmenden-IDs werden durch neue IDs
ersetzt.

## Migration und Import

Der bestehende Schlüssel bleibt für den Mehrtab-Schutz erhalten. V5 liest
V3 und V4. Seit V4 liegen Mindestzeilen in `plan.layout.minRows`.
Beim Laden von V3 wird ein globaler Wert in die Pläne übernommen. Für V2- und
V1-Schlüssel gilt dieselbe Migration. Bei identischen belegten Wochentagen
übernimmt die Migration den normalisierten Tag in den Plankopf. Ist kein
Tag belegt, bleibt er offen. Unterschiedliche Tage, Freitext oder eine
Mischung aus belegten und offenen Tagen verbleiben im Bestandsmodus.
Der Unterrichtsraum bleibt bei alten Repo-Plänen bis zur Eingabe offen.
Alte Schlüssel werden erst nach
erfolgreichem Speichern gelöscht. Defekte Rohdaten werden zuvor unter
`<Schlüssel>_defekt_<Zeitstempel>_…` gesichert. Einzelne defekte Gruppen
oder Teilnehmende werden beim Laden übersprungen und gemeldet. Neuere
Zustände bleiben unverändert, und Schreibzugriffe sind solange gesperrt.

Der Import akzeptiert weiterhin:

- Einzelexporte vom Typ `gitarrenunterricht-plan` in den Versionen 1 bis 4,
- Gesamtexporte vom Typ `gitarrenunterricht-plans` in den Versionen 1 bis 4,
- unverpackte Legacy-Einzelpläne mit `meta` oder `groups`,
- Legacy-Listen aus mehreren Plänen.

Die eigenständige HTML-Vorlage speichert Kinder in `groups[].members`.
Die App erkennt und verwirft dieses Fremdformat als umhüllte Sicherung und
als unverpackten Plan. Hinzufügen und Ersetzen übernehmen nur einen
vollständig geprüften Import. Unbekannte Typen, zukünftige Versionen und
strukturell ungültige Daten werden vor einer Änderung des Zustands abgelehnt.

## Export

Die Oberfläche erzeugt ausschließlich einen Gesamtexport vom Typ
`gitarrenunterricht-plans`. Er enthält alle Pläne mit Unterrichts-,
Betreuungs- und Layoutangaben sowie `version: 4` und
`exportedAt` und wird als `gitarrenplan_sicherung_YYYY-MM-DD.json`
heruntergeladen. Der frühere Einzelplan-Export wird nicht mehr angeboten; sein
Format bleibt wie oben beschrieben vollständig importierbar.
