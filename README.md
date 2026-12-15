# Lernpfad

Lern-App für die Prüfungsvorbereitung. Aus deinen PDF-Skripten entstehen kurze Lektionen mit Übungsfragen, ein Lernpfad, Wiederholungen und Streaks. Die KI läuft **auf deinem eigenen Gerät oder deinem eigenen Server**: keine Cloud, kein fremder Dienst.

## Vier Varianten, eine Codebasis

| Variante | Was | Daten & KI |
| --- | --- | --- |
| **PC-App** (Linux, Windows, macOS) | Tauri-App | auf diesem Gerät, offline |
| **Handy-App** (Android, iOS, iPadOS) | Tauri-App | auf diesem Gerät, offline |
| **Server** | `lernpfad-server`, selbst gehostet | auf deinem Server, mit Konten |
| **Web-App** | dieselbe Oberfläche im Browser, vom Server ausgeliefert | auf deinem Server |

Die Apps laufen **immer lokal**. Optional verbinden sie sich mit deinem Server (Profil → Eigener Server) und kommen mit „Zurück zu lokal“ jederzeit zurück. Die lokalen Daten bleiben dabei unberührt.

## So funktioniert es

1. **Hinzufügen:** Art wählen (Skript, Übung oder Altklausur), dann das PDF. Der Text wird im Gerät bzw. Browser gelesen (pdf.js). Ein Skript wird in Abschnitte von etwa 5000 Zeichen geteilt, dabei werden auch Grafiken gesucht (siehe unten). Übungen und Altklausuren siehe [unten](#übungen-und-altklausuren).
2. **Vorbereiten (KI, im Hintergrund):** Pro Abschnitt sortiert die KI zuerst Seiten mit reinem Organisatorischem aus (siehe unten). Dann erzeugt sie Titel, Zusammenfassung und die wichtigsten Begriffe. Fragen entstehen, wenn eine Einheit dran ist; die nächste wird vorab vorbereitet. Danach schreibt die KI 1–2 Strukturaufgaben, die zum Stoff passen. Jede Frage löst sie zur Kontrolle ein zweites Mal blind am Text; weicht sie ab, fliegt die Frage.
3. **Lernen (ohne KI):** Du entscheidest selbst: erst die [Folien durchgehen](#folien-durchgehen) oder gleich mit den Fragen anfangen. Die Antworten prüft der Code, nicht die KI.
   - Multiple Choice, Richtig/Falsch, Lückentext (eine oder mehrere Lücken), Begriffe zuordnen
   - **Matrix füllen:** Aussagen in Felder ziehen oder antippen. Vier Felder werden zur 2×2-Matrix, eine SWOT bekommt die Achsen intern/extern und hilfreich/schädlich. Ab Stufe 2 als Szenario („Erstelle die SWOT für ein Café“) mit Aussagen, die nirgends hingehören.
   - **Reihenfolge:** Schritte eines Ablaufs zur Prozesskette ordnen.
   - **Grafik beschriften:** eine Grafik aus den Folien mit nummerierten Stellen, die Begriffe stehen zur Auswahl.
   
   Nach dem Prüfen gleiten falsch abgelegte Begriffe an ihren richtigen Platz.

   Pro Lektion kommt **höchstens eine Grafik-Aufgabe**. Weitere Grafiken einer Einheit kommen in den nächsten Lektionen dran, aufgefüllt mit anderen Fragen.

   **Wenn es hakt:**
   - **Nach 2 Fehlern in Folge** kommt eine Frage, die schon sitzt (Box 3 oder höher), mit dem Label „Zwischendurch“. Sie zählt nicht zum Fortschritt und ändert ihre Box nicht. Sie soll nur ein Erfolgserlebnis geben.
   - **Nach 4 Fehlern in Folge** erklärt die KI den Stoff hinter diesen Fragen einfacher, als Folie zwischendurch: erst das Prinzip, dann ein Alltagsbeispiel, am Ende ein Merksatz. „Noch anders erklären“ öffnet den Chat.
   - Die Folie lässt sich unter Profil → Einstellungen ausschalten.
4. **Wiederholen:** Leitner-Boxen (1, 3, 7, 14, 30 Tage). Eine Frage steigt nur, wenn sie fällig ist. Wer eine Lektion am selben Abend wiederholt, übt (und bekommt XP), die Box bleibt aber. Gemerkte und prüfungsrelevante Fragen kommen zuerst. Die Lernkarte zeigt auch den Originaltext aus dem Skript.
5. **Motivation:** XP, Tagesziel, Streak, Lernstufe je Einheit. Dazu kommt, ganz ohne Strafen und Wartezeiten:
   - **XP zählt der Server:** richtig/gesamt kommt aus den Antworten, nicht vom Client. Die XP zählen insgesamt einmal (Gesamt-XP, Bestenliste über alle Kurse) und zusätzlich im Kurs, aus dem die Frage stammt. Die tägliche Wiederholung mit Fragen aus mehreren Kursen verteilt sich also auf diese Kurse. Wer eine Lektion abbricht, behält die XP für die richtigen Antworten und den Lerntag; den Bonus fürs Abschließen gibt es nur am Ende.
   - **Level und Titel pro Kurs:** Level 1–100 aus den XP dieses Kurses. Von Level n zu n+1 braucht es 40 + 20·(n−1) XP. Alle 10 Level gibt es einen neuen Titel.
     - Direkt nach den ersten Fragen eines neuen Kurses schreibt die KI 10 Titel, die zum Fach passen: Rollen oder Stufen, die man dort durchläuft, z. B. bei Lehramt Praktikant, Referendar, Lehrkraft … Schulleitung. Als Kontext bekommt sie die Themen der ersten Einheiten.
     - Ruhende Kurse (älter als 7 Tage und 30 Tage ohne Lektion) bekommen Namen und Texte erst, wenn wieder jemand darin lernt.
     - Sie benennt auch die 11 Kurs-Erfolge. Die Bedingungen und ihre Beschreibung kommen vom Code.
     - Titel und Erfolgsnamen gelten für alle im Kurs gleich. Nach einem Umbenennen schreibt die KI sie neu; was sie noch für den alten Namen geschrieben hat, wird verworfen.
     - Den Kursnamen (optional) setzt der Code über `{course}` ein, höchstens einmal. So gehen auch Namen wie „Mathe 2“ durch die Ziffern-Prüfung. Die Länge prüft der Code mit eingesetztem Namen.
     - Solange die KI nichts geschrieben hat, gilt „Kursname · Stufenwort“.
   - **Rekord und Pausentage:** Das Profil zeigt die längste Serie. Für je 7 Tage in Folge gibt es einen Pausentag, höchstens 2 auf Vorrat. Verpasst du einen Tag, rettet er die Serie automatisch. Der Tag zählt nicht mit und ist im Kalender eine Schneeflocke.
   - **Erfolge:**
     - 11 pro Kurs, z. B. erste Lektion, 100 Aufgaben, fehlerfreie Lektion, Einheit gemeistert, ganzes Skript geübt, prüfungsbereit, Level 10.
     - 3 allgemeine für die Lernserie: eine Woche, ein Monat, „Wieder da“ nach einer Pause.
     - Gesperrte zeigen im Profil, was noch fehlt.
   - **Abschlussseite:** Sie zeigt den Level-Balken, neue Erfolge, „Letztes Mal x %, heute y %“ (nur bei einer Verbesserung) und „Weiter mit: …“ zur nächsten Einheit. Das ist die nächste ungeübte Einheit, sonst die mit dem niedrigsten Lernstand.
   - **Motivationstexte: die KI schreibt, der Code entscheidet.**
     - Die KI schreibt im Hintergrund pro Kurs kurze Sätze je Anlass, gern mit Bezug zum Thema, aber nur, wenn sonst nichts zu tun ist (höchstens 3 Runden je Anlass). Anlässe sind z. B. Level-Up, Erfolg, Rekord, Comeback, besser als letztes Mal und eine schwere Lektion.
     - Der Code verwirft jeden Satz mit Ziffern (Zahlen kommen nur über Platzhalter), mit fremden Platzhaltern oder mit Druckwörtern.
     - Welcher Anlass gerade passt, entscheidet der Code. Ist die KI noch nicht bereit, kommen feste Sätze.

   In den Apps gibt es eine **Lern-Erinnerung** (Profil → Einstellungen):
   - **Handy:** einmal am Tag zur gewählten Uhrzeit, aber nur, wenn das Tagesziel noch offen ist. Geplant für die nächsten 30 Tage, mit der Zahl der fälligen Fragen. Die Zahl steht auch am Tab „Wiederholen“.
   - **PC:** nur, solange die App läuft.

### Strukturaufgaben: nur wenn der Stoff sie hergibt

- **Matrix:** Die KI legt sie nur an, wenn das Material selbst in Kategorien einteilt. Der Code prüft zusätzlich, ob jeder Feldname im Abschnitt vorkommt.
- **Selbstprüfung:** Jede Strukturaufgabe löst die KI ein zweites Mal, ohne die Lösung zu sehen.
  - Matrix: Nur Aussagen, bei denen beide Durchläufe übereinstimmen, bleiben in der Aufgabe.
  - Reihenfolge und Lückentext: Bei der kleinsten Abweichung wird die Aufgabe verworfen.
- **Grafiken** brauchen keine KI. pdf.js liefert jedes Textstück mit seiner Position.
  - Kurze Texte an einem Bild oder an Formen gelten als Beschriftung. Der Code schneidet die Grafik aus, übermalt die Beschriftungen in der Umgebungsfarbe und fragt sie ab.
  - Bilder ohne Textebene (Karte, Foto) werden mitgespeichert; ihre Stellen setzt man über „+ Aufgabe“ selbst.
  - Für schon eingelesene PDFs: Kurs bearbeiten → „Grafiken zum Beschriften“ → dieselbe Datei wählen.

### Folien durchgehen

Damit niemand ins kalte Wasser springt: Pfad → Einheit → **Folien durchgehen** (auch auf der Lernkarte). Das ist freiwillig, „Lektion starten“ steht gleichrangig daneben.

- Folie für Folie, mit Zurück/Weiter oder den Pfeiltasten. Über jeder Folie steht eine kurze Notiz: **Es geht um:** … **Wichtig ist:** …
- Gezeigt wird der Text der Folie (ohne Organisatorisches), kein Bild. Es wird also nichts zusätzlich gespeichert, und es geht auch für schon eingelesene PDFs.
- **Die KI schreibt, der Code prüft:** Der Satz unter „Wichtig ist“ muss aus der Folie stammen (wie der Klausur-Hinweis), Beispiele und Sätze über das Material fliegen raus. Fällt eine Notiz durch, steht die Folie ohne Notiz da.
- Die Notizen gelten für alle im Kurs gleich. Für die Einheiten, die gerade dran sind, schreibt die KI sie vorab im Hintergrund; fehlen sie beim Öffnen, schreibt sie sie sofort mit Vortritt. Die Folien selbst stehen dabei schon da.
- Am Ende: „Jetzt üben“. Wird der Abschnitt neu analysiert, entstehen neue Notizen.

### Übungen und Altklausuren

Hinzufügen → **Übung** oder **Altklausur**, dann das PDF. Daraus entstehen keine Einheiten, sondern Fragen in den passenden Einheiten deines Skripts. Lade das Skript also zuerst hoch.

1. **Aufgaben lesen (KI):** Jede Teilaufgabe einzeln, mit Musterlösung, wenn sie im PDF steht, und einem Thema in wenigen Wörtern. Aufgabe, Lösung und Thema müssen wörtlich aus dem PDF stammen, sonst fallen sie weg.
2. **Zuordnen (nur Code):** Jede Aufgabe kommt in die Einheit, deren Text die meisten ihrer Fachwörter enthält. Seltene Fachwörter zählen mehr. Deckt keine Einheit mindestens die Hälfte ab, bleibt die Aufgabe „ohne passenden Stoff im Skript“. Kommt später ein Skript dazu, sucht sie dort erneut.
3. **Übernehmen (KI, mit Selbstprüfung):** Freitext gibt es weiterhin nicht. Die KI macht aus der Aufgabe Multiple Choice, Richtig/Falsch, Lückentext, Reihenfolge oder Matrix, nah an der Fragestellung. Die richtige Antwort muss im Skript (oder der Musterlösung) stehen, sonst wird nichts übernommen. Danach löst die KI die Frage blind nach, wie jede andere.
4. **Ähnlich fragen:** Neue KI-Fragen einer Einheit orientieren sich an bis zu drei ihrer Übungs- und Klausuraufgaben (Altklausur zuerst): gleiche Denkweise und Schwierigkeit, in den Aufgabentypen der App.

- **Fragen direkt in den Folien** wie „Was versteht man unter …?“, „Kontrollfrage: …“ oder „Nennen Sie …“ findet der Code beim Analysieren selbst und übernimmt sie genauso.
- In der Lektion steht dann „Aus der Altklausur“, „Aus der Übung“ oder „Aus den Folien“ über der Frage.
- Die Kurskarte zeigt je PDF, wie viele Aufgaben gelesen, übernommen, noch offen oder ohne passenden Stoff sind.
- **Altklausuren und Prüfung:** Ihre Fragen kommen automatisch ins Prüfungstraining, und ihre Einheit bekommt die Zielscheibe. Ihre Themen erscheinen unter Prüfungsschwerpunkte als Vorschlag. Gesetzt wird dort nichts automatisch.
- Übungen und Altklausuren lassen sich nicht ersetzen, nur löschen und neu hochladen. Mit dem PDF gehen auch die Fragen daraus.

### Nur Lerninhalt: Organisatorisches fliegt raus

Folien wie „Klausur am 14.02.“, „Sprechstunde Mi 10 Uhr“ oder die Literaturliste sind kein Lernstoff.

- Die KI bekommt beim Analysieren jede Seite nummeriert und markiert die, auf denen **nur** Organisatorisches steht. Diese Seiten gehen nicht in Fragen, Begriffe, Erklärung und „Frag die KI“. Das PDF selbst bleibt vollständig gespeichert.
- Besteht ein Abschnitt nur aus Organisatorischem, steht er im Lernpfad als leise Zeile „Nur Organisatorisches · übersprungen“.
- Falsch aussortiert? Lernkarte oder Zeile → **Doch einbeziehen** (nur der Besitzer des Kurses). Der Abschnitt wird dann ohne Filter neu analysiert.
- Zusätzlich verwirft der Code jede KI-Frage mit Wörtern wie „Klausur“, „Dozent“, „Sprechstunde“ oder „Vorlesung“.
- Schon eingelesene Kurse werden nicht nachträglich gefiltert. Alte Orga-Fragen blendest du aus.

### Prüfungsschwerpunkte

Kurs bearbeiten → **Prüfungsschwerpunkte**: ein Thema pro Zeile. Drei Wege dorthin:

- **Selbst eintragen**, z. B. aus Stoffplan, Lernzielen oder einer Altklausur.
- **Aus PDF übernehmen:** Der Text kommt ins Feld, du streichst, was nicht drankommt.
- **Vorschläge aus deinen Folien und Altklausuren:** Was auf den aussortierten Orga-Folien zur Prüfung steht („Klausurrelevant: Kapitel 1–3“) und die Themen der Altklausur-Aufgaben bietet die App zum Antippen an. Ein Vorschlag zählt nur, wenn seine Wörter wirklich im Material stehen. Nichts wird automatisch übernommen.

Danach ordnet die KI jede Einheit den Themen zu (kurzer Aufruf mit Titel, Zusammenfassung und Begriffen).

- Prüfungsrelevante Einheiten tragen im Pfad eine kleine Zielscheibe. Ihre Fragen schreibt die KI schon vorab und mit Blick auf den Schwerpunkt. Die Erklärung geht besonders darauf ein.
- **Für die Klausur merken:** In der Lektion über `⋯` oder auf der Lernkarte. Das gilt nur für dich.
- **Prüfungstraining:** Lernpfad → „Prüfungsthemen üben“ oder Wiederholen → „Für die Klausur“. Es nimmt die Fragen der relevanten Einheiten, die aus Altklausuren und deine gemerkten, fällige zuerst.

### Hilfsblatt zum Mitnehmen

Darf man ein Blatt mit in die Prüfung nehmen? Lernpfad → **Hilfsblatt zum Mitnehmen** (sobald Schwerpunkte eingetragen sind). Du wählst 1–4 Seiten und die Kopfzeile, z. B. Name und Matrikelnummer. Leere Einträge werden zur Linie zum Ausfüllen. Dann druckst du oder speicherst als PDF. Am Rand druckt die App nichts mit, keinen Titel, kein Datum, keine Seitenzahl.

- **Was draufkommt, entscheidet der Code:** zuerst die prüfungsrelevanten Einheiten, darin zuerst, was du zuletzt falsch hattest oder nie geübt hast. Ausgeblendete Fragen zählen nicht; sind alle Fragen einer Einheit ausgeblendet, fehlt sie ganz. Bleibt Platz, kommt der übrige Stoff des Kurses dazu.
- **Bausteine:**
  - Titel mit Kernsatz
  - Stolperstellen als fertiger Satz, die richtige Antwort gelb markiert
  - Kurzfakten
  - Abläufe als Pfeilkette
  - Matrizen
  - Begriffe
  - Grafiken aus dem Skript wie in der Lösung: Jede Beschriftung steht wieder an ihrer Stelle im Bild, so groß wie im Original
- **Nur Wissen zum Nachschlagen, nichts doppelt.** Der Kern räumt auf, bevor die Oberfläche setzt:
  - **Keine Beispiele:** Szenario-Matrizen („Erstelle die SWOT für ein Café“) fehlen. Statt einer falsch beantworteten Anwendungsfrage (Stufe 3) steht ihr Prinzip da. Nebensätze wie „…, etwa Drucker und Tinte“ oder „(z. B. …)“ werden abgeschnitten, „etwa 19 %“ bleibt.
  - **Keine Sätze über das Material:** „Dieses Material erklärt …“, „Im Abschnitt …“ fliegen raus. Die Zusammenfassung der Einheit steht nicht auf dem Blatt.
  - **Abkürzungen ausgeschrieben:** Paare wie „Human-Centered Design (HCD)“ liest der Kern aus den Skripten (auch „HCD (Human-Centered Design)“ und „Bruttoinlandsprodukt (BIP)“). Passende Begriffe heißen dann so; ohne passenden Begriff kommt „HCD: Human-Centered Design“ als eigener Eintrag dazu.
  - **Nichts doppelt** (außer in Grafiken): Was ein wichtigerer Baustein schon sagt, fliegt raus, auch über Einheiten hinweg. Verglichen werden Wortstämme: drei Viertel davon und das eigentliche Fachwort müssen im anderen Baustein stehen. So bleiben Gegensätze wie Angebots- und Nachfrageüberschuss beide stehen. Derselbe Begriff steht nur einmal da.
- **Die KI schreibt nur die Kurztexte** (Kernsatz, 2–6 Fakten, Ablauf) je Einheit, einmal und für alle im Kurs gleich:
  - Verlangt sind Merksätze, Definitionen, Formeln mit Bedeutung der Zeichen, Bedingungen, Unterschiede. Keine Beispiele, keine Einleitung. Fachbegriffe stehen beim ersten Mal mit Abkürzung da.
  - Prüfungsrelevante Einheiten bekommen die Kurztexte schon im Hintergrund, fehlende schreibt sie beim Öffnen mit Vortritt.
  - Jeder Satz muss wie der Klausur-Hinweis aus dem Material stammen. Ein Ablauf zählt nur ganz (3–6 Schritte).
  - Ohne KI besteht das Blatt aus Stolperstellen, Begriffen, Abläufen und Grafiken.
  - Neue Schwerpunkte oder ein neu analysierter Abschnitt → neue Kurztexte.
- **Jede Seite wird voll:**
  - Die Oberfläche misst jeden Baustein in echter Größe und nimmt die größte Schrift (6,5–9 pt), bei der der ganze Prüfungsstoff auf die Seiten passt.
  - Dann füllt sie nach Wichtigkeit auf. Zuletzt kommen kleine Begriffe, die Lücken stopfen.
  - Bleibt Platz, wird die Schrift größer, erst in drei Spalten, bei sehr wenig Stoff in zwei breiteren (bis 12 pt).
  - Passt eine Grafik nicht mehr in die Spalte, füllt Text die Lücke und die Grafik kommt in die nächste Spalte. Der Rest einer Spalte verteilt sich unsichtbar auf die Abstände.
  - Passt nicht alles oder reicht der Stoff nicht, sagt die App das unter dem Knopf.
- **Ergänzen:** Themen, die du sicher auf dem Blatt haben willst, z. B. „Double Diamond“ oder etwas, das du immer vergisst.
  - Der Kern sucht das Thema in den Skripten des Kurses, ohne Orga-Seiten. Leerzeichen und Bindestriche zählen nicht: „Wasserfallmodell“ findet „Wasserfall-Modell“. Kurze Themen wie „HCD“ zählen nur als ganzes Wort.
  - Steht es dort, schreibt die KI aus diesen Seiten Kernsatz, Fakten und Ablauf. Geprüft wird wie oben.
  - Steht es nirgends, kommt nichts aufs Blatt und die KI wird gar nicht gefragt („steht in keinem deiner Skripte“).
  - Ergänzte Themen stehen vorne und haben Vorrang vor allem anderen. Höchstens 12, gespeichert auf diesem Gerät.
  - Auf dem eigenen Server zählt jedes Ergänzen zum Stundenlimit von „Frag die KI“.
- **Streichen:** In der Vorschau auf einen Baustein klicken (oder Enter), schon ist er weg. Ein Titel streicht das ganze Thema. Die Lücke füllt sich mit dem nächsten Stoff. „Rückgängig“ steht im Hinweis, gestrichene Bausteine lassen sich einzeln oder alle zurückholen. Gespeichert auf diesem Gerät.
- **Zoom:** Die Vorschau ist auf die Breite eingepasst. Mit −/+, zwei Fingern oder Strg+Mausrad wird sie größer, auch zum Streichen am Handy. Gedruckt wird immer in echter Größe.
- **Sag der KI, was sie ändern soll:** in deinen Worten, auch in einer anderen Sprache, z. B. „Ergänze das Wasserfallmodell und fass SWOT kürzer zusammen“. Die KI zerlegt den Wunsch in höchstens 5 Aufträge, der Code führt sie aus:
  - **Ergänzen:** wie oben, nur aus dem Skript.
  - **Entfernen:**
    - Ein Thema oder ergänztes Thema verschwindet ganz.
    - Sonst werden alle Bausteine gestrichen, in denen das Wort steht, Grafiken ausgenommen.
    - Beides lässt sich zurückholen.
  - **Neu zusammenfassen:** Ein Thema (oder „alle“ Prüfungsthemen) schreibt die KI mit deinem Wunsch neu. Das gilt **nur für dich**: Die anderen im Kurs behalten den gemeinsamen Text. Unter „Deine Fassungen“ holst du den gemeinsamen zurück. Wird der Abschnitt neu analysiert, verfällt deine Fassung.
  - Auf dem eigenen Server zählen der Auftrag und jedes Neu-Zusammenfassen zum Stundenlimit von „Frag die KI“.
- **Drucken:** PC-App und Browser (auch am Handy über deinen Server). Die Handy-Apps können nicht drucken (Android/iOS-WebView ohne Druckfunktion).

### Eigene Aufgaben

Auf der Lernkarte unter „Fragen dieser Einheit“ → **Aufgabe hinzufügen**:
- Wählbar sind Multiple Choice, Richtig/Falsch, Lückentext (`[Lücke]` in eckigen Klammern), Zuordnen/Matrix, Reihenfolge und Bild beschriften.
- Für „Bild beschriften“ nimmst du eine Grafik aus dem Skript oder ein eigenes Foto, auch direkt mit der Kamera. Dann tippst du ins Bild und beschriftest jede Stelle.
- Die Aufgabe gilt, wie Bearbeiten, für alle im Kurs.

### Fragen bearbeiten oder ausblenden

Unklar formuliert oder nicht prüfungsrelevant? In der Lektion über `⋯` oder auf der Lernkarte unter „Fragen dieser Einheit“:

- **Bearbeiten:** gilt für alle, die den Kurs nutzen.
- **Ausblenden:** nur für dich, mit „Rückgängig“. Sind alle Fragen einer Einheit ausgeblendet, schreibt die KI eine neue Runde.
- **Für alle löschen:** nur der Besitzer eines geteilten Kurses.

### App-Tour

Beim ersten Start bietet die App eine Tour an. „Überspringen“ oder Schließen gilt als gesehen. Im Profil unter „Über Lernpfad“ startet sie jederzeit neu.

- **Mitmachen statt zuschauen:** Ein Rahmen zeigt in der echten Oberfläche, wo es weitergeht, und du tippst selbst. Nur dort reagiert die App wirklich: Einheit öffnen, Lernkarte, eine Frage aus- und wieder einblenden, eine eigene Aufgabe anlegen, eine Beispiel-Lektion, Hilfsblatt, Altklausur hochladen. Wer nicht tippen mag oder kann, nimmt „Für mich tippen“.
- **Dazwischen kurz erklärt:** Prüfung, Wiederholen, Serie, Level und Erfolge, Fehler melden, Battle (nur mit Server-Konto).
- **Beispieldaten:** Die Tour läuft im Demo-Modus (`?demo=<gesehen>`) mit dem Beispielkurs aus [web/dev/mock-tauri.js](web/dev/mock-tauri.js). Eigene Daten, Einstellungen und Erinnerungen bleiben unberührt.
- **Pro Konto:** gespeichert als Tour-Version (`set_tour`, in `stats.tour`).

Neue Funktion? In [web/js/tour.js](web/js/tour.js) einen Schritt mit `since: <nächste Version>` anhängen (mit `tap: true` zum Mitmachen) und in der Ansicht ein `data-tour`-Attribut als Ziel setzen, bei Bedarf Beispieldaten im Mock ergänzen. Wer die Tour schon kennt, bekommt beim nächsten Start „Neu in Lernpfad“ mit nur den neuen Schritten.

## Fehler melden

Profil → **Über Lernpfad** → „Fehler melden“ oder „Idee vorschlagen“, in der Lektion über `⋯` → „Fehler in dieser Frage melden“, oder direkt am Fehler-Toast über **Melden**. Jede Meldung wird ein Issue auf GitHub.

- **Vorsortieren:** Bei einer Fehlermeldung prüft die App zuerst, ob es ein Programmfehler ist. Bekannte Hinweise wie „Kein Zugriff“, falsches Passwort, Server nicht erreichbar oder ein eingescanntes PDF erkennt der Code selbst. Diese Toasts bekommen gar kein „Melden“. Alles Unklare schätzt die KI ein. Bei einem normalen Hinweis zeigt die App, was du tun kannst („Trotzdem melden“ geht immer).
- **Inhalt des Issues:**
  - eine Beschreibung, die die KI schreibt
  - die Einschätzung
  - dein Originaltext
  - die Fehlermeldung mit den letzten Fehlern
  - die Frage, wenn sie aus dem Fragen-Menü kommt
  - **immer die Systemdaten des Geräts und des Servers**: Version, Betriebssystem, CPU, RAM, KI-Stufe, GPU-Backend und -Gerät, letzte Geschwindigkeit, Größe der Datenbank
  - Nicht enthalten sind Name, IP, Hostname und Pfade. Was mitgeht, lässt sich vor dem Senden aufklappen.
- **Mit eigenem Server:** Der Server legt das Issue direkt an, niemand braucht ein GitHub-Konto. Seine Systemdaten und die Einschätzung hängt er selbst an.
  - **Automatisch:** Erkennt die App einen Programmfehler sicher (Regel oder KI), meldet sie ihn selbst. Der Toast zeigt dann „Fehler automatisch gemeldet (#12)“. Derselbe Fehler bekommt nur ein Issue, weitere Fälle verweisen darauf.
  - Ist die KI gerade mit der Vorbereitung beschäftigt, wartet die Meldung höchstens 15 Sekunden auf sie und geht dann ohne KI-Text raus. Automatisch gemeldet wird in dem Fall nichts, der Toast bietet stattdessen „Melden“ an.
  - **Grenzen pro Konto und Stunde:** 5 Meldungen an GitHub, 30 KI-Aufrufe zum Einschätzen und Formulieren. Dafür braucht der Server einen fine-grained Token, nur für dieses Repo, mit „Issues: Read and write“:
  ```yaml
  # compose.override.yaml
  services:
    lernpfad:
      environment:
        LERNPFAD_GITHUB_TOKEN: github_pat_…
  ```
- **Ohne Server (oder ohne Token):** Die App schreibt die Meldung fertig und zeigt dann den Knopf „Auf GitHub absenden“. Ein echter Link wird von keinem Browser als Popup blockiert. Zum Absenden braucht man dort ein GitHub-Konto. Wird der Text zu lang für den Link, kürzt die App zuerst Fehlerliste und Frage, nie die Systemdaten. Ist auch der Kern nicht erreichbar, baut die Oberfläche die Meldung ohne KI selbst.
- Nutzertext steht im Issue in Code-Blöcken, @-Erwähnungen, Links und Bilder werden also nicht dargestellt.

## KI

| Stufe | Modell | Größe | Standard auf |
| --- | --- | --- | --- |
| Kompakt | Qwen3.5 2B (Q4_K_M) | 1,3 GB | Android, iOS |
| Ausgewogen | Qwen3.5 4B (Q4_K_M) | 2,7 GB | PC, Server |

llama.cpp ist als Bibliothek eingebaut (`llama-cpp-2`). Das Modell wird einmal von Hugging Face geladen (gepinnte Revision, Größe geprüft), danach läuft alles offline. Der Server lädt es beim ersten Start; die Apps erst, wenn man „Herunterladen“ antippt (1–3 GB, am besten im WLAN), und im Server-Modus gar nicht. Nach einem Stufenwechsel wird das alte Modell gelöscht. Es wird erst geladen, wenn es gebraucht wird, und nach 3 Minuten Leerlauf entladen. GPU: Vulkan (Linux/Windows), Metal (Apple), CPU auf Android.

## Eigener Server

```bash
cargo build --release -p lernpfad-server
./target/release/lernpfad-server --data ./data --web ./web
```

Beim ersten Start schreibt der Server ins Protokoll:

```
Lernpfad-Server läuft: https://192.168.1.20:8443
Eigenes Zertifikat, SHA-256-Fingerabdruck:
  B2:53:41:…
Noch kein Konto. Einrichten (einmalig, nur mit diesem Link):
  https://192.168.1.20:8443/#/setup/908236…
```

1. **Einrichten:** Link öffnen, Name und Passwort festlegen. Dieses erste Konto ist Admin. Nur wer das Server-Protokoll sieht, kann den Server einrichten.
2. **Einladen:** Profil → Mitglieder → „Jemanden einladen“. Der Link gilt 7 Tage und für ein Konto. Eine freie Registrierung gibt es nicht.
3. **Teilen:** Kurs bearbeiten → „Mit allen auf diesem Server teilen“. Jeder behält seinen eigenen Fortschritt.
   - **Verlassen:** Mitglieder können einen geteilten Kurs unter Hinzufügen verlassen. Ihr Fortschritt bleibt erhalten. Kurse für alle holen sie unter „Ausgeblendete Kurse“ zurück. Bei ausgewählten Personen holt eine neue Einladung sie zurück.
   - **Konto löschen:** Profil → Konto → „Konto löschen“ (mit Passwort). Private Kurse werden gelöscht, geteilte gehen an einen Admin über, damit die anderen sie behalten. Der letzte Admin kann sich nicht löschen.
4. **Battle:** Tab „Battle“ (nur mit eigenem Server). Live gegen jemand anderen auf dem Server, jeder mit seinem eigenen Kurs, ein gemeinsamer Kurs ist nicht nötig.
   - **Fair durch den Code, nicht die KI:** Beim Annehmen sucht der Server bis zu 8 Aufgaben so aus, dass an jeder Stelle beide dieselbe Art mit gleich vielen Teilen haben (z. B. Stelle 1 Richtig/Falsch, Stelle 2 Matrix mit 2 Feldern und 6 Aussagen). Mit demselben Kurs sind es dieselben Fragen. Unter 3 passenden Aufgaben startet kein Battle.
   - Nach einem Countdown von 3 s schickt der Server die Aufgaben, prüft jede Antwort und misst die Zeit selbst. Antworten gehen nur der Reihe nach. Mehr Richtige gewinnt, bei Gleichstand die kürzere Gesamtzeit. Aufgeben zählt als verloren, nach 15 min ist jedes Battle vorbei.
   - Den Lernfortschritt (Wiederholungen) ändert ein Battle nicht. Solange du in einem Battle Aufgaben offen hast, zeigt die App keine Lösungen (Lernkarte, Fragen-Menü), damit niemand nachschlägt.
   - **Bestenliste nach XP, pro Kurs und für den ganzen Server:** XP aus dem Lernen plus Battle-XP (2 je richtige Antwort, 10 für den Sieg). Siege und Battles stehen daneben. Pro Kurs zählen die Antworten aus diesem Kurs (auch aus der täglichen Wiederholung) und die Battles, in denen jemand mit ihm angetreten ist. Gespielte Battles bleiben, wenn ein Kurs oder ein Konto gelöscht wird. Während eines Battles lassen sich seine Fragen nicht ändern.
5. **Handy:** Seite öffnen, „Zum Startbildschirm hinzufügen“. Oder die App über den Verbindungslink aus Profil → Konto verbinden.

**Lokale Daten mitnehmen:** Die `lernen.db` der App vor dem ersten Start in den Datenordner kopieren. Dein Konto aus der Einrichtung übernimmt dann alle Kurse und den Fortschritt.

**Docker:**

```bash
docker compose up -d --build
docker compose logs lernpfad     # Einrichtungslink
```

Im Container kennt der Server die Adresse deines Rechners nicht. Trag sie in `compose.override.yaml` ein (wird nicht eingecheckt): `command: ["--host", "192.168.1.20"]`.

Tagesgrenzen (Streak, Tagesziel, Kalender) gelten in der Zeitzone des Containers. Das Image setzt `TZ=Europe/Berlin`; eine andere trägst du unter `environment:` ein.

### Automatisch aktualisieren

Jeder Push auf `main` startet [.github/workflows/deploy.yml](.github/workflows/deploy.yml). Ausnahme: Pushes, die nur Doku (`*.md`), `design/` oder die Tauri-App (`src-tauri/`) ändern. Drei Jobs laufen parallel:

- **test:** alle Tests von Kern und Server, im selben Rust-Image wie der Build
- **web:** prüft jede JavaScript-Datei auf Syntaxfehler
- **image:** baut das Image. Ändert sich nur `web/`, wird der Server nicht neu kompiliert.

Erst wenn alle grün sind, schickt der dritte Job das Image per SSH an den Server. Dort lädt [deploy.sh](deploy.sh) es und startet den Container neu. Der Server kompiliert nichts, er braucht also keinen zusätzlichen RAM. Schlägt ein Test oder der Build fehl, läuft die alte Version weiter.

Das Rust-Image im [Dockerfile](Dockerfile) ist mit Version und Digest fest gepinnt. So bleibt die Schicht mit llama.cpp im Cache, und ein Push dauert nur wenige Minuten. Zum Aktualisieren ändert man Version und Digest im Dockerfile und im test-Job gemeinsam. Danach baut llama.cpp einmal neu (~5 min). GitHub löscht Caches nach 7 Tagen ohne Zugriff. Damit das nach Pausen nicht passiert, baut der Workflow alle 5 Tage einmal ohne Ausrollen.

Einmalig einrichten:

1. Repo auf den Server klonen, z. B. nach `/home/Lernpfad`. Dort eine `compose.override.yaml` mit `command: ["--host", "<Server-IP>"]` anlegen.
2. Einen eigenen SSH-Schlüssel ohne Passphrase nur für GitHub erzeugen und auf dem Server mit Zwangsbefehl in `authorized_keys` eintragen. Dieser Schlüssel kann dann nur `deploy.sh` starten:
   `command="/home/Lernpfad/deploy.sh",restrict ssh-ed25519 AAAA… lernpfad-github-deploy`
3. In GitHub unter Settings → Secrets and variables → Actions anlegen: `DEPLOY_HOST` (Server-IP), `DEPLOY_KEY` (privater Teil des Schlüssels), `DEPLOY_KNOWN_HOSTS` (Ausgabe von `ssh-keygen -F <Server-IP>`).

Von Hand neu ausrollen: Actions → Deploy → „Run workflow“.

### Optionen

| Option | Wirkung |
| --- | --- |
| `--data DIR` | Datenbank, Modell, Zertifikat (Standard `./data`) |
| `--web DIR` | Oberfläche (Standard `./web`) |
| `--bind ADR` | Standard `0.0.0.0:8443` |
| `--host NAME` | weiterer Name/IP fürs eigene Zertifikat, mehrfach möglich (erzeugt es neu) |
| `--tls-cert`, `--tls-key` | echtes Zertifikat, z. B. Let's Encrypt oder `tailscale cert` |
| `--behind-proxy` | HTTPS übernimmt ein Proxy davor (z. B. Caddy), Server lauscht nur auf 127.0.0.1 |
| `--http` | ohne HTTPS, nur zum Entwickeln auf 127.0.0.1 |

## Sicherheit des Servers

Wer nur die Adresse kennt, bekommt die Anmeldeseite und sonst nichts. Jede Datenanfrage braucht eine gültige Sitzung, und bei jeder Kurs-, Einheiten- oder Fragen-ID wird geprüft, ob das Konto sie sehen darf. Fremde und nicht vorhandene IDs bekommen dieselbe Antwort.

- **Passwörter:** Argon2id (19 MiB, 2 Durchläufe), mindestens 12 Zeichen. Rund 30 000 bekannte, geleakte Passwörter sind offline gesperrt, auch mit angehängten Ziffern („password123456“).
- **Anmeldung:** Unbekannte Namen werden gegen einen Dummy-Hash geprüft. Das kostet gleich viel Zeit und ergibt dieselbe Meldung, so verrät die Antwort nicht, welche Namen es gibt.
- **Sperr-Timer:**
  - Pro (IP, Name) sind 3 Fehlversuche frei, danach 30 s Sperre, die sich bis auf 15 min verdoppelt.
  - Pro IP: 20 Fehler pro Stunde sperren die IP für 1 h.
  - Pro Name: 50 Fehler pro Stunde sperren den Namen für 15 min.
  - Während einer Sperre rechnet der Server keinen Hash.
- **Sitzungen:**
  - Das Token besteht aus 32 Zufallsbytes, in der Datenbank steht nur sein SHA-256.
  - Der Browser bekommt es als Cookie, das JavaScript nicht lesen kann (`__Host-…`, Secure, HttpOnly, SameSite=Strict).
  - Ungenutzt abgemeldet nach 14 Tagen, spätestens nach 60 Tagen.
  - Unter Profil → Angemeldete Geräte kannst du einzelne Geräte oder alle anderen abmelden.
- **Transport:**
  - Der Server spricht nur HTTPS. Klartext gibt es nur auf 127.0.0.1, sonst startet er nicht.
  - Ohne eigenes Zertifikat erzeugt er eines und zeigt dessen Fingerabdruck. Die Apps pinnen genau dieses Zertifikat.
  - Mit echtem Zertifikat sendet er auch HSTS.
- **Verwaltung (Admin):** Konten sperren (sofort auf allen Geräten abgemeldet) und Passwort-Links ausstellen, wenn jemand sein Passwort vergessen hat.
- Fehlermeldungen gehen nur mit `LERNPFAD_GITHUB_TOKEN` an GitHub. Der Token bleibt auf dem Server und erreicht keine App.
- Die Dateien selbst sind nicht verschlüsselt. Für den Fall, dass die Platte gestohlen wird, ist die Festplattenverschlüsselung des Systems da (LUKS, BitLocker, FileVault).

## Entwickeln

### Voraussetzungen

- Rust über [rustup](https://rustup.rs) und die Tauri-CLI: `cargo install tauri-cli --version "^2" --locked`
- Linux (Debian/Ubuntu/Mint):
  ```bash
  sudo apt install libwebkit2gtk-4.1-dev libsoup-3.0-dev librsvg2-dev libayatana-appindicator3-dev \
    libxdo-dev cmake libclang-dev libvulkan-dev glslc spirv-headers
  ```
- macOS: Xcode (für iOS zusätzlich die iOS-Plattform)
- Windows: Visual Studio Build Tools mit C++, CMake und das Vulkan SDK
- Android: Android Studio mit SDK und NDK, JDK 17

### Starten

```bash
cargo test --workspace                     # Kern (Lernlogik, Rechte, Migration), Server (Anmeldung), App
cd src-tauri && cargo tauri dev            # PC-App
cargo run -p lernpfad-server -- --http     # Server zum Entwickeln: http://127.0.0.1:8080
cargo tauri android dev                    # Android (vorher einmal: cargo tauri android init)
cargo tauri ios dev                        # iOS, nur auf einem Mac
```

Oberfläche ohne Rust: `python3 -m http.server 8765 -d web`. Dann ersetzt `web/dev/mock-tauri.js` den Kern durch Beispieldaten (`?ai=ready`, `?empty`, `?server`, `?server&login`).

## Aufbau

```
core/src/            Crate lernpfad-core: alles, was App und Server teilen
  api.rs             alle Befehle der Oberfläche + Rechteprüfung (Besitzer, Mitglied)
  ai.rs              Modell-Download, Laden/Entladen, Text erzeugen (llama.cpp)
  import.rs          Abschnitte, Themenfilter, Prüfungsthemen, Prompts, Qualitätsfilter, Strukturaufgaben + Selbstprüfung, Grafiken, Hintergrund-Worker
  report.rs          Fehler melden: Systemdaten, Vorsortieren (Regel + KI), Issue-Text, GitHub-Post (nur Server)
  learn.rs           Antwortprüfung (auch Matrix, Reihenfolge, Lücken, Grafik), Leitner-Boxen, XP, Streak
  db.rs              SQLite-Schema und Migration
src-tauri/src/lib.rs Tauri-Hülle: lokal oder an den eigenen Server weiterleiten (Zertifikat gepinnt)
server/src/
  main.rs            HTTPS, Befehle, Ereignisse (SSE), Sicherheitsheader
  auth.rs            Argon2id, Sitzungen, Passwortregeln, Sperr-Timer
web/                 Oberfläche (Vanilla-JS-Module, kein Build-Schritt), für alle Varianten gleich
```

## Datenschutz

In den Apps bleibt alles auf dem Gerät: Dokumente, Fortschritt und Chats. Auf dem eigenen Server liegt alles auf deinem Server. Ins Internet geht es nur, um einmalig das KI-Modell von Hugging Face zu laden, und wenn du selbst einen Fehler oder eine Idee an GitHub meldest.
