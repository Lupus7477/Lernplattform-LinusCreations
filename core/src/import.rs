//! Import: PDF-Seiten → Abschnitte → Einheiten (Titel, Zusammenfassung, Begriffe) → Übungsfragen.
//! Dazu Strukturaufgaben (Matrix, Reihenfolge, Lücken) mit Selbstprüfung der KI und Grafiken zum Beschriften.

use std::collections::{HashMap, HashSet};
use std::sync::mpsc::Receiver;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use rusqlite::{params, Connection, OptionalExtension};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::ai::{Ai, AiError, Gen, Msg};
use crate::db::{self, Db, Task};
use crate::learn::{self, normalize, Group, Spot};

/// ~5000 Zeichen ≈ 1600 Tokens: passt mit Prompt und Antwort sicher in 4096 Kontext.
pub const SECTION_CHARS: usize = 5000;

#[derive(Debug, PartialEq)]
pub struct Section {
    pub from: usize,
    pub to: usize,
    pub text: String,
}

fn clean(page: &str) -> String {
    page.lines()
        .map(|l| l.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}

/// Trennt im Abschnittstext die Seiten. `clean` lässt innerhalb einer Seite keine Leerzeile übrig, also ist sie eindeutig.
const PAGE_BREAK: &str = "\n\n";

/// Seiten eines Abschnitts (aus `sections`).
pub fn pages_of(text: &str) -> Vec<&str> {
    text.split(PAGE_BREAK).filter(|p| !p.trim().is_empty()).collect()
}

/// Lerntext eines Abschnitts: ohne die Seiten, die die Analyse als nur organisatorisch markiert hat (`units.orga`).
pub fn learn_text(source: &str, orga: Option<&str>) -> String {
    let skip: HashSet<usize> = orga.and_then(|o| serde_json::from_str(o).ok()).unwrap_or_default();
    if skip.is_empty() {
        return source.to_string();
    }
    pages_of(source).into_iter().enumerate().filter(|(i, _)| !skip.contains(i)).map(|(_, p)| p).collect::<Vec<_>>().join(PAGE_BREAK)
}

/// Teilt Seiten (1-basiert) an Seitengrenzen in Abschnitte ≤ `max` Zeichen; zu lange Seiten werden an Wortgrenzen geteilt.
pub fn sections(pages: &[String], max: usize) -> Vec<Section> {
    let mut out: Vec<Section> = Vec::new();
    let mut cur: Option<Section> = None;
    for (i, raw) in pages.iter().enumerate() {
        let page = i + 1;
        let text = clean(raw);
        if text.is_empty() {
            continue;
        }
        for piece in split_long(&text, max) {
            match cur.as_mut() {
                Some(s) if s.text.len() + piece.len() + 2 <= max => {
                    s.text.push_str(PAGE_BREAK);
                    s.text.push_str(&piece);
                    s.to = page;
                }
                _ => {
                    out.extend(cur.take());
                    cur = Some(Section { from: page, to: page, text: piece });
                }
            }
        }
    }
    out.extend(cur);
    // Winzigen Rest an den Vorgänger hängen statt eine Mini-Einheit zu bauen.
    if out.len() > 1 && out.last().map(|s| s.text.len() < 400).unwrap_or(false) {
        let last = out.pop().unwrap();
        let prev = out.last_mut().unwrap();
        prev.text.push_str(PAGE_BREAK);
        prev.text.push_str(&last.text);
        prev.to = last.to;
    }
    out
}

fn split_long(text: &str, max: usize) -> Vec<String> {
    let mut parts = vec![String::new()];
    for word in text.split(' ') {
        let p = parts.last_mut().unwrap();
        if !p.is_empty() && p.len() + word.len() + 1 > max {
            parts.push(word.to_string());
        } else {
            if !p.is_empty() {
                p.push(' ');
            }
            p.push_str(word);
        }
    }
    parts
}

/// Folien-PDFs wiederholen sich: Animationsschritte (Seite n+1 = Seite n plus ein Punkt), wiederholte Agenda, dieselbe Folie doppelt.
/// Solche Seiten werden geleert, damit die KI nichts doppelt liest; die Seitenzahlen der übrigen bleiben.
/// Seitenzahlen sowie Kopf- und Fußzeilen fallen weg. Gibt die bereinigten Seiten und die Zahl der übersprungenen zurück.
// ponytail: Vergleich nur mit der vorigen behaltenen Seite (Animationsschritte) und exakt gleichen Seiten. Ähnlichkeitsmaß, falls Folien leicht umformuliert wiederkommen.
pub fn dedupe_pages(pages: &[String]) -> (Vec<String>, usize) {
    // Vergleichsform ohne Ziffern: „Folie 12“ und „Folie 13“ sind dieselbe Fußzeile.
    let bare = |l: &str| normalize(l).replace(|c: char| c.is_ascii_digit(), "").split_whitespace().collect::<Vec<_>>().join(" ");
    // Kopf- und Fußzeilen: dieselbe Zeile auf ≥ 60 % von mindestens 5 Seiten mit Text.
    let frequent = |ps: Vec<&Vec<String>>| -> HashSet<String> {
        let mut n: HashMap<String, usize> = HashMap::new();
        for p in &ps {
            for k in p.iter().map(|l| bare(l)).collect::<HashSet<_>>() {
                *n.entry(k).or_default() += 1;
            }
        }
        n.into_iter().filter(|(_, c)| ps.len() >= 5 && c * 10 >= ps.len() * 6).map(|(k, _)| k).collect()
    };
    // Zeilen ohne Buchstaben (Seitenzahlen, „12 / 40“) fallen sofort weg.
    let lines: Vec<Vec<String>> = pages.iter().map(|p| clean(p).lines().filter(|l| l.chars().any(char::is_alphabetic)).map(String::from).collect()).collect();
    // Beim Vergleich zählen häufige Zeilen nicht. Endgültig gestrichen wird erst nach dem Entdoppeln,
    // sonst verlöre eine Folie mit vielen Animationsschritten ihre Überschrift.
    let noise = frequent(lines.iter().filter(|p| !p.is_empty()).collect());
    let keys: Vec<Vec<String>> = lines.iter().map(|p| p.iter().filter(|l| !noise.contains(&bare(l))).map(|l| normalize(l)).collect()).collect();
    let joined: Vec<String> = keys.iter().map(|k| k.join(" ")).collect();
    // Seite b enthält Seite a: alle Zeilen von a stehen in b, oder der Text von a steht am Stück in b.
    let within = |a: usize, b: usize| {
        let set: HashSet<&String> = keys[b].iter().collect();
        keys[a].iter().all(|l| set.contains(l)) || joined[b].contains(&joined[a])
    };
    let mut drop = vec![false; pages.len()];
    let mut seen = HashSet::new();
    let mut last: Option<usize> = None;
    for i in 0..pages.len() {
        if joined[i].is_empty() {
            continue;
        }
        if !seen.insert(joined[i].clone()) {
            drop[i] = true;
            continue;
        }
        match last {
            Some(j) if within(j, i) => drop[j] = true,
            Some(j) if within(i, j) => {
                drop[i] = true;
                continue;
            }
            _ => {}
        }
        last = Some(i);
    }
    let boiler = frequent((0..pages.len()).filter(|&i| !drop[i] && !lines[i].is_empty()).map(|i| &lines[i]).collect());
    let out = (0..pages.len())
        .map(|i| if drop[i] { String::new() } else { lines[i].iter().filter(|l| !boiler.contains(&bare(l))).cloned().collect::<Vec<_>>().join("\n") })
        .collect();
    (out, drop.iter().filter(|d| **d).count())
}

// ---------- KI-Ausgabe-Formate ----------

#[derive(Deserialize, Default)]
pub struct UnitInfo {
    /// Einstufung jeder Seite (nur mit Filter); daraus `orga`
    #[serde(default)]
    seiten: Vec<Seite>,
    /// Seitennummern (1-basiert) nur mit Organisatorischem
    #[serde(skip)]
    pub orga: Vec<usize>,
    /// Was laut Material in der Prüfung drankommt (Vorschlag für die Schwerpunkte)
    #[serde(default)]
    pub klausur: String,
    pub title: String,
    pub summary: String,
    pub terms: Vec<Term>,
}

#[derive(Deserialize, Default)]
struct Seite {
    seite: usize,
    art: String,
}

#[derive(Deserialize)]
pub struct Term {
    pub term: String,
    pub definition: String,
}

/// Eine Aufgabe in Speicherform. `groups` nur bei `sort`, `spots` nur bei `label`.
#[derive(Deserialize, Debug, Clone, PartialEq, Default)]
pub struct Question {
    pub kind: String,
    pub prompt: String,
    #[serde(default)]
    pub options: Vec<String>,
    #[serde(default)]
    pub answer: String,
    #[serde(default)]
    pub why: String,
    #[serde(default)]
    pub groups: Vec<Group>,
    #[serde(default)]
    pub spots: Vec<Spot>,
}

#[derive(Deserialize)]
struct Questions {
    questions: Vec<Question>,
}

#[derive(Deserialize)]
struct Tasks {
    tasks: Vec<Question>,
}

const QUESTION_SCHEMA: &str = r#"{"type":"object","properties":{
 "questions":{"type":"array","minItems":5,"maxItems":8,"items":{"type":"object","properties":{
   "kind":{"enum":["mc","true_false","fill_blank"]},
   "prompt":{"type":"string"},
   "options":{"type":"array","minItems":2,"maxItems":4,"items":{"type":"string"}},
   "answer":{"type":"string"},
   "why":{"type":"string"}},
  "required":["kind","prompt","options","answer","why"]}}},
 "required":["questions"]}"#;

/// Strukturaufgaben in derselben Form wie die Speicherung (siehe `fix`).
const TASK_SCHEMA: &str = r#"{"type":"object","properties":{
 "tasks":{"type":"array","minItems":1,"maxItems":2,"items":{"type":"object","properties":{
   "kind":{"enum":["sort","order","cloze"]},
   "prompt":{"type":"string"},
   "groups":{"type":"array","maxItems":4,"items":{"type":"object","properties":{
     "name":{"type":"string"},"items":{"type":"array","minItems":1,"maxItems":3,"items":{"type":"string"}}},"required":["name","items"]}},
   "options":{"type":"array","maxItems":6,"items":{"type":"string"}},
   "why":{"type":"string"}},
  "required":["kind","prompt","groups","options","why"]}}},
 "required":["tasks"]}"#;

fn grammar(cell: &'static OnceLock<String>, schema: &str) -> &'static str {
    cell.get_or_init(|| llama_cpp_2::json_schema_to_grammar(schema).expect("gültiges JSON-Schema"))
}

const SYSTEM: &str = "Du bist ein geduldiger Tutor. Du arbeitest ausschließlich mit dem gegebenen Lernmaterial und antwortest auf Deutsch.";

/// Titel, Zusammenfassung und Begriffe eines Abschnitts. Mit `filter` markiert die KI zuerst die Seiten,
/// auf denen nur Organisatorisches steht (Termine, Klausur, Dozent …), und notiert Hinweise zur Prüfung.
/// Das Schema steht als Text da, damit `orga` vor dem Rest kommt: erst entscheiden, dann zusammenfassen.
pub fn analyze(ai: &Ai, course: &str, text: &str, filter: bool) -> Result<UnitInfo, AiError> {
    let pages = pages_of(text);
    let n = pages.len().max(1);
    let material = pages.iter().enumerate().map(|(i, p)| format!("### {}\n{p}", i + 1)).collect::<Vec<_>>().join("\n\n");
    // Jede Seite einzeln einstufen statt „nenne die Orga-Seiten“: Eine Liste lässt ein kleines Modell zu gern leer.
    let orga_rule = if filter {
        "- seiten: für JEDE Seite art = \"orga\", wenn auf ihr NUR Organisatorisches steht: Termine, Ablauf und Form der Klausur oder Prüfung, \
             Dozent, Kontakt, Sprechstunde, Literaturliste, Gliederung oder Agenda, Lernplattform, Bewertung. \
             Sonst art = \"inhalt\" (jede Seite mit Fachinhalt, auch wenn dort zusätzlich Organisatorisches steht).\n"
    } else {
        ""
    };
    let schema = unit_schema(n, filter);
    let user = format!(
        "Kurs: {course}\nLernmaterial (nummerierte Seiten):\n<<<\n{material}\n>>>\n\n\
         Gib zurück:\n{orga_rule}\
         - klausur: Steht im Material, was in der Prüfung drankommt (Themen, Schwerpunkte, Kapitel)? Dann das kurz mit den Worten des Materials, sonst \"\".\n\
         - title: kurzer Thementitel des Lerninhalts (höchstens 6 Wörter)\n\
         - summary: 2–3 einfache Sätze, worum es fachlich geht\n\
         - terms: die 3–6 wichtigsten Fachbegriffe, je mit einer kurzen Definition in einem Satz. Nichts Organisatorisches."
    );
    let g = llama_cpp_2::json_schema_to_grammar(&schema).map_err(|e| AiError::Failed(format!("Grammatik: {e}")))?;
    let raw = ai.generate_background(
        Gen { messages: vec![Msg { role: "system", content: SYSTEM.into() }, Msg { role: "user", content: user }], grammar: Some(&g), max_tokens: 600 + 12 * n, temperature: 0.3 },
        |_| {},
    )?;
    let mut info: UnitInfo = serde_json::from_str(&raw).map_err(|e| AiError::Failed(format!("Antwort unlesbar: {e}")))?;
    info.orga = info.seiten.iter().filter(|s| s.art == "orga" && (1..=n).contains(&s.seite)).map(|s| s.seite).collect();
    info.orga.sort_unstable();
    info.orga.dedup();
    info.klausur = if hint_grounded(&info.klausur, text) { info.klausur.trim().chars().take(200).collect() } else { String::new() };
    Ok(info)
}

/// Schema der Analyse für `n` Seiten; mit `filter` zuerst `seiten`: je Seite (Nummer fest vorgegeben) „inhalt“ oder „orga“.
fn unit_schema(n: usize, filter: bool) -> String {
    let page = |i: usize| format!(r#"{{"type":"object","properties":{{"seite":{{"const":{i}}},"art":{{"enum":["inhalt","orga"]}}}},"required":["seite","art"]}}"#);
    let items = (1..=n).map(page).collect::<Vec<_>>().join(",");
    let (orga, req) =
        if filter { (format!(r#""seiten":{{"type":"array","prefixItems":[{items}],"minItems":{n},"maxItems":{n}}},"#), r#""seiten","#) } else { (String::new(), "") };
    format!(
        r#"{{"type":"object","properties":{{{orga}"klausur":{{"type":"string","maxLength":200}},"title":{{"type":"string"}},"summary":{{"type":"string"}},
 "terms":{{"type":"array","minItems":2,"maxItems":6,"items":{{"type":"object","properties":{{"term":{{"type":"string"}},"definition":{{"type":"string"}}}},"required":["term","definition"]}}}}}},
 "required":[{req}"klausur","title","summary","terms"]}}"#
    )
}

/// Der Klausur-Hinweis muss aus dem Material stammen: mindestens 60 % seiner Wörter (ab 4 Zeichen) stehen im Abschnitt.
fn hint_grounded(hint: &str, text: &str) -> bool {
    let hay = normalize(text);
    let ws: Vec<String> = words(&normalize(hint)).into_iter().filter(|w| w.chars().count() >= 4).collect();
    !ws.is_empty() && ws.iter().filter(|w| hay.contains(w.as_str())).count() * 10 >= ws.len() * 6
}

/// Prüfungsschwerpunkte des Kurses als Themenliste: eine Zeile (oder durch ; oder • getrennt) je Thema, ohne Nummern.
pub fn exam_topics(focus: &str) -> Vec<String> {
    let mut seen = HashSet::new();
    focus
        .split(['\n', ';', '•'])
        .map(|t| strip_number(t).trim_start_matches('*').trim().chars().take(150).collect::<String>())
        .filter(|t| t.chars().any(char::is_alphabetic) && seen.insert(normalize(t)))
        .take(30)
        .collect()
}

/// Welche Prüfungsthemen behandelt diese Einheit? Kurze Eingabe (Titel, Zusammenfassung, Begriffe, Anfang), damit es auch auf dem Handy schnell geht.
pub fn match_topics(ai: &Ai, topics: &[String], info: &str) -> Result<Vec<String>, AiError> {
    if topics.is_empty() {
        return Ok(vec![]);
    }
    #[derive(Deserialize)]
    struct R {
        topics: Vec<String>,
    }
    let most = topics.len().min(6);
    let schema = json!({"type": "object", "required": ["topics"], "properties": {"topics": {"type": "array", "maxItems": most, "items": {"enum": topics}}}});
    let list = topics.iter().map(|t| format!("- {t}")).collect::<Vec<_>>().join("\n");
    let user = format!(
        "Abschnitt eines Kurses:\n<<<\n{info}\n>>>\n\nPrüfungsthemen:\n{list}\n\n\
         Welche dieser Prüfungsthemen behandelt der Abschnitt fachlich? Nur Themen, um die es hier wirklich geht. Leere Liste, wenn keins passt."
    );
    let r: R = ask_json(ai, user, &schema, 40 + 60 * most)?;
    let mut seen = HashSet::new();
    Ok(r.topics.into_iter().filter(|t| seen.insert(t.clone())).collect())
}

/// Zusatz für die Prompts, wenn die Einheit zu den Prüfungsthemen gehört.
fn exam_line(topics: &[String]) -> String {
    if topics.is_empty() {
        String::new()
    } else {
        format!("\nPrüfungsschwerpunkt: {}. Stelle die meisten Aufgaben dazu, soweit das Material es behandelt.", topics.join("; "))
    }
}

/// Zusatz für die Prompts: So fragen Übung und Altklausur zu dieser Einheit (höchstens 3 Aufgaben).
fn examples_line(examples: &[String]) -> String {
    if examples.is_empty() {
        return String::new();
    }
    let list = examples.iter().take(3).map(|e| format!("- {}", e.chars().take(400).collect::<String>())).collect::<Vec<_>>().join("\n");
    format!("\nSo fragen Übung und Klausur in diesem Fach:\n{list}\nStelle deine Aufgaben in derselben Art (Denkweise, Schwierigkeit), aber in den vorgegebenen Typen.")
}

/// `examples` = Aufgaben aus Übung und Altklausur zu dieser Einheit ([`examples_line`]).
pub fn generate_questions(ai: &Ai, text: &str, level: i64, topics: &[String], examples: &[String]) -> Result<Vec<Question>, AiError> {
    static G: OnceLock<String> = OnceLock::new();
    let focus = focus(level);
    let exam = exam_line(topics);
    let like = examples_line(examples);
    let user = format!(
        "Lernmaterial:\n<<<\n{text}\n>>>\n\n\
         Erstelle 8 Übungsfragen zu diesem Material. Schwerpunkt: {focus}.{exam}{like}\n\
         Verteilung: 4 Fragen vom Typ mc, 2 vom Typ true_false, 2 vom Typ fill_blank.\n\
         - mc: Frage mit genau 4 Antwortoptionen, genau eine ist richtig. answer = exakter Text der richtigen Option. Falsche Optionen klingen plausibel.\n\
         - true_false: eine Aussage, die stimmt oder nicht stimmt. options = [\"Richtig\", \"Falsch\"], answer = \"Richtig\" oder \"Falsch\".\n\
         - fill_blank: ein Satz mit genau einer Lücke ___ für einen Fachbegriff. answer = das fehlende Wort, options = answer plus 3 ähnliche falsche Wörter.\n\
         Regeln: Jede Frage prüft genau einen Punkt. why = ein kurzer Satz, warum die Antwort stimmt. \
         Nur Fragen zum fachlichen Inhalt, nichts Organisatorisches (Termine, Klausur, Dozenten, Literatur). \
         Keine Verweise auf Seiten, Kapitel, Folien oder das Skript."
    );
    let raw = ai.generate_background(
        Gen { messages: vec![Msg { role: "system", content: SYSTEM.into() }, Msg { role: "user", content: user }], grammar: Some(grammar(&G, QUESTION_SCHEMA)), max_tokens: 1700, temperature: 0.5 },
        |_| {},
    )?;
    let parsed: Questions = serde_json::from_str(&raw).map_err(|e| AiError::Failed(format!("Antwort unlesbar: {e}")))?;
    Ok(validate(parsed.questions))
}

fn focus(level: i64) -> &'static str {
    match level {
        1 => "Grundbegriffe und Definitionen",
        2 => "Zusammenhänge und Abläufe",
        _ => "Anwendung auf neue Beispiele und typische Denkfehler",
    }
}

