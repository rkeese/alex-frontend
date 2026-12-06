# Changelog

## 2026-12-06

Umsetzung der Backend-Backlog-Änderungen (siehe `alex-backend/doc/20261206_frontend_backlog_changes.md`).

### Added
- **Mitgliedersuche** (#1): Suchfeld über der Mitgliederliste. Gesucht wird serverseitig über `GET /members?q=…` (Name, Nr., Adresse, E-Mail, Telefon; mehrere Begriffe werden UND-verknüpft), 300 ms nach der letzten Eingabe. Der Suchbegriff bleibt für die Sitzung erhalten.
- **Automatische Mitgliedsnummer** (#2): Beim Anlegen ist die Mitgliedsnummer optional. Der Vorschlag aus `GET /members/next-number` erscheint nur als Platzhalter. Nach dem Speichern wird die vergebene Nummer angezeigt.
- **Beitragszahler** (#3): Auswahl „Beitrag zahlt“ (Mitgliedersuche) im Mitgliedsformular. Ist ein Zahler gewählt, werden Zahlungsart, Bankverbindung und Mandat des Zahlers verwendet. Beim Zahler wird „Zahlt auch für: …“ mit Links angezeigt; das Feld ist dann gesperrt.
- **Beitragsgruppen** (#4): Neue Seite *Finanzen → Beitragsgruppen* zum Anlegen, Bearbeiten, (De-)Aktivieren und Löschen. Ist eine Gruppe noch zugeordnet, wird statt Löschen das Deaktivieren angeboten. Im Mitgliedsformular gibt es die Auswahl der Beitragsgruppe (Betrag und Buchungskonto kommen dann aus der Gruppe) und bei neuen Mitgliedern einen Vorschlag nach Alter.
- **Zentrale Fälligkeit** (#5): Einstellung „Fälligkeit der Mitgliedsbeiträge“ (Tag + Monat) auf der Seite Beitragsgruppen. Das Feld am Mitglied heißt jetzt „Abweichende Fälligkeit“.
- **SEPA-Seite überarbeitet** (#5): eine Buchung pro Zahler mit aufklappbaren enthaltenen Beiträgen und Verwendungszweck, optionales Beitragsjahr, Auswahl einzelner Buchungen für Nachzüge, Bestätigung vor dem Erzeugen, Bereiche „Bisherige Exporte“ (Storno) und „Eingezogene Beiträge“ (Zurücknehmen).
- **Hinweise zu Ehren- und ausgetretenen Mitgliedern** (#6) auf der SEPA-Seite und im Mitgliedsformular.

### Changed
- **Fehlermeldungen** (#7): Das neue JSON-Fehlerformat des Backends (`error`, `code`, `field`, `details`) wird zentral ausgewertet (`services/apiError.ts`), auch bei Datei-Downloads und Uploads. Der HTTP-Status wird nicht mehr an die Meldung angehängt. Im Mitgliedsformular erscheinen Fehler direkt am betroffenen Feld. Netzwerkfehler und Zeitüberschreitungen werden auf Deutsch gemeldet.
- Mitgliedsformular: Pflichtfelder wie im Backend (E-Mail ist optional; Adresse und Geburtsdatum nur beim Anlegen Pflicht). Anrede und Familienstand lassen sich leeren und nicht mehr frei eingeben. Die Zahlungsart „Sonstiges“ wurde durch „Rechnung“ ersetzt (vom Backend erlaubte Werte).
- Toast-Meldungen und die `v-tooltip`-Direktive sind jetzt global eingebunden.
- Der Link „New here? Create new Association“ auf der Anmeldeseite ist ausgeblendet. Er lässt sich beim Build mit `VITE_ENABLE_CREATE_ASSOCIATION=true` wieder einschalten.

### Fixed
- Austrittsdatum und Notizen eines Mitglieds wurden nicht gespeichert, da das Frontend `left_at`/`notes` statt `member_until`/`note` gesendet hat.
- Toast-Meldungen der SEPA-Seite wurden nicht angezeigt.

## 2026-04-02

### Added
- **PDF-Vorschau in Dokumentenverwaltung**: PDF-Dokumente können direkt im Browser in einem maximierbaren Dialog angezeigt werden, ohne sie herunterladen zu müssen. Ein Augen-Icon (👁) erscheint in der Aktionen-Spalte bei allen `.pdf`-Dateien.
- Neue API-Methode `getDocumentBlobUrl()` zum Laden von Dokumenten als Blob-URL für die Inline-Anzeige.

## 2026-04-01

### Added
- **Brute-Force-Schutz im Login**: Bei HTTP 429 (Account temporär gesperrt oder Rate Limit) wird ein Countdown-Timer angezeigt und der Login-Button für die Dauer der Sperre deaktiviert.
- **Gesperrt-Meldung (HTTP 403)**: Wenn ein Konto von einem Administrator gesperrt wurde, erscheint eine spezifische Fehlermeldung.
- **Login-Status in Benutzerverwaltung**: Neue Spalte zeigt Fehlversuche (`failed_login_attempts`) und aktive Brute-Force-Sperren (`locked_until`) an.
- **ApiError-Klasse** in `api.ts`: Fehler aus API-Aufrufen enthalten jetzt den HTTP-Status und den `Retry-After`-Header.

### Changed
- `User`-Interface um `failed_login_attempts` und `locked_until` erweitert.
- Beim Entsperren eines Benutzers wird der Lockout-Status in der UI sofort zurückgesetzt (Backend setzt `failed_login_attempts` und `locked_until` automatisch zurück).

## 2026-03-31

### Fixed
- Login-Name (E-Mail) wird vor dem Senden an das Backend mit `.trim().toLowerCase()` normalisiert, sodass Groß-/Kleinschreibung beim Login keine Rolle mehr spielt. Betrifft Login, Registrierung und Vereinserstellung in `LoginView.vue` und `RegisterView.vue`.