/// 1–2 Aufgaben, deren Art die KI nach dem Inhalt wählt. Eine Matrix nur, wenn ihre Felder im Material stehen.
pub fn generate_tasks(ai: &Ai, text: &str, level: i64, topics: &[String], examples: &[String]) -> Result<Vec<Question>, AiError> {
    static G: OnceLock<String> = OnceLock::new();
    let scenario = if level >= 2 {
        "\nBei sort: Wende die Kategorien auf ein neues, konkretes Beispiel an (etwa ein Café, ein Fahrradladen oder eine App). \
         prompt beschreibt das Beispiel in 1 bis 2 Sätzen und sagt, was zu tun ist. items sind Aussagen über dieses Beispiel, \
         options = 1 bis 2 Aussagen über das Beispiel, die in keine Kategorie gehören."
    } else {
        ""
    };
    let user = format!(
        "Lernmaterial:\n<<<\n{text}\n>>>\n\n\
         Erstelle 2 Übungsaufgaben verschiedener Art, die zur Struktur dieses Materials passen. Schwerpunkt: {}.{}{}\n\
         Teilt das Material Dinge in feste Kategorien ein, ist eine davon sort. Beschreibt es einen Ablauf, ist eine davon order.\n\
         - sort: NUR wenn das Material selbst Dinge in feste Kategorien einteilt (z. B. SWOT-Analyse: Stärken, Schwächen, Chancen, Risiken). \
         groups = 2 bis 4 Kategorien, name genau wie im Material, items = je 1 bis 3 kurze Aussagen (höchstens 8 Wörter). \
         options = 0 bis 2 Aussagen, die in keine Kategorie gehören. prompt = kurze Arbeitsanweisung.\n\
         - order: NUR wenn das Material einen Ablauf, Phasen oder Schritte beschreibt. options = 3 bis 6 Schritte in der richtigen Reihenfolge, \
         je höchstens 8 Wörter, ohne Nummern. groups = [].\n\
         - cloze: sonst. prompt = 1 bis 3 Sätze zum Inhalt, in denen 2 bis 4 Fachbegriffe in eckigen Klammern stehen, \
         z. B. „Die [Nachfrage] sinkt, wenn der [Preis] steigt.“ options = 2 bis 3 ähnliche, aber falsche Begriffe. groups = [].{scenario}\n\
         why = ein kurzer Satz, worauf es ankommt. Nur fachlicher Inhalt, nichts Organisatorisches. Keine Verweise auf Seiten, Kapitel, Folien oder das Skript.",
        focus(level),
        exam_line(topics),
        examples_line(examples)
    );
    let raw = ai.generate_background(
        Gen { messages: vec![Msg { role: "system", content: SYSTEM.into() }, Msg { role: "user", content: user }], grammar: Some(grammar(&G, TASK_SCHEMA)), max_tokens: 900, temperature: 0.4 },
        |_| {},
    )?;
    let parsed: Tasks = serde_json::from_str(&raw).map_err(|e| AiError::Failed(format!("Antwort unlesbar: {e}")))?;
    Ok(parsed.tasks.into_iter().filter_map(|q| fix(q, true)).filter(|q| q.kind != "sort" || grounded(q, text)).collect())
}

/// Feldnamen müssen im Material stehen, sonst hat die KI ein Raster erfunden.
// ponytail: Wortstamm = erstes Wort ohne die letzten 2 Zeichen („Stärken“ findet „Stärke“). Echte Lemmatisierung, falls zu oft daneben.
fn grounded(q: &Question, text: &str) -> bool {
    let hay = normalize(text);
    q.groups.iter().all(|g| {
        let first = normalize(&g.name).split(' ').next().unwrap_or("").to_string();
        let stem: String = first.chars().take(first.chars().count().saturating_sub(2).max(4)).collect();
        !stem.is_empty() && hay.contains(&stem)
    })
}

/// JSON-Antwort mit einer Grammatik, die erst zur Laufzeit feststeht (Enums aus der Aufgabe).
pub(crate) fn ask_json<T: DeserializeOwned>(ai: &Ai, user: String, schema: &Value, max_tokens: usize) -> Result<T, AiError> {
    ask_json_by(ai, user, schema, max_tokens, false)
}

/// Wie [`ask_json`]; `now` = aus der Oberfläche, mit Vortritt vor dem Hintergrund-Worker.
fn ask_json_by<T: DeserializeOwned>(ai: &Ai, user: String, schema: &Value, max_tokens: usize, now: bool) -> Result<T, AiError> {
    let g = llama_cpp_2::json_schema_to_grammar(&schema.to_string()).map_err(|e| AiError::Failed(format!("Grammatik: {e}")))?;
    let gen = Gen { messages: vec![Msg { role: "system", content: SYSTEM.into() }, Msg { role: "user", content: user }], grammar: Some(&g), max_tokens, temperature: 0.1 };
    let raw = if now { ai.generate(gen, |_| {}) } else { ai.generate_background(gen, |_| {}) }?;
    serde_json::from_str(&raw).map_err(|e| AiError::Failed(format!("Antwort unlesbar: {e}")))
}

/// Stoff einer Einheit für das Hilfsblatt. Leer = nichts davon stand so im Material.
#[derive(Deserialize, Serialize, Default, Debug, PartialEq, Clone)]
pub struct SheetPoints {
    pub kern: String,
    pub punkte: Vec<String>,
    /// Schritte eines Ablaufs oder einer Ursache-Wirkungs-Kette, sonst leer
    pub folge: Vec<String>,
}

/// Die KI verdichtet eine Einheit für das Hilfsblatt; der Code behält nur, was im Material steht ([`clean_sheet`]).
/// `wish` = Wunsch aus dem KI-Auftrag am Blatt („nur Formeln“), leer = keiner.
pub fn sheet_points(ai: &Ai, title: &str, text: &str, topics: &[String], wish: &str, now: bool) -> Result<SheetPoints, AiError> {
    let schema = json!({"type": "object", "required": ["kern", "punkte", "folge"], "properties": {
        "kern": {"type": "string", "maxLength": 140},
        "punkte": {"type": "array", "minItems": 2, "maxItems": 6, "items": {"type": "string", "maxLength": 110}},
        "folge": {"type": "array", "maxItems": 6, "items": {"type": "string", "maxLength": 45}}}});
    let focus = if topics.is_empty() { String::new() } else { format!("\nPrüfungsschwerpunkt: {}.", topics.join("; ")) };
    let wish: String = wish.trim().chars().take(200).collect();
    let wish = if wish.is_empty() { wish } else { format!("\nWunsch des Nutzers, beachte ihn, soweit das Material es hergibt: {wish}") };
    let text: String = text.chars().take(4500).collect();
    let user = format!(
        "Lernmaterial zum Thema „{title}“:\n<<<\n{text}\n>>>{focus}\n\n\
         Schreibe den Inhalt für einen Spickzettel, den man in die Prüfung mitnehmen darf. Nur Wissen zum Nachschlagen, im Stichpunkt-Stil.\n\
         - kern: der wichtigste Merksatz, die zentrale Formel oder Definition zu diesem Thema.\n\
         - punkte: 2 bis 6 Fakten zum Nachschlagen: Definitionen, Formeln mit der Bedeutung ihrer Zeichen, Bedingungen, Unterschiede, Merkregeln.\n\
         - folge: Beschreibt das Material einen Ablauf, Phasen oder eine Ursache-Wirkungs-Kette? Dann ihre 3 bis 6 Schritte in je wenigen Worten, sonst eine leere Liste.\n\
         Keine Beispiele, keine Einleitung, keine Sätze über das Material oder den Abschnitt. \
         Fachbegriffe mit Abkürzung beim ersten Mal ausgeschrieben, so: „Human-Centered Design (HCD)“. Nur was im Material steht.{wish}"
    );
    let r: SheetPoints = ask_json_by(ai, user, &schema, 520, now)?;
    Ok(clean_sheet(r, &text))
}

/// Jeder Satz muss aus dem Material stammen (wie der Klausur-Hinweis); dazu [`polish_points`].
pub fn clean_sheet(r: SheetPoints, text: &str) -> SheetPoints {
    let p = polish_points(r);
    let ok = |s: &str| hint_grounded(s, text);
    SheetPoints {
        kern: if ok(&p.kern) { p.kern } else { String::new() },
        punkte: p.punkte.into_iter().filter(|s| ok(s)).collect(),
        folge: if ok(&p.folge.join(" ")) { p.folge } else { vec![] },
    }
}

/// Ohne Material prüfbar, daher auch für schon gespeicherte Texte: Beispiele und Meta-Sätze weg ([`polish`]), keine Dopplung
/// innerhalb der Einheit. Ein Ablauf zählt nur ganz: 3 bis 6 verschiedene Schritte, ohne Organisatorisches.
pub fn polish_points(r: SheetPoints) -> SheetPoints {
    let kern = polish(&r.kern).unwrap_or_default();
    let mut seen = HashSet::from([normalize(&kern)]);
    let punkte = r.punkte.iter().filter_map(|p| polish(p)).filter(|p| seen.insert(normalize(p))).collect();
    let folge: Vec<String> = r.folge.iter().map(|s| s.trim().trim_start_matches(['-', '•', '*', '–']).trim().to_string()).filter(|s| !s.is_empty()).collect();
    let mut steps = HashSet::new();
    let whole = (3..=6).contains(&folge.len())
        && folge.iter().all(|s| steps.insert(normalize(s)))
        && !words(&folge.join(" ")).iter().any(|w| BANNED_WORDS.contains(&w.as_str()));
    SheetPoints { kern, punkte, folge: if whole { folge } else { vec![] } }
}

/// Ein Satz fürs Hilfsblatt: Beispiele abschneiden („…, etwa Drucker und Tinte.“, „(z. B. …)“), Sätze über das Material
/// („Dieses Material erklärt …“), Organisatorisches und reine Beispiele verwerfen. None = nichts Brauchbares übrig.
pub fn polish(s: &str) -> Option<String> {
    let mut t = s.trim().trim_start_matches(['-', '•', '*', '–']).trim().to_string();
    // ASCII-Kleinschreibung behält die Byte-Positionen, alle Marker sind ASCII
    let mut low = t.to_ascii_lowercase();
    let cut = |t: &mut String, low: &mut String, a: usize, b: usize| {
        t.replace_range(a..b, "");
        low.replace_range(a..b, "");
    };
    for m in ["(z. b.", "(z.b.", "(zum beispiel", "(etwa ", "(bspw.", "(beispielsweise", "(e.g."] {
        while let Some(a) = low.find(m) {
            let b = low[a..].find(')').map_or(low.len(), |i| a + i + 1);
            cut(&mut t, &mut low, a, b);
        }
    }
    for m in [", z. b.", ", z.b.", ", zum beispiel", ", beispielsweise", ", bspw.", ", etwa ", " wie z. b.", " wie z.b.", ", e.g."] {
        while let Some(a) = low.find(m) {
            let after = a + m.len();
            if m == ", etwa " && low[after..].starts_with(|c: char| c.is_ascii_digit()) {
                break; // „, etwa 50 %“ ist eine Angabe, kein Beispiel
            }
            let b = low[after..].find('.').map_or(low.len(), |i| after + i);
            cut(&mut t, &mut low, a, b);
        }
    }
    let t = t.split_whitespace().collect::<Vec<_>>().join(" ").replace(" .", ".").replace(" ,", ",");
    let t = t.trim().trim_end_matches([',', ';', ':']).trim().to_string();
    let n = normalize(&t);
    let w = words(&n);
    let meta = w.iter().any(|x| matches!(x.as_str(), "material" | "abschnitt") || BANNED_WORDS.contains(&x.as_str()))
        || ["es geht um", "hier ", "beispiel", "z. b", "z.b", "zum beispiel", "bspw"].iter().any(|p| n.starts_with(p));
    (t.chars().count() >= 3 && !meta).then_some(t)
}

/// Wortstämme zum Vergleichen: Wörter ab 4 Zeichen, einfache Endungen ab („Nachfragekurven“ = „Nachfragekurve“).
// shortcut: keine echte Lemmatisierung; reicht, um Wiederholungen zu finden. Ein Lemmatisierer, falls zu viel durchrutscht.
pub fn stems(s: &str) -> HashSet<String> {
    words(&normalize(s))
        .into_iter()
        .filter(|w| w.chars().count() >= 4)
        .map(|w| match ["en", "er", "es", "e", "n", "s"].iter().find(|suf| w.len() > suf.len() + 3 && w.ends_with(*suf)) {
            Some(suf) => w[..w.len() - suf.len()].to_string(),
            None => w,
        })
        .collect()
}

/// Steht das schon in einem behaltenen Baustein? Mindestens 3 Stämme, davon drei Viertel in *einem* davon, und dort auch
/// das längste, also eigentliche Fachwort. So bleiben Gegensätze stehen: „Angebotsüberschuss: … mehr angeboten als nachgefragt“
/// verdrängt „Nachfrageüberschuss: … mehr nachgefragt als angeboten“ nicht.
pub fn covered(cand: &HashSet<String>, kept: &[HashSet<String>]) -> bool {
    let Some(key) = cand.iter().max_by_key(|w| (w.len(), w.as_str())) else { return false };
    cand.len() >= 3 && kept.iter().any(|k| k.contains(key) && cand.iter().filter(|w| k.contains(*w)).count() * 4 >= cand.len() * 3)
}

/// Abkürzungen mit Langform aus dem Text: „Human-Centered Design (HCD)“ und „HCD (Human-Centered Design)“ → (Langform, Kürzel).
/// Nach Schwartz und Hearst: Jeder Buchstabe des Kürzels steht der Reihe nach in der Langform, der erste am Wortanfang.
pub fn abbreviations(text: &str) -> Vec<(String, String)> {
    let is_short = |s: &str| {
        let n = s.chars().count();
        (2..=8).contains(&n)
            && s.chars().next().is_some_and(char::is_uppercase)
            && s.chars().filter(|c| c.is_uppercase()).count() >= 2
            && s.chars().all(|c| c.is_alphanumeric() || c == '-')
    };
    let mut out: Vec<(String, String)> = Vec::new();
    let mut rest = text;
    while let Some(open) = rest.find('(') {
        let Some(len) = rest[open..].find(')') else { break };
        let inside = rest[open + 1..open + len].trim();
        // Nur derselbe Satz bzw. dieselbe Zeile vor der Klammer
        let before = &rest[..open];
        let line = before.rfind(['\n', '.', ':', ';', '(', ')']).map_or(before, |i| &before[i + 1..]);
        let words_before: Vec<&str> = line.split_whitespace().collect();
        let pair = if is_short(inside) {
            let n = inside.chars().count();
            let cand = words_before[words_before.len().saturating_sub((n + 5).min(2 * n))..].join(" ");
            long_form(inside, &cand).map(|l| (l, inside.to_string()))
        } else {
            let short = words_before.last().map(|w| w.trim_matches(|c: char| !c.is_alphanumeric())).unwrap_or("");
            (is_short(short) && inside.split_whitespace().count() <= short.chars().count() + 5).then(|| long_form(short, inside).map(|l| (l, short.to_string()))).flatten()
        };
        if let Some((long, short)) = pair {
            if !out.iter().any(|(_, s)| s == &short) {
                out.push((long, short));
            }
        }
        rest = &rest[open + len + 1..];
    }
    out
}

/// Kürzeste Langform am Ende von `cand`, die `short` erklärt (Schwartz-Hearst), sonst None.
fn long_form(short: &str, cand: &str) -> Option<String> {
    let s: Vec<char> = short.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect();
    let l: Vec<char> = cand.chars().collect();
    let low: Vec<char> = l.iter().map(|c| c.to_lowercase().next().unwrap_or(*c)).collect();
    let mut li = l.len();
    for (si, &c) in s.iter().enumerate().rev() {
        loop {
            if li == 0 {
                return None;
            }
            li -= 1;
            let word_start = li == 0 || !l[li - 1].is_alphanumeric();
            if low[li] == c && (si > 0 || word_start) {
                break;
            }
        }
    }
    let long = l[li..].iter().collect::<String>().trim().trim_end_matches([',', '-', '–']).trim().to_string();
    let n = short.chars().count();
    (long.chars().count() > n + 1 && long.split_whitespace().count() <= n + 5 && normalize(&long) != normalize(short)).then_some(long)
}

/// Ein Auftrag aus dem Wunsch am Blatt. `tun`: „ergaenzen“, „entfernen“ oder „neu“; `thema` bei „neu“ auch „alle“.
#[derive(Deserialize, Serialize, Debug, PartialEq)]
pub struct SheetAction {
    pub tun: String,
    pub thema: String,
    pub wunsch: String,
}

/// Wunsch in eigenen Worten (jede Sprache) → höchstens 5 Aufträge. Ausführen und prüfen tut der Code (Oberfläche).
pub fn sheet_command(ai: &Ai, text: &str, topics: &[String], now: bool) -> Result<Vec<SheetAction>, AiError> {
    #[derive(Deserialize)]
    struct R {
        auftraege: Vec<SheetAction>,
    }
    let schema = json!({"type": "object", "required": ["auftraege"], "properties": {"auftraege": {"type": "array", "minItems": 1, "maxItems": 5,
        "items": {"type": "object", "required": ["tun", "thema", "wunsch"], "properties": {
            "tun": {"enum": ["ergaenzen", "entfernen", "neu"]},
            "thema": {"type": "string", "maxLength": 80},
            "wunsch": {"type": "string", "maxLength": 160}}}}}});
    let list = topics.iter().take(80).map(|t| format!("- {t}")).collect::<Vec<_>>().join("\n");
    let user = format!(
        "Jemand will sein Hilfsblatt für die Prüfung ändern. Der Wunsch kann in jeder Sprache geschrieben sein:\n<<<\n{text}\n>>>\n\n\
         Themen des Kurses:\n{list}\n\n\
         Zerlege den Wunsch in 1 bis 5 Aufträge:\n\
         - tun = \"ergaenzen\": ein Thema soll zusätzlich aufs Blatt.\n\
         - tun = \"entfernen\": ein Thema oder ein Begriff soll vom Blatt.\n\
         - tun = \"neu\": ein Thema soll neu zusammengefasst werden.\n\
         thema = das Thema oder der Begriff. Steht es in der Liste, schreib es genau so. Bei \"neu\" für das ganze Blatt: \"alle\".\n\
         wunsch = nur bei \"neu\": worauf die neue Fassung achten soll, kurz auf Deutsch (etwa \"kürzer\" oder \"nur Formeln\"), sonst \"\"."
    );
    let r: R = ask_json_by(ai, user, &schema, 520, now)?;
    Ok(r
        .auftraege
        .into_iter()
        .map(|a| SheetAction { thema: a.thema.trim().chars().take(80).collect(), wunsch: a.wunsch.trim().chars().take(160).collect(), tun: a.tun })
        .filter(|a| a.tun == "neu" || a.thema.chars().count() >= 2)
        .collect())
}

/// Seiten der Lerntexte, auf denen ein selbst ergänztes Thema vorkommt (höchstens 4500 Zeichen); leer = steht nirgends.
/// Ohne Leerzeichen und Bindestriche verglichen: „Wasserfallmodell“ findet „Wasserfall-Modell“. Sonst reichen 60 % der Wörter
/// wie beim Klausur-Hinweis. Kurze Themen („HCD“) nur als ganzes Wort, sonst fände „UX“ auch „Luxus“.
pub fn find_topic(topic: &str, texts: &[String]) -> String {
    let compact = |s: &str| normalize(s).chars().filter(|c| c.is_alphanumeric()).collect::<String>();
    let key = compact(topic);
    let hit = |page: &str| {
        if key.chars().count() < 4 {
            words(&normalize(page)).contains(&key)
        } else {
            compact(page).contains(&key) || hint_grounded(topic, page)
        }
    };
    let mut out = String::new();
    for page in texts.iter().flat_map(|t| pages_of(t)).filter(|p| !key.is_empty() && hit(p)) {
        if out.chars().count() + page.chars().count() > 4500 {
            if out.is_empty() {
                out = page.chars().take(4500).collect();
            }
            break;
        }
        if !out.is_empty() {
            out.push_str(PAGE_BREAK);
        }
        out.push_str(page);
    }
    out
}

/// Selbstprüfung: Die KI löst ihre Aufgabe ein zweites Mal, ohne die Lösung zu sehen.
/// Matrix: nur übereinstimmende Aussagen bleiben. Reihenfolge und Lücken: jede Abweichung verwirft die Aufgabe.
pub fn verify_task(ai: &Ai, text: &str, q: Question) -> Result<Option<Question>, AiError> {
    let mut rng = learn::Shuffler::new();
    let material = format!("Lernmaterial:\n<<<\n{text}\n>>>\n\nAufgabe: {}\n", q.prompt);
    let list = |v: &[String]| v.iter().map(|x| format!("- {x}")).collect::<Vec<_>>().join("\n");
    match q.kind.as_str() {
        "sort" => {
            let mut items: Vec<String> = q.groups.iter().flat_map(|g| g.items.clone()).chain(q.options.clone()).collect();
            rng.shuffle(&mut items);
            let mut names: Vec<String> = q.groups.iter().map(|g| g.name.clone()).collect();
            let fields = names.join(", ");
            names.push("keins".into());
            let schema = json!({"type": "object", "required": ["assign"], "properties": {"assign": {"type": "array", "minItems": items.len(), "maxItems": items.len(),
                "items": {"type": "object", "required": ["item", "group"], "properties": {"item": {"enum": items}, "group": {"enum": names}}}}}});
            #[derive(Deserialize)]
            struct A {
                item: String,
                group: String,
            }
            #[derive(Deserialize)]
            struct R {
                assign: Vec<A>,
            }
            let user = format!("{material}Kategorien: {fields}\nOrdne jede Aussage genau einer Kategorie zu, oder „keins“, wenn sie in keine passt:\n{}", list(&items));
            let r: R = ask_json(ai, user, &schema, 60 + 40 * items.len())?;
            let said: HashMap<String, String> = r.assign.into_iter().map(|a| (a.item, a.group)).collect();
            let mut q = q;
            for g in &mut q.groups {
                let name = g.name.clone();
                g.items.retain(|i| said.get(i) == Some(&name));
            }
            q.options.retain(|o| said.get(o).is_some_and(|g| g == "keins"));
            Ok(fix(q, true))
        }
        "order" => {
            let mut steps = q.options.clone();
            while steps == q.options {
                rng.shuffle(&mut steps);
            }
            let schema = json!({"type": "object", "required": ["order"], "properties": {"order": {"type": "array", "minItems": steps.len(), "maxItems": steps.len(), "items": {"enum": steps}}}});
            #[derive(Deserialize)]
            struct R {
                order: Vec<String>,
            }
            let user = format!("{material}Bringe diese Schritte in die richtige Reihenfolge:\n{}", list(&steps));
            let r: R = ask_json(ai, user, &schema, 40 + 30 * steps.len())?;
            Ok((r.order == q.options).then_some(q))
        }
        "cloze" => {
            let (gapped, gaps) = learn::cloze_parts(&q.prompt);
            let mut bank: Vec<String> = gaps.iter().chain(&q.options).cloned().collect::<HashSet<_>>().into_iter().collect();
            rng.shuffle(&mut bank);
            let mut n = 0;
            let numbered = gapped.split("___").enumerate().map(|(i, part)| if i == 0 { part.to_string() } else { n += 1; format!("({n}) ___{part}") }).collect::<String>();
            let schema = json!({"type": "object", "required": ["gaps"], "properties": {"gaps": {"type": "array", "minItems": gaps.len(), "maxItems": gaps.len(), "items": {"enum": bank}}}});
            #[derive(Deserialize)]
            struct R {
                gaps: Vec<String>,
            }
            let user = format!("Lernmaterial:\n<<<\n{text}\n>>>\n\nText mit Lücken: {numbered}\nWörter: {}\nGib für jede Lücke der Reihe nach das passende Wort an.", bank.join(", "));
            let r: R = ask_json(ai, user, &schema, 40 + 20 * gaps.len())?;
            Ok((learn::seq_mistakes(&gaps, &r.gaps) == 0).then_some(q))
        }
        _ => Ok(Some(q)),
    }
}

/// Stimmt die Frage? Die KI löst sie blind am Text; weicht ihre Antwort ab, ist sie falsch oder veraltet (None).
/// Läuft nach dem Schreiben neuer Fragen (Selbstprüfung) und nach dem Ersetzen eines PDFs.
/// Strukturaufgaben laufen durch die Selbstprüfung (Matrix darf Aussagen verlieren), Grafik-Aufgaben bleiben.
pub fn recheck(ai: &Ai, text: &str, q: Question) -> Result<Option<Question>, AiError> {
    if !matches!(q.kind.as_str(), "mc" | "true_false" | "fill_blank") {
        return verify_task(ai, text, q);
    }
    #[derive(Deserialize)]
    struct R {
        answer: String,
    }
    let schema = json!({"type": "object", "required": ["answer"], "properties": {"answer": {"enum": q.options}}});
    let opts = q.options.iter().map(|o| format!("- {o}")).collect::<Vec<_>>().join("\n");
    let user = format!("Lernmaterial:\n<<<\n{text}\n>>>\n\nFrage: {}\nAntworten:\n{opts}\nWelche Antwort stimmt laut Lernmaterial?", q.prompt);
    let r: R = ask_json(ai, user, &schema, 80)?;
    Ok((normalize(&r.answer) == normalize(&q.answer)).then_some(q))
}

// ---------- Qualitätsfilter im Code statt langer Prompt-Regeln ----------

/// Seitenverweise und Organisatorisches. „prüfung“ fehlt bewusst: in manchen Fächern ist es ein Fachbegriff.
const BANNED_WORDS: [&str; 18] = [
    "seite", "seiten", "kapitel", "skript", "folie", "folien", "klausur", "klausuren", "dozent", "dozentin", "dozenten", "sprechstunde", "vorlesung",
    "vorlesungen", "tutorium", "ects", "moodle", "ilias",
];
const ASKS: [&str; 10] = ["was", "welche", "welcher", "wie", "warum", "wer", "wo", "wann", "nenne", "erkläre"];

fn words(s: &str) -> Vec<String> {
    s.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(String::from)
        .collect()
}

pub fn validate(qs: Vec<Question>) -> Vec<Question> {
    let mut seen = std::collections::HashSet::new();
    qs.into_iter()
        .filter_map(|q| fix(q, true))
        .filter(|q| seen.insert(normalize(&q.prompt)))
        .collect()
}

/// Bringt eine Frage in Form oder verwirft sie. `strict` = KI-Ausgabe; Nutzer-Bearbeitungen prüfen nur die Form.
/// Bei den Strukturaufgaben schreibt `fix` auch die lesbare `answer` („Stärken: a, b · Risiken: c“).
pub fn fix(mut q: Question, strict: bool) -> Option<Question> {
    let trim = |v: &[String]| v.iter().map(|o| o.trim().to_string()).filter(|o| !o.is_empty()).collect::<Vec<_>>();
    q.prompt = q.prompt.trim().to_string();
    q.answer = q.answer.trim().to_string();
    q.why = q.why.trim().to_string();
    q.options = trim(&q.options);
    let groups: Vec<Group> = std::mem::take(&mut q.groups).into_iter().map(|g| Group { name: g.name.trim().to_string(), items: trim(&g.items) }).collect();
    let mut spots = std::mem::take(&mut q.spots);
    let all = format!("{} {} {} {}", q.prompt, q.answer, q.options.join(" "), groups.iter().map(|g| format!("{} {}", g.name, g.items.join(" "))).collect::<Vec<_>>().join(" "));
    let w = words(&all);
    if q.prompt.chars().count() < 8 || strict && w.iter().any(|x| BANNED_WORDS.contains(&x.as_str())) {
        return None;
    }
    // „Was ist X und welche Arten gibt es?“ = zwei Fragen in einer. Nur bei echten Fragen, Lückentext-Prosa enthält oft „wie“.
    let classic = matches!(q.kind.as_str(), "mc" | "true_false" | "fill_blank");
    if strict && classic && words(&q.prompt).iter().filter(|x| ASKS.contains(&x.as_str())).count() >= 2 {
        return None;
    }
    let mut seen = HashSet::new();
    match q.kind.as_str() {
        "true_false" => {
            q.answer = match normalize(&q.answer).as_str() {
                "richtig" | "wahr" | "true" | "stimmt" => "Richtig".into(),
                "falsch" | "false" | "stimmt nicht" => "Falsch".into(),
                _ => return None,
            };
            q.options = vec!["Richtig".into(), "Falsch".into()];
        }
        "mc" | "fill_blank" => {
            if q.kind == "fill_blank" {
                q.prompt = collapse_blanks(&q.prompt)?;
                if !q.options.iter().any(|o| normalize(o) == normalize(&q.answer)) {
                    q.options.insert(0, q.answer.clone());
                }
            }
            let mut uniq = std::collections::HashSet::new();
            q.options.retain(|o| uniq.insert(normalize(o)));
            // Antwort exakt wie die passende Option schreiben
            q.answer = q.options.iter().find(|o| normalize(o) == normalize(&q.answer))?.clone();
            let need = if q.kind == "mc" { 4 } else { 2 };
            if q.options.len() < need {
                return None;
            }
            q.options.truncate(4);
            if !q.options.contains(&q.answer) {
                q.options[3] = q.answer.clone();
            }
        }
        // Felder mit Aussagen; options = Ablenker, die nirgends hingehören
        "sort" => {
            let mut names = HashSet::new();
            for g in groups {
                if g.name.is_empty() || !names.insert(normalize(&g.name)) {
                    continue;
                }
                let items: Vec<String> = g.items.into_iter().filter(|i| i.chars().count() <= 160 && seen.insert(normalize(i))).collect();
                if !items.is_empty() {
                    q.groups.push(Group { name: g.name, items });
                }
            }
            q.options.retain(|o| seen.insert(normalize(o)));
            q.options.truncate(4);
            let n: usize = q.groups.iter().map(|g| g.items.len()).sum();
            if !(2..=4).contains(&q.groups.len()) || !(3..=12).contains(&n) {
                return None;
            }
            q.answer = q.groups.iter().map(|g| format!("{}: {}", g.name, g.items.join(", "))).collect::<Vec<_>>().join(" · ");
        }
        // options = Schritte in der richtigen Reihenfolge; Nummern („1. …“) würden sie verraten
        "order" => {
            q.options = q.options.iter().map(|o| strip_number(o)).filter(|o| !o.is_empty()).collect();
            q.options.retain(|o| seen.insert(normalize(o)));
            if !(3..=7).contains(&q.options.len()) {
                return None;
            }
            q.answer = q.options.join(" → ");
        }
        // Lücken in [Klammern] im Text; options = Ablenker
        "cloze" => {
            // „__[Polypol]__“ → „[Polypol]“: die KI markiert Lücken gern doppelt
            while q.prompt.contains("_[") || q.prompt.contains("]_") {
                q.prompt = q.prompt.replace("_[", "[").replace("]_", "]");
            }
            let (text, gaps) = learn::cloze_parts(&q.prompt);
            if text.contains(['[', ']']) || !(1..=5).contains(&gaps.len()) || gaps.iter().any(|g| g.is_empty() || g.chars().count() > 60) {
                return None;
            }
            seen.extend(gaps.iter().map(|g| normalize(g)));
            q.options.retain(|o| seen.insert(normalize(o)));
            q.options.truncate(5);
            q.answer = gaps.join(" · ");
        }
        // Stellen im Bild (0–1); options = Ablenker
        "label" => {
            for s in &mut spots {
                s.label = s.label.trim().to_string();
            }
            let ok = |s: &Spot| {
                [s.x, s.y, s.w, s.h].iter().all(|v| v.is_finite() && *v >= 0.0)
                    && s.w > 0.005
                    && s.h > 0.005
                    && s.x + s.w <= 1.001
                    && s.y + s.h <= 1.001
                    && (1..=60).contains(&s.label.chars().count())
            };
            if !(1..=12).contains(&spots.len()) || !spots.iter().all(ok) {
                return None;
            }
            seen.extend(spots.iter().map(|s| normalize(&s.label)));
            q.options.retain(|o| seen.insert(normalize(o)));
            q.options.truncate(5);
            q.answer = spots.iter().enumerate().map(|(i, s)| format!("{} {}", i + 1, s.label)).collect::<Vec<_>>().join(" · ");
            q.spots = spots;
        }
        _ => return None,
    }
    Some(q)
}

/// „1. Ziel festlegen“, „Schritt 2: …“, „- …“ → nur der Schritt.
fn strip_number(s: &str) -> String {
    let t = s.trim().trim_start_matches(['-', '•', '*', ' ']);
    let t = t.strip_prefix("Schritt ").unwrap_or(t);
    let digits = t.chars().take_while(char::is_ascii_digit).count();
    match t[digits..].strip_prefix(['.', ')', ':']) {
        Some(rest) if digits > 0 => rest.trim().to_string(),
        _ => s.trim().trim_start_matches(['-', '•', '*', ' ']).to_string(),
    }
}

/// Lücke vereinheitlichen: genau eine Folge aus ≥2 Unterstrichen → „___“, sonst ungültig.
fn collapse_blanks(p: &str) -> Option<String> {
    let parts: Vec<&str> = p.split("__").collect();
    if parts.len() < 2 {
        return None;
    }
    let before = parts[0];
    let after = parts[1..].join("__");
    let after = after.trim_start_matches('_');
    (!after.contains("__")).then(|| format!("{before}___{after}"))
}

// ---------- Folien durchgehen ----------

/// Notiz zu einer Folie: worum es geht und was daran wichtig ist.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Note {
    pub about: String,
    pub key: String,
}

/// Folien je KI-Aufruf: hält Eingabe und Antwort sicher unter dem Kontext von 4096 Tokens.
const NOTES_PER_CALL: usize = 12;

/// Notizen je Folie des Lerntexts, in der Reihenfolge von [`pages_of`]. Die KI schreibt, der Code prüft ([`check_note`]):
/// eine verworfene Notiz ist `None`, die Folie steht dann ohne Notiz da. `now` = aus der Oberfläche, mit Vortritt.
pub fn slide_notes(ai: &Ai, text: &str, now: bool) -> Result<Vec<Option<Note>>, AiError> {
    #[derive(Deserialize)]
    struct F {
        about: String,
        key: String,
    }
    #[derive(Deserialize)]
    struct R {
        folien: Vec<F>,
    }
    let pages = pages_of(text);
    let mut out = Vec::with_capacity(pages.len());
    for chunk in pages.chunks(NOTES_PER_CALL) {
        let n = chunk.len();
        let material = chunk.iter().enumerate().map(|(i, p)| format!("### {}\n{p}", i + 1)).collect::<Vec<_>>().join("\n\n");
        let item = |i: usize| {
            json!({"type": "object", "required": ["seite", "about", "key"],
                "properties": {"seite": {"const": i}, "about": {"type": "string", "maxLength": 80}, "key": {"type": "string", "maxLength": 160}}})
        };
        let schema = json!({"type": "object", "required": ["folien"],
            "properties": {"folien": {"type": "array", "prefixItems": (1..=n).map(item).collect::<Vec<_>>(), "minItems": n, "maxItems": n}}});
        let user = format!(
            "Lernmaterial (nummerierte Folien):\n<<<\n{material}\n>>>\n\n\
             Schreibe zu JEDER Folie eine kurze Notiz für jemanden, der die Folien zum ersten Mal durchgeht:\n\
             - about: worum es auf der Folie geht, höchstens 8 Wörter.\n\
             - key: das Wichtigste der Folie in einem Satz, mit den Worten der Folie. Keine Beispiele, nichts Organisatorisches."
        );
        let r: R = ask_json_by(ai, user, &schema, 40 + 70 * n, now)?;
        out.extend(chunk.iter().enumerate().map(|(i, page)| r.folien.get(i).and_then(|f| check_note(&f.about, &f.key, page))));
    }
    Ok(out)
}

/// Notiz behalten? `key` muss von der Folie stammen ([`hint_grounded`]), beide ohne Beispiele und Meta-Sätze ([`polish`]).
fn check_note(about: &str, key: &str, page: &str) -> Option<Note> {
    // „Es geht um: …“ schreibt die Oberfläche selbst davor
    let about = about.trim();
    let lead = ["es geht um", "worum es geht"].iter().find(|p| about.get(..p.len()).is_some_and(|h| h.eq_ignore_ascii_case(p)));
    let about = lead.map_or(about, |p| about[p.len()..].trim_start_matches([':', ' ']));
    let about = polish(about).filter(|a| a.split_whitespace().count() <= 10)?;
    let key = polish(key).filter(|k| hint_grounded(k, page))?;
    Some(Note { about, key })
}

// ---------- Übungen, Altklausuren und Fragen aus den Folien ----------

/// Aufgabe aus einer Übung (`uebung`), Altklausur (`klausur`) oder direkt aus den Folien (`folie`), Tabelle `exercises`.
#[derive(Debug, Clone, PartialEq)]
pub struct Exercise {
    pub id: i64,
    pub origin: String,
    pub text: String,
    pub solution: String,
}

/// Gelesene Aufgabe: Aufgabenstellung, Musterlösung (nur wenn sie im Dokument steht), Fachthema in 2–5 Wörtern.
#[derive(Deserialize, Debug, Clone, PartialEq, Default)]
pub struct Found {
    pub aufgabe: String,
    #[serde(default)]
    pub loesung: String,
    #[serde(default)]
    pub thema: String,
}

/// Speichert eine Übung oder Altklausur: keine Einheiten, nur der bereinigte Text, bis die KI ihre Aufgaben gelesen hat.
/// false = kein Text (eingescannt?).
pub fn store_exercise_doc(db: &Db, course_id: i64, name: &str, kind: &str, pages: &[String]) -> rusqlite::Result<bool> {
    let text = pages.iter().map(|p| clean(p)).filter(|p| !p.is_empty()).collect::<Vec<_>>().join(PAGE_BREAK);
    if text.is_empty() {
        return Ok(false);
    }
    db.lock().unwrap().execute(
        "INSERT INTO documents(course_id, name, pages, created_at, kind, text) VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
        params![course_id, name, pages.len() as i64, db::now(), kind, text],
    )?;
    Ok(true)
}

/// Aufgaben einer Übung oder Altklausur, Stück für Stück gelesen. Ein Stück, das die KI nicht lesen kann, fällt weg.
pub fn extract_exercises(ai: &Ai, text: &str) -> Result<Vec<Found>, AiError> {
    #[derive(Deserialize)]
    struct R {
        aufgaben: Vec<Found>,
    }
    let schema = json!({"type": "object", "required": ["aufgaben"], "properties": {"aufgaben": {"type": "array", "maxItems": 8, "items": {
        "type": "object", "required": ["aufgabe", "loesung", "thema"],
        "properties": {"aufgabe": {"type": "string", "maxLength": 300}, "loesung": {"type": "string", "maxLength": 300}, "thema": {"type": "string", "maxLength": 60}}}}}});
    let pages: Vec<String> = text.split(PAGE_BREAK).map(String::from).collect();
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    // Kleinere Stücke als beim Skript: Aufgabe und Lösung kommen fast wörtlich zurück, die Antwort ist entsprechend lang.
    for s in sections(&pages, 3000) {
        let user = format!(
            "Übungsblatt oder Klausur:\n<<<\n{}\n>>>\n\n\
             Schreibe jede fachliche Aufgabe heraus, jede Teilaufgabe (a, b, c …) einzeln:\n\
             - aufgabe: die Aufgabenstellung mit den Worten des Dokuments, samt nötigem Kontext aus dem Aufgabenkopf. Ohne Punkte, Nummern und Bearbeitungshinweise.\n\
             - loesung: die Musterlösung, wenn sie im Dokument steht, sonst \"\".\n\
             - thema: das Fachthema der Aufgabe in 2 bis 5 Wörtern.\n\
             Nichts Organisatorisches (Name, Matrikelnummer, Hilfsmittel, Bearbeitungszeit, Punkte).",
            s.text
        );
        match ask_json::<R>(ai, user, &schema, 1800) {
            Ok(r) => out.extend(ground_found(r.aufgaben, &s.text).into_iter().filter(|f| seen.insert(normalize(&f.aufgabe)))),
            Err(AiError::NotReady) => return Err(AiError::NotReady),
            Err(AiError::Failed(e)) => eprintln!("[import] Aufgaben lesen, Seiten {}-{}: {e}", s.from, s.to),
        }
    }
    Ok(out)
}

/// Nur was im Dokument steht: Aufgabe (mindestens 3 Wörter), Lösung und Thema müssen aus dem Text stammen ([`hint_grounded`]).
/// Eine erfundene Lösung oder ein erfundenes Thema wird leer, eine erfundene Aufgabe fällt weg.
fn ground_found(found: Vec<Found>, text: &str) -> Vec<Found> {
    let keep = |s: &str| if hint_grounded(s, text) { s.trim().to_string() } else { String::new() };
    found
        .into_iter()
        .filter(|f| f.aufgabe.split_whitespace().count() >= 3 && hint_grounded(&f.aufgabe, text))
        .map(|f| Found { aufgabe: f.aufgabe.trim().to_string(), loesung: keep(&f.loesung), thema: keep(&f.thema) })
        .collect()
}

/// Fragen und Arbeitsaufträge, die direkt im Lerntext stehen („Was versteht man unter …?“, „Kontrollfrage: …“). Nur Code.
// shortcut: Zeilen-Faustregel (Fragezeichen am Ende oder Arbeitsauftrag am Anfang); über Zeilen umbrochene Fragen fehlen. Satzweise suchen, falls zu viele fehlen.
pub fn slide_questions(text: &str) -> Vec<String> {
    const STARTS: [&str; 14] = [
        "aufgabe", "übung", "kontrollfrage", "frage:", "nennen sie", "erläutern sie", "beschreiben sie", "erklären sie", "berechnen sie", "vergleichen sie",
        "definieren sie", "skizzieren sie", "begründen sie", "diskutieren sie",
    ];
    let mut seen = HashSet::new();
    text.lines()
        .filter_map(|l| {
            let t = strip_number(l);
            let low = t.to_lowercase();
            // „Aufgabe 2:“ ja, „Aufgaben des Marketings“ nicht
            let task = STARTS.iter().any(|s| low.strip_prefix(s).is_some_and(|rest| !rest.starts_with(char::is_alphabetic)));
            let ok = (t.ends_with('?') || task) && t.split_whitespace().count() >= 3 && t.chars().count() <= 300;
            (ok && seen.insert(normalize(&t))).then_some(t)
        })
        .take(10)
        .collect()
}

/// Folienfragen einer Einheit auf den neuen Lerntext bringen: gleiche bleiben samt ihrer Frage, weggefallene gehen.
fn refresh_slide_questions(conn: &Connection, course_id: i64, unit_id: i64, text: &str) -> rusqlite::Result<()> {
    let found = slide_questions(text);
    let now: HashSet<String> = found.iter().map(|q| normalize(q)).collect();
    let old: Vec<(i64, String)> = {
        let mut st = conn.prepare("SELECT id, text FROM exercises WHERE unit_id = ?1 AND origin = 'folie'")?;
        let rows = st.query_map([unit_id], |r| Ok((r.get(0)?, r.get(1)?)))?;
        rows.collect::<rusqlite::Result<_>>()?
    };
    let mut have = HashSet::new();
    for (id, t) in old {
        if now.contains(&normalize(&t)) {
            have.insert(normalize(&t));
        } else {
            conn.execute("DELETE FROM exercises WHERE id = ?1", [id])?;
        }
    }
    for q in found.iter().filter(|q| have.insert(normalize(q))) {
        conn.execute("INSERT INTO exercises(course_id, unit_id, origin, text) VALUES(?1, ?2, 'folie', ?3)", params![course_id, unit_id, q])?;
    }
    Ok(())
}

/// Wörter aus Arbeitsaufträgen: sagen nichts über das Thema einer Aufgabe.
// shortcut: feste Liste; erweitern, wenn Aufgaben wegen solcher Wörter keinen Stoff finden.
const TASK_WORDS: &str = "erläutern beschreiben nennen erklären berechnen vergleichen definieren skizzieren begründen diskutieren beurteilen bewerten \
    geben zeigen stellen welche welcher welches warum wieso weshalb punkte aufgabe teilaufgabe folgende folgenden folgendes jeweils anhand \
    kurz knapp eines einer einem beispiel beispiele beispiels versteht unter dabei diese dieser dieses";

/// Ordnet Aufgaben aus Übung und Altklausur ohne Einheit der Einheit zu, deren Lerntext ihre Fachwörter enthält ([`best_unit`]).
/// Folienfragen ohne Einheit (Einheit gelöscht) fallen weg. Gibt die Zahl der neu zugeordneten zurück.
pub fn match_exercises(conn: &Connection, course_id: i64) -> rusqlite::Result<usize> {
    conn.execute("DELETE FROM exercises WHERE course_id = ?1 AND origin = 'folie' AND unit_id IS NULL", [course_id])?;
    let open: Vec<(i64, String)> = {
        let mut st = conn.prepare("SELECT id, text FROM exercises WHERE course_id = ?1 AND unit_id IS NULL")?;
        let rows = st.query_map([course_id], |r| Ok((r.get(0)?, r.get(1)?)))?;
        rows.collect::<rusqlite::Result<_>>()?
    };
    if open.is_empty() {
        return Ok(0);
    }
    let units: Vec<(i64, HashSet<String>)> = {
        let mut st = conn.prepare("SELECT id, source_text, orga FROM units WHERE course_id = ?1 AND status != 'orga' ORDER BY idx")?;
        let rows = st.query_map([course_id], |r| {
            let (source, orga): (String, Option<String>) = (r.get(1)?, r.get(2)?);
            Ok((r.get(0)?, stems(&learn_text(&source, orga.as_deref()))))
        })?;
        rows.collect::<rusqlite::Result<_>>()?
    };
    let mut n = 0;
    for (id, text) in open {
        if let Some(unit) = best_unit(&text, &units) {
            n += conn.execute("UPDATE exercises SET unit_id = ?1, tried = 0 WHERE id = ?2", params![unit, id])?;
        }
    }
    Ok(n)
}

/// Einheit mit den meisten Fachwörtern der Aufgabe. Gewicht je Wortstamm = IDF über die Einheiten (seltene zählen mehr);
/// Stämme, die nirgends vorkommen, wiegen am meisten. Die beste Einheit muss mindestens die Hälfte des Gewichts abdecken.
// shortcut: Stamm-Überlapp statt Semantik; KI-Auswahl unter den besten 3, falls zu oft daneben.
fn best_unit(task: &str, units: &[(i64, HashSet<String>)]) -> Option<i64> {
    let stop = stems(TASK_WORDS);
    let words: Vec<String> = stems(task).into_iter().filter(|w| !stop.contains(w)).collect();
    let n = units.len() as f64;
    let weight = |w: &String| (1.0 + n / units.iter().filter(|(_, s)| s.contains(w)).count().max(1) as f64).ln();
    let total: f64 = words.iter().map(weight).sum();
    let (id, best) = units
        .iter()
        .map(|(id, s)| (*id, words.iter().filter(|w| s.contains(*w)).map(weight).sum::<f64>()))
        .fold(None, |acc: Option<(i64, f64)>, x| if acc.is_some_and(|a| a.1 >= x.1) { acc } else { Some(x) })?;
    (total > 0.0 && best * 2.0 >= total).then_some(id)
}

/// Macht aus einer Aufgabe eine Frage ohne Freitext. Die KI wählt die Art, „keine“, wenn das Material die Antwort nicht hergibt.
/// Danach prüft der Code ([`fix`], Felder im Material) und die KI löst blind nach ([`recheck`]). None = nicht übernommen.
pub fn adopt(ai: &Ai, text: &str, ex: &Exercise) -> Result<Option<Question>, AiError> {
    let from = match ex.origin.as_str() {
        "klausur" => "einer Altklausur",
        "uebung" => "einem Übungsblatt",
        _ => "dem Lernmaterial",
    };
    let material = if ex.solution.is_empty() { text.to_string() } else { format!("{text}\n\nMusterlösung zur Aufgabe: {}", ex.solution) };
    let schema = json!({"type": "object", "required": ["kind", "prompt", "options", "answer", "groups", "why"], "properties": {
        "kind": {"enum": ["mc", "true_false", "fill_blank", "cloze", "order", "sort", "keine"]},
        "prompt": {"type": "string", "maxLength": 400},
        "options": {"type": "array", "maxItems": 6, "items": {"type": "string", "maxLength": 120}},
        "answer": {"type": "string", "maxLength": 120},
        "groups": {"type": "array", "maxItems": 4, "items": {"type": "object", "required": ["name", "items"],
            "properties": {"name": {"type": "string"}, "items": {"type": "array", "minItems": 1, "maxItems": 3, "items": {"type": "string"}}}}},
        "why": {"type": "string", "maxLength": 200}}});
    let user = format!(
        "Lernmaterial:\n<<<\n{material}\n>>>\n\n\
         Aufgabe aus {from}: {}\n\n\
         Mach daraus eine Übungsaufgabe, die man ohne Freitext löst. Bleib nah an der Fragestellung. Die richtige Antwort muss im Lernmaterial stehen.\n\
         kind ist die passende Art:\n\
         - mc: Frage mit genau 4 Optionen, genau eine ist richtig. answer = exakter Text der richtigen Option.\n\
         - true_false: eine Aussage. options = [\"Richtig\", \"Falsch\"], answer = \"Richtig\" oder \"Falsch\".\n\
         - fill_blank: ein Satz mit genau einer Lücke ___. answer = das fehlende Wort, options = answer plus 3 ähnliche falsche Wörter.\n\
         - cloze: 1 bis 3 Sätze, in denen 2 bis 4 Fachbegriffe in eckigen Klammern stehen. options = 2 bis 3 ähnliche, falsche Begriffe.\n\
         - order: options = 3 bis 6 Schritte in der richtigen Reihenfolge, ohne Nummern.\n\
         - sort: groups = 2 bis 4 Kategorien, name genau wie im Material, je 1 bis 3 kurze Aussagen. options = 0 bis 2 Aussagen, die nirgends hingehören.\n\
         - keine: wenn das Lernmaterial die Antwort nicht hergibt.\n\
         Leere Felder, die die Art nicht braucht. why = ein kurzer Satz, worauf es ankommt. Keine Verweise auf Seiten, Folien, Klausur oder Skript.",
        ex.text
    );
    let q: Question = ask_json(ai, user, &schema, 700)?;
    if q.kind == "keine" {
        return Ok(None);
    }
    match fix(q, true) {
        Some(q) if q.kind != "sort" || grounded(&q, &material) => recheck(ai, &material, q),
        _ => Ok(None),
    }
}

// ---------- Hintergrund-Worker ----------

/// Arbeitet Analysen und Fragen nacheinander ab. `notify(course_id)` nach jeder fertigen Aufgabe.
pub fn spawn_worker(db: Db, ai: Arc<Ai>, wake: Receiver<()>, notify: impl Fn(i64) + Send + 'static) {
    std::thread::spawn(move || loop {
        let task = db::next_task(&db.lock().unwrap()).ok().flatten();
        let Some(task) = task else {
            let _ = wake.recv_timeout(Duration::from_secs(60));
            continue;
        };
        let started = std::time::Instant::now();
        let what = match &task {
            Task::Analyze { unit_id, .. } => format!("Analyse Einheit {unit_id}"),
            Task::Focus { unit_id, .. } => format!("Prüfungsthemen Einheit {unit_id}"),
            Task::Questions { unit_id, level, .. } => format!("Fragen Einheit {unit_id} (Stufe {level})"),
            Task::Recheck { unit_id, .. } => format!("Prüfung Einheit {unit_id}"),
            Task::Motivation { course_id, part } => format!("Motivation Kurs {course_id} „{part}“"),
            Task::Sheet { unit_id, .. } => format!("Hilfsblatt Einheit {unit_id}"),
            Task::Extract { document_id, .. } => format!("Aufgaben lesen Dokument {document_id}"),
            Task::Adopt { exercise, unit_id, .. } => format!("Aufgabe {} übernehmen in Einheit {unit_id}", exercise.id),
            Task::Slides { unit_id, .. } => format!("Folien-Notizen Einheit {unit_id}"),
        };
        match run_task(&db, &ai, task, &notify) {
            Ok(course_id) => {
                eprintln!("[import] {what}: {:.1} s", started.elapsed().as_secs_f32());
                notify(course_id);
            }
            Err(AiError::NotReady) => {
                let _ = wake.recv_timeout(Duration::from_secs(5));
            }
            // auch bei Fehlern melden, damit wartende Ansichten den Zustand neu lesen
            Err(AiError::Failed(e)) => {
                eprintln!("[import] {e}");
                notify(0);
            }
        }
    });
}

fn run_task(db: &Db, ai: &Ai, task: Task, notify: &dyn Fn(i64)) -> Result<i64, AiError> {
    match task {
        Task::Analyze { unit_id, course_id, idx, page_from, page_to, text, course, filter } => {
            let info = match analyze(ai, &course, &text, filter) {
                Ok(i) => i,
                Err(AiError::NotReady) => return Err(AiError::NotReady),
                // Analyse kaputt → Einheit trotzdem nutzbar machen (Fragen kommen aus dem Text), nichts aussortieren
                Err(AiError::Failed(e)) => {
                    eprintln!("[import] Analyse Einheit {unit_id}: {e}");
                    UnitInfo { title: format!("Seiten {page_from}-{page_to}"), ..Default::default() }
                }
            };
            let pages = pages_of(&text).len();
            // Nur Organisatorisches: keine Einheit zum Lernen, aber sichtbar und mit „Doch lernen“ zurückzuholen.
            let only_orga = filter && pages > 0 && info.orga.len() >= pages;
            let orga = serde_json::to_string(&info.orga.iter().map(|p| p - 1).collect::<Vec<_>>()).unwrap();
            let conn = db.lock().unwrap();
            let base = if only_orga { "Organisatorisches".to_string() } else { info.title.trim().trim_end_matches('.').to_string() };
            let earlier: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM units WHERE course_id = ?1 AND idx < ?2 AND (title = ?3 OR title LIKE ?3 || ' (Teil %')",
                    params![course_id, idx, base],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            let title = if earlier > 0 { format!("{base} (Teil {})", earlier + 1) } else { base };
            // Neu analysiert = neuer Text: Prüfungsthemen und Hilfsblatt neu (exam, sheet NULL). orga NULL (Nutzer will alles) bleibt NULL.
            let _ = conn.execute(
                "UPDATE units SET title = ?1, summary = ?2, status = ?3, orga = CASE WHEN orga IS NULL THEN NULL ELSE ?4 END, exam_hint = ?5, exam = NULL, sheet = NULL, slides = NULL WHERE id = ?6",
                params![title, info.summary.trim(), if only_orga { "orga" } else { "ready" }, orga, info.klausur, unit_id],
            );
            // Fragen, die direkt im Lerntext stehen, werden wie Übungsaufgaben übernommen (Task::Adopt)
            let learn = if only_orga { String::new() } else if filter { learn_text(&text, Some(&orga)) } else { text.clone() };
            if let Err(e) = refresh_slide_questions(&conn, course_id, unit_id, &learn) {
                eprintln!("[import] Folienfragen Einheit {unit_id}: {e}");
            }
            // Nach dem Ersetzen wird neu analysiert: alte Begriffe raus, sonst doppeln sie sich. Eigene Hilfsblatt-Fassungen passen auch nicht mehr.
            let _ = conn.execute("DELETE FROM terms WHERE unit_id = ?1", [unit_id]);
            let _ = conn.execute("DELETE FROM sheet_mine WHERE unit_id = ?1", [unit_id]);
            if only_orga {
                return Ok(course_id);
            }
            for t in info.terms.iter().filter(|t| !t.term.trim().is_empty()) {
                let _ = conn.execute(
                    "INSERT INTO terms(unit_id, term, definition) VALUES(?1, ?2, ?3)",
                    params![unit_id, t.term.trim(), t.definition.trim()],
                );
            }
            // Die ersten 2 Einheiten eines Kurses bekommen sofort Fragen.
            let _ = conn.execute(
                "UPDATE units SET q_state = 1 WHERE id = ?1 AND q_state = 0 AND (SELECT COUNT(*) FROM units WHERE course_id = ?2 AND q_state > 0 AND status != 'orga') < 2",
                params![unit_id, course_id],
            );
            Ok(course_id)
        }
        Task::Sheet { unit_id, title, text, topics } => {
            let points = match sheet_points(ai, &title, &text, &topics, "", false) {
                Ok(p) => p,
                Err(AiError::NotReady) => return Err(AiError::NotReady),
                // Leer speichern (das Blatt nimmt die Zusammenfassung), sonst hinge der Worker an dieser Einheit
                Err(AiError::Failed(e)) => {
                    eprintln!("[import] Hilfsblatt Einheit {unit_id}: {e}");
                    SheetPoints::default()
                }
            };
            let conn = db.lock().unwrap();
            let _ = conn.execute("UPDATE units SET sheet = ?1 WHERE id = ?2", params![serde_json::to_string(&points).unwrap(), unit_id]);
            Ok(conn.query_row("SELECT course_id FROM units WHERE id = ?1", [unit_id], |r| r.get(0)).unwrap_or(0))
        }
        Task::Slides { unit_id, text } => {
            let notes = match slide_notes(ai, &text, false) {
                Ok(n) => n,
                Err(AiError::NotReady) => return Err(AiError::NotReady),
                // Leer speichern, sonst hinge der Worker an dieser Einheit; beim Öffnen versucht es die Oberfläche noch einmal
                Err(AiError::Failed(e)) => {
                    eprintln!("[import] Folien-Notizen Einheit {unit_id}: {e}");
                    vec![]
                }
            };
            let conn = db.lock().unwrap();
            let _ = conn.execute("UPDATE units SET slides = ?1 WHERE id = ?2", params![serde_json::to_string(&notes).unwrap(), unit_id]);
            Ok(conn.query_row("SELECT course_id FROM units WHERE id = ?1", [unit_id], |r| r.get(0)).unwrap_or(0))
        }
        Task::Extract { document_id, course_id, origin, text } => {
            let found = extract_exercises(ai, &text)?;
            let conn = db.lock().unwrap();
            for f in &found {
                let _ = conn.execute(
                    "INSERT INTO exercises(course_id, document_id, origin, text, solution, topic) VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
                    params![course_id, document_id, origin, f.aufgabe, f.loesung, f.thema],
                );
            }
            let _ = conn.execute("UPDATE documents SET text = NULL WHERE id = ?1", [document_id]);
            let matched = match_exercises(&conn, course_id).unwrap_or(0);
            eprintln!("[import] Dokument {document_id}: {} Aufgaben gelesen, {matched} zugeordnet", found.len());
            Ok(course_id)
        }
        Task::Adopt { exercise, unit_id, text } => {
            let q = match adopt(ai, &text, &exercise) {
                Ok(q) => q,
                Err(AiError::NotReady) => return Err(AiError::NotReady),
                Err(AiError::Failed(e)) => {
                    eprintln!("[import] Aufgabe {} übernehmen: {e}", exercise.id);
                    None
                }
            };
            let conn = db.lock().unwrap();
            let _ = conn.execute("UPDATE exercises SET tried = 1 WHERE id = ?1", [exercise.id]);
            match q {
                Some(q) if !prompts(&conn, unit_id).contains(&normalize(&q.prompt)) => {
                    let level: i64 = conn.query_row("SELECT MAX(q_level, 1) FROM units WHERE id = ?1", [unit_id], |r| r.get(0)).unwrap_or(1);
                    if let Ok(id) = insert_question(&conn, unit_id, &q, level, None) {
                        let _ = conn.execute("UPDATE questions SET exercise_id = ?1 WHERE id = ?2", params![exercise.id, id]);
                    }
                }
                _ => eprintln!("[import] Aufgabe {} nicht übernommen: {}", exercise.id, exercise.text),
            }
            Ok(conn.query_row("SELECT course_id FROM units WHERE id = ?1", [unit_id], |r| r.get(0)).unwrap_or(0))
        }
        Task::Focus { unit_id, topics, info } => {
            let found = match match_topics(ai, &topics, &info) {
                Ok(t) => t,
                Err(AiError::NotReady) => return Err(AiError::NotReady),
                // Im Zweifel nicht relevant, sonst hinge der Worker an dieser Einheit
                Err(AiError::Failed(e)) => {
                    eprintln!("[import] Prüfungsthemen Einheit {unit_id}: {e}");
                    vec![]
                }
            };
            let conn = db.lock().unwrap();
            let course_id: i64 = conn.query_row("SELECT course_id FROM units WHERE id = ?1", [unit_id], |r| r.get(0)).unwrap_or(0);
            let _ = conn.execute("UPDATE units SET exam = ?1 WHERE id = ?2", params![serde_json::to_string(&found).unwrap(), unit_id]);
            // Prüfungsrelevant → Fragen schon vorab schreiben lassen
            if !found.is_empty() {
                let _ = conn.execute("UPDATE units SET q_state = 1 WHERE id = ?1 AND q_state = 0", [unit_id]);
            }
            Ok(course_id)
        }
        Task::Questions { unit_id, level, text, topics, examples } => {
            // Selbstprüfung auch für MC, Richtig/Falsch und Lücke (ohne Datenbank-Sperre): Die KI löst jede Frage blind am Text,
            // weicht sie ab, fliegt die Frage. Scheitert die Prüfung selbst, bleibt die Frage (wie beim Ersetzen eines PDFs).
            let result = generate_questions(ai, &text, level, &topics, &examples).and_then(|qs| {
                let mut kept = Vec::new();
                for q in qs {
                    match recheck(ai, &text, q.clone()) {
                        Ok(Some(q)) => kept.push(q),
                        Ok(None) => eprintln!("[import] Selbstprüfung verworfen: {}", q.prompt),
                        Err(AiError::NotReady) => return Err(AiError::NotReady),
                        Err(AiError::Failed(e)) => {
                            eprintln!("[import] Selbstprüfung Einheit {unit_id}: {e}");
                            kept.push(q);
                        }
                    }
                }
                Ok(kept)
            });
            let course_id = {
                let conn = db.lock().unwrap();
                let course_id: i64 = conn.query_row("SELECT course_id FROM units WHERE id = ?1", [unit_id], |r| r.get(0)).unwrap_or(0);
                match result {
                    Ok(qs) if qs.len() >= 3 => {
                        let mut have = prompts(&conn, unit_id);
                        for q in qs.iter().filter(|q| have.insert(normalize(&q.prompt))) {
                            let _ = insert_question(&conn, unit_id, q, level, None);
                        }
                        let _ = conn.execute("UPDATE units SET q_state = 2, q_level = ?1 WHERE id = ?2", params![level, unit_id]);
                        course_id
                    }
                    Err(AiError::NotReady) => return Err(AiError::NotReady),
                    other => {
                        let _ = conn.execute("UPDATE units SET q_state = 3 WHERE id = ?1", [unit_id]);
                        return match other {
                            Err(e) => Err(e),
                            Ok(qs) => Err(AiError::Failed(format!("nur {} brauchbare Fragen für Einheit {unit_id}", qs.len()))),
                        };
                    }
                }
            };
            // Die Lektion kann schon starten; Strukturaufgaben kommen ohne Datenbank-Sperre hinterher.
            notify(course_id);
            let mut tasks = Vec::new();
            match generate_tasks(ai, &text, level, &topics, &examples) {
                Ok(ts) => {
                    for t in ts {
                        let prompt = t.prompt.clone();
                        match verify_task(ai, &text, t) {
                            Ok(Some(v)) => tasks.push(v),
                            Ok(None) => eprintln!("[import] Selbstprüfung verworfen: {prompt}"),
                            Err(e) => eprintln!("[import] Selbstprüfung Einheit {unit_id}: {e}"),
                        }
                    }
                }
                Err(e) => eprintln!("[import] Strukturaufgaben Einheit {unit_id}: {e}"),
            }
            let conn = db.lock().unwrap();
            let mut have = prompts(&conn, unit_id);
            for t in tasks.iter().filter(|t| have.insert(normalize(&t.prompt))) {
                let _ = insert_question(&conn, unit_id, t, level, None);
            }
            Ok(course_id)
        }
        Task::Recheck { unit_id, text } => {
            let failed = |e: rusqlite::Error| AiError::Failed(e.to_string());
            let (course_id, qs) = {
                let conn = db.lock().unwrap();
                let course_id: i64 = conn.query_row("SELECT course_id FROM units WHERE id = ?1", [unit_id], |r| r.get(0)).map_err(failed)?;
                (course_id, stored_questions(&conn, unit_id).map_err(failed)?)
            };
            // KI ohne Datenbank-Sperre; scheitert eine Prüfung, bleibt die Frage im Zweifel.
            let mut verdicts = Vec::new();
            for (id, q) in qs {
                match recheck(ai, &text, q.clone()) {
                    Ok(v) => verdicts.push((id, q, v)),
                    Err(AiError::NotReady) => return Err(AiError::NotReady),
                    Err(AiError::Failed(e)) => eprintln!("[import] Prüfung Frage {id}: {e}"),
                }
            }
            let conn = db.lock().unwrap();
            let mut gone = 0;
            for (id, q, v) in verdicts {
                match v {
                    None => {
                        let _ = conn.execute("DELETE FROM questions WHERE id = ?1", [id]);
                        gone += 1;
                    }
                    Some(v) if v != q => {
                        let (options, groups) = (serde_json::to_string(&v.options).unwrap(), serde_json::to_string(&v.groups).unwrap());
                        let _ = conn.execute("UPDATE questions SET options = ?1, answer = ?2, groups = ?3 WHERE id = ?4", params![options, v.answer, groups, id]);
                    }
                    _ => {}
                }
            }
            eprintln!("[import] Prüfung Einheit {unit_id}: {gone} veraltete Fragen entfernt");
            // „Hinzufügen“: eine neue Runde für den neuen Inhalt, auf derselben Stufe (Questions nimmt q_level + 1).
            let _ = conn.execute("UPDATE units SET q_state = 1, q_level = MAX(q_level - 1, 0) WHERE id = ?1 AND q_state = 4", [unit_id]);
            Ok(course_id)
        }
        // Titel und Erfolgsnamen: Kurs melden, damit Profil und Pfad die neuen Namen zeigen. Texte: nichts neu zu laden (0).
        Task::Motivation { course_id, part } if part == crate::motivation::NAMES => crate::motivation::write_names(db, ai, course_id).map(|n| {
            eprintln!("[import] Motivation Kurs {course_id}: {n} Namen übernommen");
            course_id
        }),
        Task::Motivation { course_id, part } => crate::motivation::write(db, ai, course_id, part).map(|n| {
            eprintln!("[import] Motivation Kurs {course_id} „{part}“: {n} Texte übernommen");
            0
        }),
    }
}

/// Vorhandene Aufgaben einer Einheit (Vergleichsform), damit eine neue Runde nichts doppelt einfügt.
fn prompts(conn: &Connection, unit_id: i64) -> HashSet<String> {
    let Ok(mut st) = conn.prepare("SELECT prompt FROM questions WHERE unit_id = ?1") else { return HashSet::new() };
    let rows = st.query_map([unit_id], |r| r.get::<_, String>(0));
    rows.map(|rows| rows.filter_map(Result::ok).map(|p| normalize(&p)).collect()).unwrap_or_default()
}

fn stored_questions(conn: &Connection, unit_id: i64) -> rusqlite::Result<Vec<(i64, Question)>> {
    fn json<T: DeserializeOwned + Default>(s: String) -> T {
        serde_json::from_str(&s).unwrap_or_default()
    }
    let mut st = conn.prepare("SELECT id, kind, prompt, options, answer, why, groups, spots FROM questions WHERE unit_id = ?1")?;
    let rows = st.query_map([unit_id], |r| {
        let q = Question { kind: r.get(1)?, prompt: r.get(2)?, options: json(r.get(3)?), answer: r.get(4)?, why: r.get(5)?, groups: json(r.get(6)?), spots: json(r.get(7)?) };
        Ok((r.get(0)?, q))
    })?;
    rows.collect()
}

pub fn insert_question(conn: &Connection, unit_id: i64, q: &Question, level: i64, figure_id: Option<i64>) -> rusqlite::Result<i64> {
    let (options, groups, spots) = (serde_json::to_string(&q.options).unwrap(), serde_json::to_string(&q.groups).unwrap(), serde_json::to_string(&q.spots).unwrap());
    conn.execute(
        "INSERT INTO questions(unit_id, kind, prompt, options, answer, why, level, groups, spots, figure_id) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![unit_id, q.kind, q.prompt, options, q.answer, q.why, level, groups, spots, figure_id],
    )?;
    Ok(conn.last_insert_rowid())
}

// ---------- Grafiken aus dem PDF ----------

/// Eine Grafik, wie sie die Oberfläche beim Einlesen findet: Ausschnitt mit übermalten Beschriftungen und deren Stellen.
#[derive(Deserialize)]
pub struct FigureIn {
    pub page: i64,
    #[serde(default)]
    pub title: String,
    pub image: String,
    #[serde(default)]
    pub spots: Vec<Spot>,
}

pub const MAX_FIGURES: usize = 30;
const MAX_IMAGE: usize = 2_000_000;

/// Nur Rasterbilder als data:-URL mit gültigem Base64 (kein SVG, kein HTML).
pub fn valid_image(s: &str) -> bool {
    s.len() <= MAX_IMAGE
        && ["data:image/jpeg;base64,", "data:image/png;base64,", "data:image/webp;base64,"]
            .iter()
            .filter_map(|p| s.strip_prefix(p))
            .any(|b64| !b64.is_empty() && b64.bytes().all(|c| c.is_ascii_alphanumeric() || b"+/=".contains(&c)))
}

/// Animationsschritte und wiederholte Folien liefern dieselbe Grafik mehrfach. Es bleibt nur, was neu ist:
/// kein gleiches Bild vorher und keine Beschriftungen, die eine andere Grafik schon alle (und mehr) hat.
fn distinct_figures(fs: &[&FigureIn]) -> Vec<bool> {
    let labels: Vec<HashSet<String>> = fs.iter().map(|f| f.spots.iter().map(|s| normalize(&s.label)).collect()).collect();
    (0..fs.len())
        .map(|i| {
            !(0..fs.len()).any(|j| {
                let same = fs[i].image == fs[j].image || (!labels[i].is_empty() && labels[i] == labels[j]);
                j != i && ((same && j < i) || (!labels[i].is_empty() && labels[i].len() < labels[j].len() && labels[i].is_subset(&labels[j])))
            })
        })
        .collect()
}

/// Grafiken eines Dokuments der passenden Einheit zuordnen (Seite liegt darin oder am nächsten dran).
/// Ab 3 Beschriftungen entsteht direkt eine Beschriftungsaufgabe, Ablenker kommen aus den anderen Grafiken.
/// `skip` = Bilder, die schon gespeichert sind (PDF ersetzt, Grafik unverändert).
pub fn store_figures(conn: &Connection, document_id: i64, figures: &[FigureIn], skip: &HashSet<String>) -> rusqlite::Result<usize> {
    let mut rng = learn::Shuffler::new();
    let mut stored = 0;
    let figures: Vec<&FigureIn> = figures.iter().take(MAX_FIGURES).filter(|f| valid_image(&f.image)).collect();
    let keep = distinct_figures(&figures);
    for (i, f) in figures.iter().enumerate() {
        if !keep[i] || skip.contains(&f.image) {
            continue;
        }
        let unit: Option<i64> = conn
            .query_row(
                "SELECT id FROM units WHERE document_id = ?1
                 ORDER BY MAX(page_from - ?2, 0) + MAX(?2 - page_to, 0), idx LIMIT 1",
                params![document_id, f.page],
                |r| r.get(0),
            )
            .optional()?;
        let Some(unit_id) = unit else { continue };
        conn.execute("INSERT INTO figures(unit_id, page, image) VALUES(?1, ?2, ?3)", params![unit_id, f.page, f.image])?;
        let figure_id = conn.last_insert_rowid();
        stored += 1;
        if f.spots.len() < 3 {
            continue;
        }
        let mut others: Vec<String> = figures.iter().enumerate().filter(|(j, _)| *j != i).flat_map(|(_, o)| o.spots.iter().map(|s| s.label.clone())).collect();
        rng.shuffle(&mut others);
        others.truncate(2);
        let title: String = f.title.trim().chars().take(80).collect();
        let prompt = if title.is_empty() { "Beschrifte die Grafik.".to_string() } else { format!("Beschrifte die Grafik „{title}“.") };
        let q = Question { kind: "label".into(), prompt, options: others, spots: f.spots.clone(), ..Default::default() };
        if let Some(q) = fix(q, false) {
            insert_question(conn, unit_id, &q, 1, Some(figure_id))?;
        }
    }
    Ok(stored)
}

/// Ergebnis von Einlesen und Ersetzen. `units` = neue Einheiten.
#[derive(Serialize, Default, Debug, PartialEq)]
pub struct Report {
    pub units: usize,
    pub same: usize,
    pub changed: usize,
    pub removed: usize,
    pub figures: usize,
    /// doppelte Seiten, die nicht in die Analyse gingen
    pub skipped: usize,
}

fn insert_unit(conn: &Connection, course_id: i64, doc_id: i64, idx: i64, s: &Section) -> rusqlite::Result<usize> {
    conn.execute(
        "INSERT INTO units(course_id, document_id, idx, page_from, page_to, title, source_text) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![course_id, doc_id, idx, s.from as i64, s.to as i64, format!("Seiten {}-{}", s.from, s.to), s.text],
    )
}

/// Speichert ein neues Dokument und legt pro Abschnitt eine wartende Einheit an.
pub fn store_document(db: &Db, course_id: i64, name: &str, pages: &[String], figures: &[FigureIn]) -> rusqlite::Result<Report> {
    let (pages, skipped) = dedupe_pages(pages);
    let secs = sections(&pages, SECTION_CHARS);
    let mut conn = db.lock().unwrap();
    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO documents(course_id, name, pages, created_at) VALUES(?1, ?2, ?3, ?4)",
        params![course_id, name, pages.len() as i64, db::now()],
    )?;
    let doc_id = tx.last_insert_rowid();
    let idx: i64 = tx.query_row("SELECT COALESCE(MAX(idx) + 1, 0) FROM units WHERE course_id = ?1", [course_id], |r| r.get(0))?;
    for (i, s) in secs.iter().enumerate() {
        insert_unit(&tx, course_id, doc_id, idx + i as i64, s)?;
    }
    let figures = store_figures(&tx, doc_id, figures, &HashSet::new())?;
    // Ohne Text bleibt nichts liegen: der Aufrufer meldet „eingescannt?“
    if !secs.is_empty() {
        tx.commit()?;
    }
    Ok(Report { units: secs.len(), figures, skipped, ..Default::default() })
}

/// Ersetzt ein PDF. Gleiche Abschnitte behalten Einheit, Fragen und Fortschritt. Geänderte werden neu analysiert,
/// ihre Fragen prüft danach die KI (q_state 4). Neue kommen dazu, weggefallene werden samt Fragen gelöscht.
// ponytail: Zuordnung per Wort-Jaccard ≥ 0,5, gierig in Abschnittsreihenfolge. Verschiebt eine neue Seite die Grenzen, gelten Nachbarn als geändert und werden geprüft.
pub fn replace_document(db: &Db, doc_id: i64, name: &str, pages: &[String], figures: &[FigureIn]) -> rusqlite::Result<Report> {
    let (pages, skipped) = dedupe_pages(pages);
    let secs = sections(&pages, SECTION_CHARS);
    let mut r = Report { skipped, ..Default::default() };
    if secs.is_empty() {
        return Ok(r);
    }
    let mut conn = db.lock().unwrap();
    let tx = conn.transaction()?;
    let course_id: i64 = tx.query_row("SELECT course_id FROM documents WHERE id = ?1", [doc_id], |r| r.get(0))?;
    let old: Vec<(i64, i64, String)> = {
        let mut st = tx.prepare("SELECT id, idx, source_text FROM units WHERE document_id = ?1 ORDER BY idx")?;
        let rows = st.query_map([doc_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
        rows.collect::<rusqlite::Result<_>>()?
    };
    // (alte Einheit, unverändert?) je neuem Abschnitt: erst exakt gleiche Texte, dann die ähnlichsten
    let mut matched: Vec<Option<(usize, bool)>> = vec![None; secs.len()];
    let mut used = vec![false; old.len()];
    for (i, s) in secs.iter().enumerate() {
        let n = normalize(&s.text);
        if let Some(j) = (0..old.len()).find(|&j| !used[j] && normalize(&old[j].2) == n) {
            used[j] = true;
            matched[i] = Some((j, true));
        }
    }
    let bag = |t: &str| words(t).into_iter().collect::<HashSet<_>>();
    let old_bags: Vec<HashSet<String>> = old.iter().map(|o| bag(&o.2)).collect();
    for (i, s) in secs.iter().enumerate() {
        if matched[i].is_some() {
            continue;
        }
        let b = bag(&s.text);
        let sim = |o: &HashSet<String>| b.intersection(o).count() as f64 / b.union(o).count().max(1) as f64;
        let best = (0..old.len()).filter(|&j| !used[j]).map(|j| (j, sim(&old_bags[j]))).max_by(|x, y| x.1.total_cmp(&y.1));
        if let Some((j, _)) = best.filter(|&(_, v)| v >= 0.5) {
            used[j] = true;
            matched[i] = Some((j, false));
        }
    }
    for (j, o) in old.iter().enumerate() {
        if !used[j] {
            tx.execute("DELETE FROM units WHERE id = ?1", [o.0])?;
            r.removed += 1;
        }
    }
    // Die Einheiten des Dokuments behalten ihren Platz im Pfad; spätere Dokumente rücken um die Differenz.
    let base = old.first().map(|o| o.1).unwrap_or(0);
    let delta = secs.len() as i64 - old.len() as i64;
    if delta != 0 {
        tx.execute(
            "UPDATE units SET idx = idx + ?1 WHERE course_id = ?2 AND document_id != ?3 AND idx >= ?4",
            params![delta, course_id, doc_id, base + old.len() as i64],
        )?;
    }
    for (i, s) in secs.iter().enumerate() {
        let idx = base + i as i64;
        match matched[i] {
            Some((j, true)) => {
                tx.execute("UPDATE units SET idx = ?1, page_from = ?2, page_to = ?3 WHERE id = ?4", params![idx, s.from as i64, s.to as i64, old[j].0])?;
                r.same += 1;
            }
            Some((j, false)) => {
                // Neuer Text: Titel und Begriffe neu, Erklärung neu; vorhandene Fragen prüft danach die KI.
                tx.execute(
                    "UPDATE units SET idx = ?1, page_from = ?2, page_to = ?3, source_text = ?4, explanation = NULL, status = 'pending',
                       q_state = CASE WHEN q_state >= 2 AND EXISTS(SELECT 1 FROM questions WHERE unit_id = ?5) THEN 4 WHEN q_state = 3 THEN 0 ELSE q_state END
                     WHERE id = ?5",
                    params![idx, s.from as i64, s.to as i64, s.text, old[j].0],
                )?;
                r.changed += 1;
            }
            None => {
                insert_unit(&tx, course_id, doc_id, idx, s)?;
                r.units += 1;
            }
        }
    }
    tx.execute("UPDATE documents SET name = ?1, pages = ?2 WHERE id = ?3", params![name, pages.len() as i64, doc_id])?;
    // Gleiche Bilder behalten ihre Aufgaben samt Fortschritt; weggefallene Grafiken nehmen ihre Beschriftungsaufgaben mit.
    let new_images: HashSet<&str> = figures.iter().map(|f| f.image.as_str()).collect();
    let old_figs: Vec<(i64, String)> = {
        let mut st = tx.prepare("SELECT f.id, f.image FROM figures f JOIN units u ON u.id = f.unit_id WHERE u.document_id = ?1 AND f.page IS NOT NULL")?;
        let rows = st.query_map([doc_id], |r| Ok((r.get(0)?, r.get(1)?)))?;
        rows.collect::<rusqlite::Result<_>>()?
    };
    let mut kept = HashSet::new();
    for (id, image) in old_figs {
        if new_images.contains(image.as_str()) {
            kept.insert(image);
        } else {
            tx.execute("DELETE FROM figures WHERE id = ?1", [id])?;
        }
    }
    r.figures = store_figures(&tx, doc_id, figures, &kept)?;
    tx.commit()?;
    Ok(r)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn q(kind: &str, prompt: &str, options: &[&str], answer: &str) -> Question {
        Question { kind: kind.into(), prompt: prompt.into(), options: options.iter().map(|s| s.to_string()).collect(), answer: answer.into(), why: "weil".into(), ..Default::default() }
    }

    #[test]
    fn splits_into_sections() {
        let pages: Vec<String> = vec!["a ".repeat(1000), "  ".into(), "b ".repeat(1000), "c ".repeat(1000), "kurz".into()];
        let s = sections(&pages, 5000);
        assert_eq!(s.len(), 2);
        assert_eq!((s[0].from, s[0].to), (1, 3)); // leere Seite 2 übersprungen
        assert_eq!((s[1].from, s[1].to), (4, 5));
    }

    #[test]
    fn sections_respect_limit_and_pages() {
        let pages: Vec<String> = (0..6).map(|i| format!("Seite{i} ").repeat(300)).collect(); // je ~2100 Zeichen
        let s = sections(&pages, 5000);
        assert!(s.iter().all(|x| x.text.len() <= 5000 + 400));
        assert_eq!((s[0].from, s[0].to), (1, 2));
        assert_eq!(s.last().unwrap().to, 6);
        let long = vec!["wort ".repeat(3000)]; // 15000 Zeichen auf einer Seite
        let s = sections(&long, 5000);
        assert_eq!(s.len(), 3);
        assert!(s.iter().all(|x| x.from == 1 && x.text.len() <= 5000));
    }

    /// Echter Lauf mit dem heruntergeladenen Modell (dauert, braucht die GGUF-Datei):
    /// `cargo test real_model -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn real_model() {
        let dir = std::env::var("LERNPFAD_MODELS").map(std::path::PathBuf::from).unwrap_or_else(|_| {
            std::path::PathBuf::from(std::env::var("HOME").unwrap()).join(".local/share/de.lernpfad.app/models")
        });
        let tier = std::env::var("LERNPFAD_TIER").unwrap_or_else(|_| "ausgewogen".into());
        let ai = Ai::new(dir, &tier, Box::new(|_| {}));
        ai.ensure_model();
        let text = include_str!("../testdata/marktformen.txt");
        // Vorne eine Orga-Folie: die Analyse soll sie als Seite 1 aussortieren und den Klausur-Hinweis notieren.
        let orga = "Organisatorisches\nVorlesung: Prof. Dr. Muster, Sprechstunde Mi 10-11 Uhr, Raum B 204\n\
                    Klausur: 90 Minuten am 14.02., klausurrelevant sind Marktformen und Preisbildung\nLiteratur: Mankiw, Grundzüge der VWL";
        let secs = sections(&[orga.to_string(), text.to_string()], SECTION_CHARS);
        println!("{} Abschnitt(e), Modell {tier}", secs.len());

        let t = std::time::Instant::now();
        let info = analyze(&ai, "Mikroökonomie", &secs[0].text, true).expect("Analyse");
        println!("\nAnalyse in {:.1} s\n  Orga-Seiten: {:?}\n  Klausur: {}\n  Titel: {}\n  Zusammenfassung: {}", t.elapsed().as_secs_f32(), info.orga, info.klausur, info.title, info.summary);
        assert_eq!(info.orga, vec![1], "Orga-Folie nicht erkannt");
        let secs = vec![Section { text: learn_text(&secs[0].text, Some("[0]")), ..secs.into_iter().next().unwrap() }];
        for term in &info.terms {
            println!("  - {}: {}", term.term, term.definition);
        }

        let t = std::time::Instant::now();
        let qs = generate_questions(&ai, &secs[0].text, 1, &["Preisbildung im Monopol".to_string()], &[]).expect("Fragen");
        println!("\nFragen in {:.1} s ({} gültig)", t.elapsed().as_secs_f32(), qs.len());
        for q in &qs {
            println!("  [{}] {}\n      {:?} -> {}\n      warum: {}", q.kind, q.prompt, q.options, q.answer, q.why);
        }
        assert!(!info.title.is_empty() && info.terms.len() >= 2);
        assert!(qs.len() >= 3, "zu wenige brauchbare Fragen");

        // Nach dem Ersetzen: Fragen zum selben Text sollten die Prüfung fast alle bestehen
        let t = std::time::Instant::now();
        let kept = qs.iter().filter(|q| recheck(&ai, &secs[0].text, (*q).clone()).expect("Prüfung").is_some()).count();
        println!("\nPrüfung in {:.1} s: {kept} von {} Fragen bleiben", t.elapsed().as_secs_f32(), qs.len());

        // Strukturaufgaben mit Selbstprüfung: SWOT-Text soll eine Matrix ergeben, Marktformen keine erfundene.
        for (name, text, level) in [("swot", include_str!("../testdata/swot.txt"), 1), ("swot", include_str!("../testdata/swot.txt"), 2), ("marktformen", text, 1)] {
            let t = std::time::Instant::now();
            let tasks = generate_tasks(&ai, text, level, &[], &[]).expect("Strukturaufgaben");
            println!("\nStrukturaufgaben {name} Stufe {level} in {:.1} s", t.elapsed().as_secs_f32());
            for task in tasks {
                println!("  [{}] {}\n      {}\n      Ablenker: {:?}", task.kind, task.prompt, task.answer, task.options);
                let t = std::time::Instant::now();
                match verify_task(&ai, text, task).expect("Selbstprüfung") {
                    Some(v) => println!("      geprüft ({:.1} s): {}", t.elapsed().as_secs_f32(), v.answer),
                    None => println!("      verworfen ({:.1} s)", t.elapsed().as_secs_f32()),
                }
            }
        }
    }

    #[test]
    fn filters_bad_tasks() {
        let g = |n: &str, i: &[&str]| Group { name: n.into(), items: i.iter().map(|s| s.to_string()).collect() };
        let task = |kind: &str, prompt: &str, options: &[&str], groups: Vec<Group>| Question { groups, ..q(kind, prompt, options, "") };

        // Matrix: Dubletten über Felder hinweg und Ablenker, die einer Aussage gleichen, fliegen raus
        let t = fix(task("sort", "Ordne die Aussagen der SWOT zu.", &["treue kunden", "Schönes Wetter"], vec![g("Stärken", &["Treue Kunden", " "]), g("Risiken", &["Neue Konkurrenz", "treue Kunden", "Hohe Mieten"])]), true).unwrap();
        assert_eq!(t.groups[1].items, vec!["Neue Konkurrenz", "Hohe Mieten"]);
        assert_eq!(t.options, vec!["Schönes Wetter"]);
        assert_eq!(t.answer, "Stärken: Treue Kunden · Risiken: Neue Konkurrenz, Hohe Mieten");
        assert!(fix(task("sort", "Ordne die Aussagen zu.", &[], vec![g("Stärken", &["a", "b", "c"])]), true).is_none()); // nur ein Feld

        // Verankerung: Felder müssen im Material stehen
        let swot = "Die SWOT-Analyse stellt jede Stärke und Schwäche des Unternehmens den Chancen und dem Risiko am Markt gegenüber.";
        assert!(grounded(&task("sort", "x", &[], vec![g("Stärken", &[]), g("Schwächen", &[]), g("Chancen", &[]), g("Risiken", &[])]), swot));
        assert!(!grounded(&task("sort", "x", &[], vec![g("Stärken", &[]), g("Marktmacht", &[])]), swot));

        // Reihenfolge
        assert_eq!(fix(task("order", "Bringe die Schritte in Reihenfolge.", &["Ziel", "Analyse", "Strategie"], vec![]), true).unwrap().answer, "Ziel → Analyse → Strategie");
        assert!(fix(task("order", "Bringe die Schritte in Reihenfolge.", &["Ziel", "ziel", "Analyse"], vec![]), true).is_none());
        let t = fix(task("order", "Bringe die Schritte in Reihenfolge.", &["1. Ziel festlegen", "Schritt 2: Intern analysieren", "- 3) Strategie"], vec![]), true).unwrap();
        assert_eq!(t.options, vec!["Ziel festlegen", "Intern analysieren", "Strategie"]);

        // Lückentext: „wie“ zweimal ist Prosa, keine Doppelfrage; Ablenker gleich einer Lücke fliegt raus
        let t = fix(task("cloze", "Wie gut die [Stärken] sind, zeigt sich, wie die [Konkurrenz] reagiert.", &["stärken", "Kunden"], vec![]), true).unwrap();
        assert_eq!((t.answer.as_str(), t.options.clone()), ("Stärken · Konkurrenz", vec!["Kunden".to_string()]));
        assert!(fix(task("cloze", "Ganz ohne Lücke geschrieben.", &[], vec![]), true).is_none());
        assert_eq!(fix(task("cloze", "Im __[Polypol]__ gibt es viele Anbieter.", &[], vec![]), true).unwrap().prompt, "Im [Polypol] gibt es viele Anbieter.");
        assert!(fix(task("cloze", "Eine [Lücke und eine offene [Klammer.", &[], vec![]), true).is_none());

        // Grafik: Stellen im Bild, ungültige Koordinaten verwerfen
        let spot = |x: f64, label: &str| Spot { x, y: 0.1, w: 0.2, h: 0.1, label: label.into() };
        let t = Question { spots: vec![spot(0.1, " Wurzel "), spot(0.5, "Blatt")], ..q("label", "Beschrifte die Grafik.", &["blatt", "Blüte"], "") };
        let t = fix(t, false).unwrap();
        assert_eq!((t.answer.as_str(), t.options.clone()), ("1 Wurzel · 2 Blatt", vec!["Blüte".to_string()]));
        assert!(fix(Question { spots: vec![spot(0.9, "zu weit rechts")], ..q("label", "Beschrifte die Grafik.", &[], "") }, false).is_none());
        assert!(valid_image("data:image/png;base64,iVBORw0KGgo=") && !valid_image("data:image/svg+xml;base64,PHN2Zz4=") && !valid_image("data:image/png;base64,<script>"));
    }

    #[test]
    fn dedupes_pages() {
        let footer = |n: usize| format!("Prof. Muster · Uni Beispiel\nFolie {n}\n{n}");
        let pages: Vec<String> = [
            "Agenda\nMarkt\nPreis",
            "Markt\nAngebot trifft Nachfrage",                         // Animationsschritt …
            "Markt\nAngebot trifft Nachfrage\nViele Anbieter: Polypol", // … vollständig
            "Agenda\nMarkt\nPreis",                                    // Agenda wiederholt
            "Preis\nDer Preis entsteht am Markt",
            "",
            "Elastizität\nWie stark reagiert die Menge",
            "Monopol\nEin Anbieter setzt den Preis",
            "Oligopol\nWenige Anbieter beobachten sich",
        ]
        .iter()
        .enumerate()
        .map(|(i, p)| if p.is_empty() { String::new() } else { format!("{p}\n{}", footer(i + 1)) })
        .collect();
        let (out, skipped) = dedupe_pages(&pages);
        assert_eq!((out.len(), skipped), (9, 2));
        assert!(out[1].is_empty() && out[3].is_empty() && out[5].is_empty());
        assert_eq!(out[0], "Agenda\nMarkt\nPreis"); // Fußzeile und Seitenzahl weg
        assert_eq!(out[2], "Markt\nAngebot trifft Nachfrage\nViele Anbieter: Polypol");
        assert_eq!(out[8], "Oligopol\nWenige Anbieter beobachten sich");
        // Wenige Seiten: Überschriften bleiben, nichts wird als Fußzeile gestrichen
        let (out, skipped) = dedupe_pages(&["Markt\nA".into(), "Markt\nB".into()]);
        assert_eq!((out, skipped), (vec!["Markt\nA".to_string(), "Markt\nB".to_string()], 0));
    }

    #[test]
    fn distinct_figures_drop_steps() {
        let fig = |image: &str, labels: &[&str]| FigureIn {
            page: 1,
            title: String::new(),
            image: image.into(),
            spots: labels.iter().map(|l| Spot { x: 0.1, y: 0.1, w: 0.1, h: 0.1, label: l.to_string() }).collect(),
        };
        let fs = [fig("a", &["Wurzel", "Blatt"]), fig("b", &["Wurzel", "Blatt", "Blüte"]), fig("b", &[]), fig("c", &["Blüte", "blatt", "Wurzel"]), fig("d", &[])];
        let refs: Vec<&FigureIn> = fs.iter().collect();
        assert_eq!(distinct_figures(&refs), vec![false, true, false, false, true]);
    }

    #[test]
    fn sheet_keeps_only_grounded_points() {
        let text = "Im Marktgleichgewicht sind angebotene und nachgefragte Menge gleich. Bei einem Preis darüber entsteht ein Angebotsüberschuss. \
                    Ablauf: Preis steigt, Nachfrage sinkt, Lager wächst, Preis fällt wieder.";
        let r = clean_sheet(
            SheetPoints {
                kern: "- Im Marktgleichgewicht sind angebotene und nachgefragte Menge gleich.".into(),
                punkte: vec![
                    "• Preis über dem Gleichgewicht: Angebotsüberschuss".into(),
                    "Im Marktgleichgewicht sind angebotene und nachgefragte Menge gleich.".into(), // doppelt zum Kern
                    "Die Spieltheorie erklärt Oligopole mit Auszahlungsmatrizen".into(),            // nicht im Material
                    "In der Klausur: Angebotsüberschuss im Marktgleichgewicht".into(),             // Organisatorisches
                ],
                folge: vec!["Preis steigt".into(), "Nachfrage sinkt".into(), "Lager wächst".into(), "Preis fällt wieder".into()],
            },
            text,
        );
        assert_eq!(r.kern, "Im Marktgleichgewicht sind angebotene und nachgefragte Menge gleich.");
        assert_eq!(r.punkte, vec!["Preis über dem Gleichgewicht: Angebotsüberschuss"]);
        assert_eq!(r.folge.len(), 4);
        // Ein Ablauf zählt nur ganz: zu kurz oder erfunden → leer
        let short = clean_sheet(SheetPoints { folge: vec!["Preis steigt".into(), "Nachfrage sinkt".into()], ..Default::default() }, text);
        let made_up = clean_sheet(SheetPoints { folge: vec!["Zinsen steigen".into(), "Kredite teurer".into(), "Investitionen fallen".into()], ..Default::default() }, text);
        assert_eq!((short.folge.len(), made_up.folge.len()), (0, 0));
    }

    #[test]
    fn sheet_text_without_examples_and_meta() {
        assert_eq!(
            polish("Komplementärgut: Ein Gut, das zusammen mit einem anderen genutzt wird, etwa Drucker und Tinte.").as_deref(),
            Some("Komplementärgut: Ein Gut, das zusammen mit einem anderen genutzt wird.")
        );
        assert_eq!(polish("- Substitut (z. B. Butter und Margarine) ersetzt ein anderes Gut.").as_deref(), Some("Substitut ersetzt ein anderes Gut."));
        assert_eq!(polish("Elastizität = ΔMenge% / ΔPreis%, z. B. bei Benzin gering. Betrag < 1: unelastisch.").as_deref(), Some("Elastizität = ΔMenge% / ΔPreis%. Betrag < 1: unelastisch."));
        assert_eq!(polish("Die Steuer beträgt etwa 19 %.").as_deref(), Some("Die Steuer beträgt etwa 19 %."));
        assert_eq!(polish("Der Anteil liegt, etwa 40 %, über dem Schnitt.").as_deref(), Some("Der Anteil liegt, etwa 40 %, über dem Schnitt."));
        for meta in ["Dieses Material erklärt, wie Märkte funktionieren.", "Im Abschnitt geht es um Preise.", "Es geht um Angebot und Nachfrage.", "Beispiel: Ein Café in der Innenstadt.", "Z. B. Drucker und Tinte.", "Laut Folie 3 gilt das."] {
            assert_eq!(polish(meta), None, "{meta}");
        }
        // Gespeicherte Texte: Kernsatz mit Meta-Satz fällt weg, Punkte werden gesäubert
        let p = polish_points(SheetPoints { kern: "Das Material erklärt Elastizität.".into(), punkte: vec!["Unelastisch: Betrag < 1, etwa bei Salz.".into()], folge: vec![] });
        assert_eq!((p.kern.as_str(), p.punkte), ("", vec!["Unelastisch: Betrag < 1.".to_string()]));
    }

    #[test]
    fn abbreviations_from_the_material() {
        let text = "Human-Centered Design (HCD) stellt den Menschen ins Zentrum. Das Bruttoinlandsprodukt (BIP) misst die Leistung.\n\
                    KPI (Key Performance Indicator) sind Kennzahlen. Siehe dazu die Grafik (siehe oben) und die Studie (2024). Wichtig ist das (KPI).";
        assert_eq!(
            abbreviations(text),
            vec![
                ("Human-Centered Design".to_string(), "HCD".to_string()),
                ("Bruttoinlandsprodukt".to_string(), "BIP".to_string()),
                ("Key Performance Indicator".to_string(), "KPI".to_string()),
            ]
        );
        assert!(abbreviations("Das ist wichtig (KPI) für alle.").is_empty());
    }

    #[test]
    fn duplicates_but_not_opposites() {
        let kept = vec![stems("Angebotsüberschuss: Beim aktuellen Preis wird mehr angeboten als nachgefragt.")];
        assert!(!covered(&stems("Nachfrageüberschuss: Beim aktuellen Preis wird mehr nachgefragt als angeboten."), &kept));
        let kept = vec![stems("Gleichgewichtspreis: Der Preis, bei dem angebotene und nachgefragte Menge gleich sind.")];
        assert!(covered(&stems("Gleichgewichtspreis – bei ihm sind angebotene und nachgefragte Mengen gleich"), &kept));
        assert!(!covered(&stems("Preis steigt"), &kept)); // zu kurz zum Vergleichen
    }

    #[test]
    fn finds_added_topics_in_the_material() {
        let texts = vec![
            "Vorgehensmodelle\n\nDas Wasserfall-Modell arbeitet die Phasen streng nacheinander ab.".to_string(),
            "Designprozess\n\nDer Prozess Double Diamond hat vier Phasen: Discover, Define, Develop, Deliver.\n\nHCD stellt den Menschen ins Zentrum.".to_string(),
        ];
        assert_eq!(find_topic("Wasserfallmodell", &texts), "Das Wasserfall-Modell arbeitet die Phasen streng nacheinander ab.");
        assert!(find_topic("Double Diamond Prozess", &texts).starts_with("Der Prozess Double Diamond"));
        assert_eq!(find_topic("HCD", &texts), "HCD stellt den Menschen ins Zentrum.");
        // Steht nirgends; kurzes Thema nur als ganzes Wort
        assert_eq!(find_topic("Scrum", &texts), "");
        assert_eq!(find_topic("UX", &[String::from("Luxus für alle")]), "");
        assert_eq!(find_topic("UX", &[String::from("Gute UX ist unsichtbar")]), "Gute UX ist unsichtbar");
    }

    #[test]
    fn orga_pages_and_exam_topics() {
        let s = sections(&["Organisatorisches\nKlausur am 14.02.".into(), "Markt\nAngebot trifft Nachfrage".into(), "Preis\nentsteht am Markt".into()], 5000);
        assert_eq!(s.len(), 1);
        assert_eq!(pages_of(&s[0].text).len(), 3);
        assert_eq!(learn_text(&s[0].text, Some("[0]")), "Markt\nAngebot trifft Nachfrage\n\nPreis\nentsteht am Markt");
        assert_eq!(learn_text(&s[0].text, None), s[0].text); // Nutzer will alles
        assert_eq!(learn_text(&s[0].text, Some("[]")), s[0].text);

        // Klausur-Hinweis nur, wenn er aus dem Material stammt
        assert!(hint_grounded("Klausurrelevant: Marktformen und Preisbildung", "In der Klausur sind Marktformen und Preisbildung klausurrelevant."));
        assert!(!hint_grounded("Kapitel 7 Spieltheorie und Auktionen", "In der Klausur sind Marktformen und Preisbildung klausurrelevant."));

        assert_eq!(exam_topics("1. Marktformen\n- Preisbildung im Monopol; Elastizität\n\n• marktformen\n42"), vec!["Marktformen", "Preisbildung im Monopol", "Elastizität"]);

        // Beide Schema-Varianten lassen sich in eine Grammatik übersetzen (maxLength, Enum der Seiten)
        for filter in [true, false] {
            llama_cpp_2::json_schema_to_grammar(&unit_schema(3, filter)).expect("Grammatik");
        }
    }

    #[test]
    fn filters_bad_questions() {
        let qs = vec![
            q("mc", "Was beschreibt die Nachfrage?", &["A", "B", "C", "d"], "D"),          // ok, Antwort wird zu "d"
            q("mc", "Was steht auf Seite 5?", &["A", "B", "C", "D"], "A"),                  // Seitenverweis
            q("mc", "Was ist X und welche Arten gibt es?", &["A", "B", "C", "D"], "A"),     // Doppelfrage
            q("mc", "Welche Option fehlt hier?", &["A", "B", "C", "D"], "E"),               // Antwort nicht in Optionen
            q("true_false", "Die Erde ist rund.", &["x"], "wahr"),                          // ok → Richtig
            q("fill_blank", "Ein ____ speichert Daten.", &["Puffer", "Register"], "Speicher"), // ok, Antwort ergänzt
            q("fill_blank", "Ohne Lücke im Satz.", &["A", "B"], "A"),                        // keine Lücke
            q("mc", "Was beschreibt die Nachfrage?", &["A", "B", "C", "D"], "A"),           // Duplikat
            q("mc", "Wann findet die Klausur statt?", &["A", "B", "C", "D"], "A"),          // Organisatorisches
        ];
        let out = validate(qs);
        assert_eq!(out.len(), 3, "{out:#?}");
        assert_eq!(out[0].answer, "d");
        assert_eq!(out[1].answer, "Richtig");
        assert_eq!(out[1].options, vec!["Richtig", "Falsch"]);
        assert_eq!(out[2].prompt, "Ein ___ speichert Daten.");
        assert!(out[2].options.contains(&"Speicher".to_string()));
    }

    #[test]
    fn finds_questions_on_slides() {
        let text = "Marktformen\nWas versteht man unter einem Polypol?\n2. Nennen Sie drei Marktformen\nAufgaben des Marketings\nNoch Fragen?\n\
                    Kontrollfrage: Wer setzt im Monopol den Preis\nIm Polypol gibt es viele Anbieter.\nWas versteht man unter einem Polypol?";
        assert_eq!(
            slide_questions(text),
            ["Was versteht man unter einem Polypol?", "Nennen Sie drei Marktformen", "Kontrollfrage: Wer setzt im Monopol den Preis"]
        );
    }

    #[test]
    fn notes_must_come_from_the_slide() {
        let page = "Das Polypol\nIm Polypol gibt es viele kleine Anbieter und viele Nachfrager. Kein Anbieter kann den Preis beeinflussen.";
        let n = check_note("Es geht um: Das Polypol", "Im Polypol kann kein Anbieter den Preis beeinflussen.", page).unwrap();
        assert_eq!(n, Note { about: "Das Polypol".into(), key: "Im Polypol kann kein Anbieter den Preis beeinflussen.".into() });
        // erfunden: die Wörter stehen nicht auf der Folie
        assert_eq!(check_note("Das Polypol", "Monopolisten maximieren ihren Gewinn durch Mengenreduktion.", page), None);
        // Meta-Satz über das Material
        assert_eq!(check_note("Das Polypol", "Diese Folie erklärt das Polypol mit vielen Anbietern.", page), None);
    }

    #[test]
    fn found_tasks_must_come_from_the_document() {
        let text = "Aufgabe 1 (10 Punkte)\na) Erläutern Sie das Gesetz der Nachfrage.\nLösung: Steigt der Preis, sinkt die nachgefragte Menge.";
        let found = vec![
            Found { aufgabe: "Erläutern Sie das Gesetz der Nachfrage.".into(), loesung: "Steigt der Preis, sinkt die nachgefragte Menge.".into(), thema: "Gesetz der Nachfrage".into() },
            Found { aufgabe: "Erläutern Sie das Gesetz der Nachfrage.".into(), loesung: "Angebot schafft sich seine eigene Nachfrage durch Investitionen.".into(), thema: "Saysches Theorem".into() },
            Found { aufgabe: "Berechnen Sie die Kreuzpreiselastizität zwischen Kaffee und Tee.".into(), ..Default::default() },
        ];
        let kept = ground_found(found, text);
        assert_eq!(kept.len(), 2);
        assert_eq!(kept[0].thema, "Gesetz der Nachfrage");
        // erfundene Lösung und erfundenes Thema werden leer, die Aufgabe bleibt
        assert_eq!((kept[1].loesung.as_str(), kept[1].thema.as_str()), ("", ""));
    }

    #[test]
    fn tasks_find_their_unit() {
        let units = vec![(1, stems(include_str!("../testdata/marktformen.txt"))), (2, stems(include_str!("../testdata/swot.txt")))];
        assert_eq!(best_unit("Erläutern Sie, wann ein Unternehmen im Polypol seinen Gewinn maximiert.", &units), Some(1));
        assert_eq!(best_unit("Ordnen Sie Stärken, Schwächen, Chancen und Risiken eines Cafés zu.", &units), Some(2));
        // Stoff, der in keinem Skript steht
        assert_eq!(best_unit("Berechnen Sie die Kreuzpreiselastizität von Kaffee und Tee.", &units), None);
        assert_eq!(best_unit("Erläutern Sie kurz.", &units), None);
    }
}
