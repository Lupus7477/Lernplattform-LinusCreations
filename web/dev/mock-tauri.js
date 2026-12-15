// Ahmt den Rust-Kern mit Beispieldaten nach. Zwei Einsätze (main.js entscheidet):
//  - Entwicklung im Browser ohne Tauri: wird zu window.__TAURI__
//  - App-Tour (?demo=<gesehene Version>): wird zu window.__LERNPFAD_DEMO__, auch in der echten App. Die Tour zeigt so
//    echte Bildschirme mit diesem Beispielkurs, ohne die Daten der Nutzer anzufassen. Was die Tour zeigt, braucht hier Daten.
// Parameter: ?ai=ready (KI sofort bereit), ?empty (ohne Kurse), ?server (als Server-Konto), ?server&login (Anmeldung),
// ?long (sehr lange Texte: Kursname, Einheitstitel, Erfolge, Motivationssatz, Gegnername; zum Prüfen am Handy)

const q = new URLSearchParams(location.search);
const SERVER = q.has("server") || q.has("tourserver"); // tourserver: App-Tour eines Server-Kontos (mit Battle)
const listeners = {};
const fire = (ev, payload) => (listeners[ev] || []).forEach((fn) => fn({ payload }));
const now = () => Math.floor(Date.now() / 1000);
const DAY = 86400;
const day = (offset) => new Date(Date.now() - offset * DAY * 1000).toLocaleDateString("sv-SE");
const norm = (s) => s.trim().toLowerCase().replace(/[.!?]+$/, "");

const TIERS = [
  { id: "kompakt", label: "Kompakt (Qwen3.5 2B, 1,3 GB)", size: 1280835840 },
  { id: "ausgewogen", label: "Ausgewogen (Qwen3.5 4B, 2,7 GB)", size: 2740937888 },
];
// ?ai=ready: KI da, ?ai=missing: noch nicht geladen (die App fragt erst), sonst: lädt gerade
const aiStart = q.get("ai") === "ready" || q.has("demo") ? "ready" : q.get("ai") === "missing" ? "missing" : "downloading";
let ai = { state: aiStart, done: 0, total: TIERS[1].size, size: TIERS[1].size, tier: "ausgewogen", label: TIERS[1].label, loaded: false };
function download() {
  ai = { ...ai, state: "downloading", done: 0 };
  const t = setInterval(() => {
    ai.done = Math.min(ai.total, ai.done + ai.total / 14);
    if (ai.done >= ai.total) {
      ai = { ...ai, state: "ready" };
      clearInterval(t);
    }
    fire("ai-status", { ...ai });
  }, 450);
}
if (ai.state === "downloading") download();

/** SWOT-Grafik wie aus einer Folie: Feldtitel übermalt, die Stichpunkte bleiben stehen. */
function swotImage() {
  const c = document.createElement("canvas");
  c.width = 900;
  c.height = 600;
  const x = c.getContext("2d");
  x.fillStyle = "#fff";
  x.fillRect(0, 0, 900, 600);
  const fields = [
    ["#d8f1e4", ["Erfahrenes Team", "Treue Stammkunden"]],
    ["#fbdde1", ["Veraltete Kasse", "Wenig Sitzplätze"]],
    ["#dfe6ff", ["Neues Bürogebäude", "Lieferdienste"]],
    ["#fff1bd", ["Kette eröffnet nebenan", "Steigende Mieten"]],
  ];
  fields.forEach(([color, lines], i) => {
    const [fx, fy] = [30 + (i % 2) * 430, 30 + Math.floor(i / 2) * 280];
    x.fillStyle = color;
    x.fillRect(fx, fy, 410, 260);
    x.fillStyle = "#18202f";
    x.font = "22px sans-serif";
    lines.forEach((l, j) => x.fillText(`• ${l}`, fx + 24, fy + 120 + j * 40));
  });
  return c.toDataURL("image/png");
}
// Hochkant-Grafik (Nachfragekurve), Beschriftungen schon übermalt wie beim Import: prüft Legende daneben mit Linien
function curveImage() {
  const c = document.createElement("canvas");
  c.width = 480;
  c.height = 600;
  const x = c.getContext("2d");
  x.fillStyle = "#fff";
  x.fillRect(0, 0, 480, 600);
  x.strokeStyle = "#18202f";
  x.lineWidth = 4;
  x.beginPath();
  x.moveTo(60, 40);
  x.lineTo(60, 540);
  x.lineTo(440, 540);
  x.stroke();
  x.strokeStyle = "#2d47d8";
  x.beginPath();
  x.moveTo(90, 90);
  x.quadraticCurveTo(160, 420, 420, 480);
  x.stroke();
  x.setLineDash([10, 8]);
  x.strokeStyle = "#8a93a6";
  x.beginPath();
  x.moveTo(60, 330);
  x.lineTo(205, 330);
  x.lineTo(205, 540);
  x.stroke();
  return c.toDataURL("image/png");
}
const CURVE_SPOTS = [
  { x: 0.02, y: 0.02, w: 0.2, h: 0.06, label: "Preis" },
  { x: 0.74, y: 0.92, w: 0.22, h: 0.06, label: "Menge" },
  { x: 0.6, y: 0.68, w: 0.3, h: 0.06, label: "Nachfragekurve" },
  { x: 0.36, y: 0.5, w: 0.26, h: 0.06, label: "Gleichgewicht bei p* und x*" },
];
const SWOT_SPOTS = [0, 1, 2, 3].map((i) => ({ x: (30 + (i % 2) * 430 + 20) / 900, y: (30 + Math.floor(i / 2) * 280 + 20) / 600, w: 200 / 900, h: 50 / 600, label: ["Stärken", "Schwächen", "Chancen", "Risiken"][i] }));

const firstIdx = (d) => Math.min(...db.units.filter((u) => u.document_id === d.id).map((u) => u.idx));
const db = {
  goal: 20,
  courses: q.has("empty")
    ? []
    : [
        { id: 1, name: "Mikroökonomie", exam_date: day(-23), created_at: 1, owner_id: 1, shared: false, exam_focus: "Marktgleichgewicht\nPreiselastizität der Nachfrage", exam_hints: ["Klausurrelevant sind Kapitel 1 bis 3 und die Elastizitäten", "Keine Fragen zur Spieltheorie"] },
        { id: 2, name: "Wirtschaftsinformatik", exam_date: day(-40), created_at: 2, owner_id: 1, shared: false, exam_focus: "SWOT-Analyse" },
      ],
  documents: [
    { id: 1, course_id: 1, name: "VL01_Markt_und_Preis.pdf" },
    { id: 2, course_id: 1, name: "VL02_Elastizitaeten.pdf" },
    { id: 3, course_id: 2, name: "WI03_Strategische_Analyse.pdf" },
  ],
  figures: [
    { id: 1, unit_id: 8, page: 4, image: swotImage() },
    { id: 2, unit_id: 2, page: 9, image: curveImage() },
  ],
  units: [
    { id: 9, course_id: 1, document_id: 1, idx: -1, page_from: 1, page_to: 2, title: "Organisatorisches", summary: "Termine der Vorlesung, Ablauf der Klausur und die Literaturliste.", status: "orga", q_state: 0 },
    { id: 1, course_id: 1, document_id: 1, idx: 0, page_from: 1, page_to: 6, orga: 1, title: "Angebot und Nachfrage", summary: "Wie Käufer und Verkäufer auf Preise reagieren und warum Nachfragekurven fallen und Angebotskurven steigen.", status: "ready", q_state: 2 },
    { id: 2, course_id: 1, document_id: 1, idx: 1, page_from: 7, page_to: 12, exam: ["Marktgleichgewicht"], title: "Das Marktgleichgewicht", summary: "Wo sich Angebot und Nachfrage treffen und was bei Überschuss oder Knappheit passiert.", status: "ready", q_state: 2 },
    { id: 3, course_id: 1, document_id: 1, idx: 2, page_from: 13, page_to: 17, title: "Verschiebungen der Kurven", summary: "Welche Ereignisse eine Kurve verschieben und welche nur eine Bewegung entlang der Kurve auslösen.", status: "ready", q_state: 2 },
    { id: 4, course_id: 1, document_id: 2, idx: 3, page_from: 1, page_to: 5, exam: ["Preiselastizität der Nachfrage"], title: "Preiselastizität der Nachfrage", summary: "Wie stark die nachgefragte Menge reagiert, wenn sich der Preis ändert.", status: "ready", q_state: 2 },
    { id: 5, course_id: 1, document_id: 2, idx: 4, page_from: 6, page_to: 10, title: "Kreuzpreis- und Einkommenselastizität", summary: "Substitute, Komplemente und was ein höheres Einkommen mit der Nachfrage macht.", status: "ready", q_state: 1 },
    { id: 6, course_id: 1, document_id: 2, idx: 5, page_from: 11, page_to: 15, title: "Seiten 11-15", summary: "", status: "pending", q_state: 0 },
    { id: 7, course_id: 1, document_id: 2, idx: 6, page_from: 16, page_to: 19, title: "Seiten 16-19", summary: "", status: "pending", q_state: 0 },
    { id: 8, course_id: 2, document_id: 3, idx: 0, page_from: 1, page_to: 8, exam: ["SWOT-Analyse"], title: "SWOT-Analyse", summary: "Wie man interne Stärken und Schwächen mit externen Chancen und Risiken verbindet und daraus Strategien ableitet.", status: "ready", q_state: 2 },
  ],
  terms: [
    [1, "Nachfragekurve", "Zeigt, welche Menge Käufer bei jedem Preis kaufen möchten."],
    [1, "Angebotskurve", "Zeigt, welche Menge Verkäufer bei jedem Preis anbieten."],
    [1, "Ceteris paribus", "Alle anderen Einflüsse bleiben gleich, nur eine Größe ändert sich."],
    [1, "Gesetz der Nachfrage", "Steigt der Preis, sinkt die nachgefragte Menge."],
    [2, "Gleichgewichtspreis", "Der Preis, bei dem angebotene und nachgefragte Menge gleich sind."],
    [2, "Angebotsüberschuss", "Beim aktuellen Preis wird mehr angeboten als nachgefragt."],
    [2, "Nachfrageüberschuss", "Beim aktuellen Preis wird mehr nachgefragt als angeboten."],
    [3, "Komplementärgut", "Ein Gut, das zusammen mit einem anderen genutzt wird, etwa Drucker und Tinte."],
    [3, "Substitut", "Ein Gut, das ein anderes ersetzen kann, etwa Butter und Margarine."],
    [3, "Bewegung entlang der Kurve", "Folge einer Preisänderung des Gutes selbst."],
    [4, "Preiselastizität", "Prozentuale Mengenänderung geteilt durch prozentuale Preisänderung."],
    [4, "Unelastisch", "Die Menge reagiert kaum auf den Preis, der Betrag der Elastizität ist kleiner als 1."],
    [4, "Elastisch", "Die Menge reagiert stark auf den Preis, der Betrag ist größer als 1."],
    [8, "SWOT-Analyse", "Stellt Stärken und Schwächen des Unternehmens den Chancen und Risiken am Markt gegenüber."],
    [8, "Interne Analyse", "Betrachtet, was das Unternehmen selbst beeinflussen kann: Stärken und Schwächen."],
    [8, "Externe Analyse", "Betrachtet Markt und Umwelt: Chancen und Risiken."],
  ].map(([unit_id, term, definition], i) => ({ id: i + 1, unit_id, term, definition })),
  questions: [
    [1, "mc", "Was beschreibt das Gesetz der Nachfrage?", ["Steigt der Preis, sinkt die nachgefragte Menge", "Steigt der Preis, steigt die nachgefragte Menge", "Der Preis hat keinen Einfluss auf die Menge", "Das Angebot bestimmt allein die Nachfrage"], "Steigt der Preis, sinkt die nachgefragte Menge", "Höhere Preise machen ein Gut für viele Käufer weniger attraktiv."],
    [1, "true_false", "Die Angebotskurve verläuft normalerweise steigend.", ["Richtig", "Falsch"], "Richtig", "Bei höheren Preisen lohnt es sich für Verkäufer, mehr anzubieten."],
    [1, "fill_blank", "„Alle anderen Einflüsse bleiben gleich“ heißt in der Ökonomie ___.", ["ceteris paribus", "laissez faire", "pro rata", "de facto"], "ceteris paribus", "Ceteris paribus isoliert die Wirkung einer einzigen Größe."],
    [1, "mc", "Welche Größe steht bei der Nachfragekurve auf der senkrechten Achse?", ["Der Preis", "Die Menge", "Das Einkommen", "Die Kosten"], "Der Preis", "In der Ökonomie trägt man den Preis traditionell senkrecht ab."],
    [1, "true_false", "Eine Preisänderung verschiebt die Nachfragekurve.", ["Richtig", "Falsch"], "Falsch", "Eine Preisänderung führt zu einer Bewegung entlang der Kurve, nicht zu einer Verschiebung."],
    [2, "mc", "Was passiert bei einem Preis über dem Gleichgewichtspreis?", ["Es entsteht ein Angebotsüberschuss", "Es entsteht ein Nachfrageüberschuss", "Der Markt ist im Gleichgewicht", "Die Nachfragekurve verschiebt sich"], "Es entsteht ein Angebotsüberschuss", "Bei hohem Preis bieten Verkäufer mehr an, als Käufer haben wollen."],
    [2, "fill_blank", "Im Gleichgewicht sind angebotene und nachgefragte ___ gleich.", ["Menge", "Kosten", "Elastizität", "Nutzen"], "Menge", "Der Gleichgewichtspreis gleicht die Mengen aus."],
    [2, "true_false", "Bei einem Nachfrageüberschuss steigt der Preis tendenziell.", ["Richtig", "Falsch"], "Richtig", "Knappheit lässt Käufer mehr bieten."],
    [2, "label", "Beschrifte das Preis-Mengen-Diagramm.", [], "", "Der Preis steht senkrecht, die Menge waagerecht.", { spots: CURVE_SPOTS, figure_id: 2 }],
    [3, "mc", "Der Preis für Tinte steigt stark. Was passiert mit der Nachfrage nach Druckern?", ["Sie sinkt", "Sie steigt", "Sie bleibt gleich", "Sie wird unendlich elastisch"], "Sie sinkt", "Drucker und Tinte sind Komplemente."],
    [4, "mc", "Die Elastizität beträgt -0,4. Wie reagiert die Nachfrage?", ["Unelastisch", "Elastisch", "Vollkommen elastisch", "Gar nicht"], "Unelastisch", "Der Betrag ist kleiner als 1."],
    [8, "sort", "Ordne die Aussagen den vier Feldern der SWOT-Analyse zu.", [], "", "Stärken und Schwächen liegen im Unternehmen, Chancen und Risiken kommen von außen.", {
      groups: [
        { name: "Stärken", items: ["Gut ausgebildetes Personal", "Bekannte Marke"] },
        { name: "Schwächen", items: ["Veraltete IT", "Hohe Kosten"] },
        { name: "Chancen", items: ["Wachsender Online-Markt", "Neue Zielgruppe"] },
        { name: "Risiken", items: ["Neue Konkurrenz", "Strengeres Gesetz"] },
      ],
    }],
    [8, "sort", "Das Café „Bohne“ liegt in der Innenstadt. Erstelle seine SWOT-Analyse: Was gehört wohin?", ["Der Kaffee schmeckt nach Kaffee", "Im Winter ist es kalt"], "", "Nicht jede Aussage über das Café gehört in die Analyse.", {
      groups: [
        { name: "Stärken", items: ["Barista mit 10 Jahren Erfahrung"] },
        { name: "Schwächen", items: ["Nur 12 Sitzplätze"] },
        { name: "Chancen", items: ["Neues Bürogebäude gegenüber"] },
        { name: "Risiken", items: ["Eine Kette eröffnet nebenan"] },
      ],
    }],
    [8, "order", "Bring die Schritte einer SWOT-Analyse in die richtige Reihenfolge.", ["Ziel der Analyse festlegen", "Stärken und Schwächen erfassen", "Chancen und Risiken erfassen", "Felder in der Matrix kombinieren", "Strategien ableiten"], "", "Erst intern, dann extern, dann kombinieren."],
    [8, "cloze", "Die SWOT-Analyse verbindet eine [interne] Analyse der Stärken und Schwächen mit einer [externen] Analyse der Chancen und Risiken.", ["finanzielle", "politische"], "", "Intern = im Unternehmen, extern = Markt und Umwelt."],
    [8, "label", "Beschrifte die Felder der SWOT-Matrix.", [], "", "Oben steht, was hilft und schadet; links, ob es von innen oder außen kommt.", { spots: SWOT_SPOTS, figure_id: 1 }],
  ].map(([unit_id, kind, prompt, options, answer, why, extra = {}], i) => summarize({ id: i + 1, unit_id, kind, prompt, options, answer, why, groups: [], spots: [], figure_id: null, ...extra, box: i % 4 === 1 && unit_id !== 8 ? 2 : 0, due_at: i % 4 === 1 && unit_id !== 8 ? now() - 10 : 0, hidden: false })),
  lessons: q.has("empty")
    ? []
    : [
        { unit_id: 1, xp: 22, correct: 7, total: 9, at: now() - 1 * DAY },
        { unit_id: 2, xp: 17, correct: 5, total: 8, at: now() - 2 * DAY },
        { unit_id: 1, xp: 25, correct: 6, total: 9, at: now() - 4 * DAY },
      ],
  // Motivation: Erfolge (id → Zeitpunkt), Pausentage auf Vorrat
  // Erfolge: „Kurs:id“ pro Kurs, „id“ allgemein
  badges: q.has("empty") ? {} : { "1:first": now() - 4 * DAY },
  freezes: 1,
  nextId: 100,
};
if (q.has("empty")) db.units = [];
const visible = () => db.questions.filter((x) => !x.hidden);
// Hilfsblatt: Kurztexte der KI je Einheit (wie units.sheet); zuletzt falsch beantwortet = diese Fragen
const sheetParts = new Map();
const sheetMine = new Map(); // eigene Fassungen („fasse … neu zusammen“), wie sheet_mine
const WRONG = new Set([5, 6, 11, 14]);
let user = SERVER && !q.has("login") ? { name: "Alex", admin: true } : null;
const sessions = [
  { id: 1, label: "Firefox · Linux", ip: "192.168.1.20", last_seen: now() - 60, current: true },
  { id: 2, label: "Lernpfad-App · Android", ip: "192.168.1.31", last_seen: now() - 3 * DAY, current: false },
];
const members = [
  { id: 1, name: "Alex", admin: true, disabled: false, me: true },
  { id: 2, name: "Sam", admin: false, disabled: false, me: false },
  { id: 3, name: "Jo", admin: false, disabled: false, me: false },
  { id: 4, name: "Mira", admin: false, disabled: false, me: false },
  { id: 5, name: "Kemal", admin: false, disabled: false, me: false },
];
const courseMembers = new Map(); // Kurs → Set der ausgewählten Personen

function streak() {
  const days = [...new Set(db.lessons.map((l) => Math.floor((l.at - new Date().getTimezoneOffset() * 60) / DAY)))].sort((a, b) => b - a);
  const today = Math.floor((now() - new Date().getTimezoneOffset() * 60) / DAY);
  if (!days.length || days[0] < today - 1) return 0;
  let n = 1;
  for (let i = 1; i < days.length && days[i - 1] - days[i] === 1; i++) n++;
  return n;
}
// Wie core/src/learn.rs (level, title) und core/src/motivation.rs (Auszug der Erfolge)
const TITLES = ["Erste Schritte", "Neugierig", "Wissbegierig", "Fleißig", "Sattelfest", "Kenntnisreich", "Souverän", "Meisterhaft", "Brillant", "Legendär"];
function level(xp) {
  let lvl = 1;
  for (;;) {
    const need = 40 + 20 * (lvl - 1);
    if (lvl >= 100 || xp < need) return [lvl, xp, need];
    xp -= need;
    lvl++;
  }
}
// Titel und Erfolgsnamen pro Kurs: im Kern schreibt sie die KI passend zum Kursnamen, im Mock stehen Beispiele mit {course}.
// Wie die KI sie jetzt schreibt: Stufen, die man im Fach durchläuft (hier VWL), nicht „{Kurs}-Irgendwas“
const STAGES = ["Erstsemester", "Tutor", "Werkstudent", "Junior-Analyst", "Analyst", "Ökonom", "Senior-Ökonom", "Chefvolkswirt", "Wirtschaftsweiser", "Nobelpreis-Anwärter"];
const BADGES = [
  { id: "first", title: "Los geht's", ai: "Erste {course}-Schritte", desc: "Schließe deine erste Lektion in diesem Kurs ab.", icon: "star-fill", global: false },
  { id: "ten", title: "Dranbleiben", ai: "{course}-Dauerbrenner", desc: "Schließe 10 Lektionen in diesem Kurs ab.", icon: "cards", global: false },
  { id: "perfect", title: "Fehlerfrei", ai: "Makellos in {course}", desc: "Schaffe eine Lektion mit mindestens 5 Aufgaben ohne Fehler.", icon: "sparkle", global: false },
  { id: "run10", title: "Im Fluss", ai: "{course}-Flow", desc: "Beantworte 10 Aufgaben hintereinander richtig.", icon: "fire-fill", global: false },
  { id: "level10", title: "Level 10", ai: "{course}-Ass", desc: "Erreiche Level 10 in diesem Kurs.", icon: "trophy", global: false },
  { id: "week", title: "Eine Woche", desc: "Lerne 7 Tage in Folge.", icon: "calendar-blank", global: true },
  { id: "comeback", title: "Wieder da", desc: "Lerne nach ein paar Tagen Pause weiter. Pausen gehören dazu.", icon: "arrow-clockwise", global: true },
];
const LONG = q.has("long");
if (LONG && db.courses.length) {
  db.courses[0].name = "Einführung in die Betriebswirtschaftslehre und Kreuzpreiselastizitätsberechnung";
  for (const u of db.units) if (u.status === "ready") u.title += ": Grundlagen, Anwendungen und typische Klausuraufgaben (Teil 2)";
}
const courseName = (id) => db.courses.find((c) => c.id === id)?.name;
const courseOf = (l) => l.course_id ?? db.units.find((u) => u.id === l.unit_id)?.course_id ?? null;
const badgeKey = (b, courseId) => (b.global ? b.id : `${courseId}:${b.id}`);
const badgeOut = (b, courseId) => ({
  id: b.id,
  title: b.global || courseId == null ? b.title : b.ai.replace("{course}", courseName(courseId)),
  desc: b.desc,
  icon: b.icon,
  global: b.global,
  at: db.badges[badgeKey(b, courseId)] ?? null,
});
function courseLevel(courseId) {
  const [lvl, inLevel, need] = level(db.lessons.filter((l) => courseId == null || courseOf(l) === courseId).reduce((a, l) => a + l.xp, 0));
  const name = courseName(courseId);
  // ?long: wie der Ersatz-Titel im Kern, solange die KI noch nichts geschrieben hat: „Kursname · Stufenwort“
  const titleAt = (n) => (LONG && name ? `${name} · ${TITLES[Math.min(9, Math.floor((n - 1) / 10))]}` : (name ? STAGES : TITLES)[Math.min(9, Math.floor((n - 1) / 10))]);
  const next = (Math.floor((lvl - 1) / 10) + 1) * 10 + 1;
  return { level: lvl, level_xp: inLevel, level_need: need, title: titleAt(lvl), next_title: next <= 91 ? { level: next, title: titleAt(next) } : null };
}
function stats(courseId = null) {
  const xpOn = (d) => db.lessons.filter((l) => new Date(l.at * 1000).toLocaleDateString("sv-SE") === d).reduce((a, l) => a + l.xp, 0);
  const week = [6, 5, 4, 3, 2, 1, 0].map((o) => ({ day: day(o), xp: xpOn(day(o)) }));
  return {
    streak: streak(),
    xp_today: week[6].xp,
    goal: db.goal,
    tour: db.tour ?? 0,
    total_xp: db.lessons.reduce((a, l) => a + l.xp, 0),
    lessons: db.lessons.filter((l) => l.main !== false).length,
    due: visible().filter((x) => x.box > 0 && x.due_at <= now()).length,
    week,
    active_days: [...new Set(db.lessons.map((l) => new Date(l.at * 1000).toLocaleDateString("sv-SE")))],
    ...courseLevel(courseId),
    best_streak: Math.max(streak(), q.has("empty") ? 0 : 4),
    freezes: db.freezes,
    frozen_days: q.has("empty") ? [] : [day(3)],
    accuracy: Math.round((100 * db.lessons.reduce((a, l) => a + (l.correct ?? 0), 0)) / Math.max(1, db.lessons.reduce((a, l) => a + (l.total ?? 0), 0))),
    notice: null,
  };
}
const shuffle = (a) => [...a].sort(() => Math.random() - 0.5);

// ---------- Strukturaufgaben wie im Kern (core/src/learn.rs, api.rs) ----------
function clozeParts(prompt) {
  const gaps = [];
  const text = prompt.replace(/\[([^\]]*)\]/g, (_, g) => (gaps.push(g.trim()), "___"));
  return [text, gaps];
}
function summarize(x) {
  if (x.kind === "sort") x.answer = x.groups.map((g) => `${g.name}: ${g.items.join(", ")}`).join(" · ");
  if (x.kind === "order") x.answer = x.options.join(" → ");
  if (x.kind === "cloze") x.answer = clozeParts(x.prompt)[1].join(" · ");
  if (x.kind === "label") x.answer = x.spots.map((s, i) => `${i + 1} ${s.label}`).join(" · ");
  return x;
}
function toExercise(x) {
  let { prompt, options } = x;
  if (x.kind === "sort") options = [...x.groups.flatMap((g) => g.items), ...options];
  if (x.kind === "cloze") [prompt, options] = [clozeParts(prompt)[0], [...clozeParts(prompt)[1], ...options]];
  if (x.kind === "label") options = [...x.spots.map((s) => s.label), ...options];
  if (x.kind !== "true_false") {
    const solved = options.join("|");
    do options = shuffle(options);
    while (x.kind === "order" && options.join("|") === solved);
  }
  return {
    id: x.id,
    kind: x.kind,
    prompt,
    options,
    pairs: [],
    groups: x.groups.map((g) => g.name),
    spots: x.spots.map((s) => [s.x, s.y, s.w, s.h]),
    image: x.kind === "label" ? db.figures.find((f) => f.id === x.figure_id)?.image ?? null : null,
    // Beispiel für übernommene Aufgaben: die erste Frage stammt aus einer Altklausur, die zweite aus den Folien
    origin: { 1: "klausur", 2: "folie" }[x.id] ?? null,
  };
}
const passed = (m, n) => m === 0 || (m === 1 && n >= 6);
function grade(x, given) {
  let parsed;
  try {
    parsed = JSON.parse(given);
  } catch {
    parsed = null;
  }
  if (x.kind === "sort") {
    const placed = new Map(Object.entries(parsed ?? {}).flatMap(([g, items]) => items.map((i) => [norm(i), norm(g)])));
    const wrong = x.groups.flatMap((g) => g.items.filter((i) => placed.get(norm(i)) !== norm(g.name))).length + x.options.filter((o) => placed.has(norm(o))).length;
    return { correct: passed(wrong, x.groups.flatMap((g) => g.items).length + x.options.length), solution: x.groups };
  }
  const want = x.kind === "order" ? x.options : x.kind === "cloze" ? clozeParts(x.prompt)[1] : x.spots.map((s) => s.label);
  const got = Array.isArray(parsed) ? parsed : [];
  return { correct: passed(want.filter((w, i) => norm(got[i] ?? "") !== norm(w)).length, want.length), solution: want };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function streamText(text, ch) {
  let out = "";
  for (const w of text.split(/(\s+)/)) {
    out += w;
    ch.onmessage?.(w);
    await wait(18);
  }
  return out;
}

const EXPLAIN = `## Worum geht's?
Die **Nachfrage** beschreibt, wie viel Käufer von einem Gut haben wollen. Sie hängt vor allem vom **Preis** ab.

## So funktioniert es
Steigt der Preis, kaufen viele Menschen weniger. Das ist das **Gesetz der Nachfrage**.

Die **Angebotskurve** zeigt das Gegenstück: Bei höheren Preisen bieten Verkäufer mehr an.

## Typische Denkfehler
- Eine Preisänderung **verschiebt** die Kurve nicht, sie führt zu einer Bewegung entlang der Kurve.
- „Nachfrage“ und „nachgefragte Menge“ sind nicht dasselbe.

## Beispiel
Wird Kaffee teurer, trinken manche lieber Tee. Die nachgefragte Menge Kaffee sinkt.

> **Merke:** Preis hoch, nachgefragte Menge runter.`;

let mockBattle = null;
const handlers = {
  ai_status: () => ({ ...ai }),
  ai_tiers: () => TIERS,
  ai_retry: () => (ai.state === "ready" || ai.state === "downloading" ? null : download()),
  ai_set_tier: ({ tier }) => {
    const t = TIERS.find((x) => x.id === tier);
    ai = { ...ai, tier, label: t.label, total: t.size, size: t.size };
    fire("ai-status", { ...ai });
  },
  courses: () =>
    db.courses.map((c) => {
      const us = db.units.filter((u) => u.course_id === c.id);
      const picked = courseMembers.get(c.id)?.size ?? 0;
      const wrong = visible().filter((x) => x.wrong && us.some((u) => u.id === x.unit_id)).length;
      const exam = visible().filter((x) => us.some((u) => u.id === x.unit_id && (u.exam?.length || x.marked))).length;
      return {
        ...c,
        mine: true,
        owner: user?.name || "Ich",
        shared: !!c.shared || picked > 0,
        share_all: !!c.shared,
        members: picked,
        members_invite: !!c.members_invite,
        can_invite: true,
        wrong,
        exam,
        exam_focus: c.exam_focus ?? "",
        exam_hints: c.exam_hints ?? [],
        units: us.length,
        ready: us.filter((u) => u.status !== "pending").length,
        documents: db.documents
          .filter((d) => d.course_id === c.id)
          .sort((a, b) => firstIdx(a) - firstIdx(b))
          .map((d) => ({ id: d.id, name: d.name, kind: d.kind ?? "skript", reading: d.reading ?? 0, tasks: d.tasks ?? 0, adopted: d.adopted ?? 0, unmatched: d.unmatched ?? 0, failed: 0 })),
      };
    }),
  create_course: ({ name, examDate }) => {
    const id = db.nextId++;
    db.courses.push({ id, name, exam_date: examDate, created_at: now(), owner_id: 1, shared: false });
    return id;
  },
  update_course: ({ id, name, examDate, share, members: picked, membersInvite, examFocus }) => {
    const c = db.courses.find((x) => x.id === id);
    if (examFocus != null) c.exam_focus = examFocus;
    Object.assign(c, { name, exam_date: examDate }, share ? { shared: share === "all" } : {}, membersInvite == null ? {} : { members_invite: membersInvite });
    if (share === "none") courseMembers.delete(id);
    if (share === "some" && picked) courseMembers.set(id, new Set(picked));
  },
  share_people: ({ courseId }) => members.filter((m) => !m.me).map((m) => ({ id: m.id, name: m.name, member: !!courseMembers.get(courseId)?.has(m.id) })),
  invite_to_course: ({ courseId, userIds }) => courseMembers.set(courseId, new Set([...(courseMembers.get(courseId) ?? []), ...userIds])),
  delete_course: ({ id }) => {
    db.courses = db.courses.filter((c) => c.id !== id);
    db.units = db.units.filter((u) => u.course_id !== id);
  },
  import_document: ({ courseId, name, pages, figures = [], kind = "skript" }) => {
    const text = pages.filter((p) => p.trim());
    if (!text.length) throw "In diesem PDF wurde kein Text gefunden. Ist es eingescannt?";
    const docId = db.nextId++;
    // Übung/Altklausur: keine Einheiten; „die KI“ liest die Aufgaben nach 2 s
    if (kind !== "skript") {
      const d = { id: docId, course_id: courseId, name, kind, reading: 1 };
      db.documents.push(d);
      setTimeout(() => (Object.assign(d, { reading: 0, tasks: 7, adopted: 5, unmatched: 1 }), fire("course-updated", courseId)), 2000);
      return { units: 0, figures: 0, skipped: 0 };
    }
    db.documents.push({ id: docId, course_id: courseId, name });
    const n = Math.max(1, Math.round(text.join("").length / 5000));
    let idx = db.units.filter((u) => u.course_id === courseId).length;
    for (let i = 0; i < n; i++) db.units.push({ id: db.nextId++, course_id: courseId, document_id: docId, idx: idx++, page_from: i * 5 + 1, page_to: i * 5 + 5, title: `Seiten ${i * 5 + 1}-${i * 5 + 5}`, summary: "", status: "pending", q_state: 0 });
    // Im Mock werden neue Einheiten gleich „fertig“, damit man die Grafik-Aufgaben direkt ausprobieren kann.
    db.units.filter((u) => u.document_id === docId).forEach((u) => Object.assign(u, { status: "ready", title: u.title.replace("Seiten", "Abschnitt, Seiten") }));
    return { units: n, figures: storeFigures(docId, figures), skipped: 0 };
  },
  // Im Mock einfach: alle Einheiten des PDFs neu, als „geändert“ gezählt
  replace_document: ({ documentId, name, pages, figures = [] }) => {
    if (!pages.some((p) => p.trim())) throw "In diesem PDF wurde kein Text gefunden. Ist es eingescannt?";
    const d = db.documents.find((x) => x.id === documentId);
    d.name = name;
    db.figures = db.figures.filter((f) => db.units.find((u) => u.id === f.unit_id)?.document_id !== documentId || f.page == null);
    const changed = db.units.filter((u) => u.document_id === documentId).length;
    return { units: 0, same: 0, changed, removed: 0, figures: storeFigures(documentId, figures), skipped: 0 };
  },
  reorder_documents: ({ courseId, documentIds }) => {
    const rank = (u) => (documentIds.includes(u.document_id) ? documentIds.indexOf(u.document_id) : 1e9);
    db.units
      .filter((u) => u.course_id === courseId)
      .sort((a, b) => rank(a) - rank(b) || a.idx - b.idx)
      .forEach((u, i) => (u.idx = i));
  },
  delete_document: ({ documentId }) => {
    const gone = new Set(db.units.filter((u) => u.document_id === documentId).map((u) => u.id));
    db.questions = db.questions.filter((x) => !gone.has(x.unit_id));
    db.units = db.units.filter((u) => !gone.has(u.id));
    db.documents = db.documents.filter((d) => d.id !== documentId);
  },
  figure: ({ figureId }) => db.figures.find((f) => f.id === figureId) ?? null,
  unit_figures: ({ unitId }) => db.figures.filter((f) => f.unit_id === unitId),
  course_path: ({ courseId }) =>
    db.units
      .filter((u) => u.course_id === courseId)
      .sort((a, b) => a.idx - b.idx)
      .map((u) => {
        const qs = visible().filter((x) => x.unit_id === u.id);
        return {
          ...u,
          document: db.documents.find((d) => d.id === u.document_id).name,
          questions: qs.length,
          mastery: qs.length ? qs.reduce((a, x) => a + x.box, 0) / qs.length : 0,
          due: qs.filter((x) => x.box > 0 && x.due_at <= now()).length,
          lessons: db.lessons.filter((l) => l.unit_id === u.id).length,
          exam: !!u.exam?.length,
        };
      }),
  unit: ({ unitId }) => {
    const u = db.units.find((x) => x.id === unitId);
    const text = `${u.title}\n${u.summary}\n\nAuf diesen Folien steht der ausführliche Stoff zum Thema, so wie er im Skript steht.\nHier kannst du nachlesen, was die KI zusammengefasst hat.\n\nWas versteht man unter dem Gleichgewichtspreis?\nDer Preis, bei dem angebotene und nachgefragte Menge gleich sind.`;
    return { ...u, text, orga: u.orga ?? 0, exam: u.exam ?? [], document: db.documents.find((d) => d.id === u.document_id).name, explanation: u.explanation ?? null, terms: db.terms.filter((t) => t.unit_id === unitId).map((t) => ({ ...t, unit_title: u.title })) };
  },
  // Wie im Kern: je Folie eine Notiz oder null (verworfen); beim ersten Mal „schreibt“ die KI 1,5 s
  slide_notes: async ({ unitId }) => {
    const u = db.units.find((x) => x.id === unitId);
    if (!u.slides) {
      await new Promise((r) => setTimeout(r, 1500));
      u.slides = [{ about: u.title, key: u.summary || "Das Wichtigste dieser Einheit auf einen Blick." }, null, { about: "Gleichgewichtspreis", key: "Beim Gleichgewichtspreis sind angebotene und nachgefragte Menge gleich." }];
    }
    return u.slides;
  },
  search_terms: ({ query }) => db.terms.filter((t) => (t.term + t.definition).toLowerCase().includes(query.toLowerCase())).map((t) => ({ ...t, unit_title: db.units.find((u) => u.id === t.unit_id).title })),
  explain: async ({ unitId, onToken }) => {
    const u = db.units.find((x) => x.id === unitId);
    if (u.explanation) return u.explanation;
    u.explanation = await streamText(EXPLAIN, onToken);
    return u.explanation;
  },
  ask: ({ onToken }) => streamText("Gute Frage! Bei einem **höheren Preis** lohnt sich der Kauf für weniger Menschen. Deshalb sinkt die nachgefragte Menge, solange alles andere gleich bleibt.", onToken),
  start_lesson: ({ unitId, wrongCourse, examCourse }) => {
    if (examCourse != null) {
      const pool = visible().filter((x) => {
        const u = db.units.find((v) => v.id === x.unit_id);
        return u?.course_id === examCourse && (u.exam?.length || x.marked);
      });
      return { ready: true, failed: false, exercises: shuffle(pool).slice(0, 12).map(toExercise) };
    }
    const inCourse = (x) => db.units.find((u) => u.id === x.unit_id)?.course_id === wrongCourse;
    const pool = wrongCourse != null ? visible().filter((x) => x.wrong && inCourse(x)) : unitId == null ? visible().filter((x) => x.box > 0 && x.due_at <= now()) : visible().filter((x) => x.unit_id === unitId);
    if (wrongCourse != null) return { ready: true, failed: false, exercises: shuffle(pool).slice(0, 12).map(toExercise) };
    if (!pool.length && unitId != null) return { ready: false, failed: false, exercises: [] };
    if (db.units.find((u) => u.id === unitId)?.tour) {
      // App-Tour: feste Reihenfolge, zum Schluss Begriffe zuordnen
      const t = db.terms.filter((x) => x.unit_id === unitId);
      const match = { id: null, kind: "match", prompt: "Ordne die Begriffe zu", options: [], pairs: t.map((x) => [x.term, x.definition]), groups: [], spots: [], image: null };
      return { ready: true, failed: false, exercises: [...pool.map(toExercise), ...(t.length >= 3 ? [match] : [])] };
    }
    const ex = shuffle(pool).slice(0, 8).map(toExercise);
    const terms = shuffle(db.terms.filter((t) => (unitId == null ? pool.some((p) => p.unit_id === t.unit_id) : t.unit_id === unitId))).slice(0, 4);
    if (terms.length >= 3) ex.splice(Math.min(3, ex.length), 0, { id: null, kind: "match", prompt: "Ordne die Begriffe zu", options: [], pairs: terms.map((t) => [t.term, t.definition]), groups: [], spots: [], image: null });
    return { ready: true, failed: false, exercises: ex };
  },
  answer: ({ questionId, given, retry }) => {
    const x = db.questions.find((y) => y.id === questionId);
    const { correct, solution = null } = ["sort", "order", "cloze", "label"].includes(x.kind) ? grade(x, given) : { correct: norm(given) === norm(x.answer) };
    if (!retry) {
      x.wrong = !correct;
      // wie im Kern: richtig, aber noch nicht fällig → Box und Termin bleiben
      if (!(correct && x.box > 0 && x.due_at > now())) {
        x.box = correct ? Math.min(5, x.box + 1) : 1;
        x.due_at = now() + [0, 1, 3, 7, 14, 30][x.box] * DAY;
      }
      db.answered = (db.answered || []).filter((a) => a.id !== questionId).concat({ id: questionId, correct });
    }
    return { correct, expected: x.answer, why: x.why, solution };
  },
  // Battle: „Mia“ nimmt nach 2 s an und beantwortet alle 4 s eine Aufgabe (jede zweite richtig).
  battle_lobby: () => ({ open: [{ id: 99, name: "Jonas", course: null }], active: null }),
  battle_create: () => ((mockBattle = { t0: Date.now(), ex: shuffle(visible()).slice(0, 6), mine: [], gaveUp: false }), 1),
  battle_join: () => ((mockBattle = { t0: Date.now() - 2000, ex: shuffle(visible()).slice(0, 6), mine: [], gaveUp: false }), 1),
  battle: ({ exercises }) => {
    const b = mockBattle;
    const start = b.t0 + 5000; // 2 s warten + 3 s Countdown
    const t = Date.now();
    const rounds = b.ex.length;
    const theirN = Math.max(0, Math.min(rounds, Math.floor((t - start) / 4000)));
    const them = { name: LONG ? "Maximiliane-Alexandra Hohenstein-Wittelsbach" : "Mia", course: null, answered: theirN, correct: Math.ceil(theirN / 2), ms: theirN * 4000, gave_up: false };
    const me = { name: "Ich", course: db.courses[0]?.name, answered: b.mine.length, correct: b.mine.filter((m) => m.ok).length, ms: b.mine.at(-1)?.ms ?? 0, gave_up: b.gaveUp };
    const done = b.gaveUp || (me.answered === rounds && theirN === rounds);
    const state = t < b.t0 + 2000 ? "waiting" : done ? "done" : t < start ? "countdown" : "running";
    const time = (s) => (s.answered === rounds ? s.ms : Infinity);
    const result = !done ? null : b.gaveUp ? -1 : Math.sign(me.correct - them.correct || time(them) - time(me));
    const xp = result == null ? null : 2 * me.correct + (result > 0 ? 10 : 0);
    return { state, starts_in: Math.max(0, start - t), rounds, me, them: state === "waiting" ? null : them, result, xp, exercises: exercises && state === "running" ? b.ex.map(toExercise) : [] };
  },
  battle_answer: ({ idx, given }) => {
    const r = handlers.answer({ questionId: mockBattle.ex[idx].id, given, retry: true });
    mockBattle.mine.push({ ok: r.correct, ms: Date.now() - mockBattle.t0 - 5000 });
    return r;
  },
  battle_leave: ({ giveUp }) => (giveUp ? (mockBattle.gaveUp = true) : true),
  leaderboard: () => [
    { name: "Jonas", me: false, xp: 412, battles: 2, wins: 0 },
    { name: "Mia", me: false, xp: 286, battles: 5, wins: 4 },
    { name: "Ich", me: true, xp: 190, battles: 4, wins: 2 },
    { name: "Lea", me: false, xp: 75, battles: 0, wins: 0 },
  ],
  stats: ({ courseId = null } = {}) => stats(courseId),
  // Wie im Kern: richtig/gesamt aus den Erstantworten (verbraucht), Zuordnen-Runde vom Client. Mock: alles im Hauptkurs.
  finish_lesson: ({ unitId, bestRun = 0, courseId = null, matched = null, partial = false }) => {
    const answered = db.answered || [];
    db.answered = [];
    const course = db.units.find((u) => u.id === unitId)?.course_id ?? courseId ?? db.units.find((u) => u.id === db.questions.find((x) => x.id === answered[0]?.id)?.unit_id)?.course_id ?? null;
    const correct = answered.filter((a) => a.correct).length + (matched === true ? 1 : 0);
    const total = answered.length + (matched == null ? 0 : 1);
    const before = [...db.lessons].reverse().find((l) => unitId != null && l.unit_id === unitId && l.total && l.main !== false);
    const was = stats(course);
    const xp = !total ? 0 : 2 * correct + (partial ? 0 : 5 + (correct >= total ? 5 : 0));
    if (total) db.lessons.push({ unit_id: unitId, course_id: course, xp, correct, total, at: now(), main: !partial });
    const s = stats(course);
    if (partial || !total) return { xp, correct, total, stats: s, level_up: s.level > was.level, badges: [], before: null, next: null, cheer: "" };
    // Mock: „Im Fluss“ schon ab 3 in Folge, damit man die Erfolgs-Chips sieht
    const won = BADGES.filter(
      (b) => course != null && !b.global && !db.badges[badgeKey(b, course)] && ((b.id === "perfect" && total >= 5 && correct >= total) || (b.id === "run10" && bestRun >= 3) || (LONG && ["perfect", "level10"].includes(b.id))),
    );
    won.forEach((b) => (db.badges[badgeKey(b, course)] = now()));
    const fresh = won.map((b) => badgeOut(b, course));
    const next = course == null ? null : db.units.find((u) => u.status === "ready" && !u.tour && u.id !== unitId && !db.lessons.some((l) => l.unit_id === u.id));
    const acc = Math.round((100 * correct) / Math.max(1, total));
    const level_up = s.level > was.level;
    const cheer = LONG
      ? `Besser als beim letzten Mal in „${db.units.find((u) => u.id === unitId)?.title ?? "Wiederholung"}“. Das ist echter Fortschritt.`
      : level_up
      ? `Level ${s.level} erreicht: ${s.title}. Stark!`
      : fresh.length
        ? `Neuer Erfolg: ${fresh[0].title}. Verdient!`
        : before && acc > Math.round((100 * before.correct) / before.total)
          ? `Besser als beim letzten Mal in „${db.units.find((u) => u.id === unitId)?.title}“. Das ist echter Fortschritt.`
          : total > 0 && correct >= total
            ? "Fehlerfrei. Das sitzt!"
            : acc < 50
              ? "Drangeblieben, obwohl es schwer war. Genau so lernt man."
              : "Lektion geschafft. Gut gemacht!";
    return { xp, correct, total, stats: s, level_up, badges: fresh, before: before ? { correct: before.correct, total: before.total } : null, next: next ? { unit_id: next.id, title: next.title, why: "Als Nächstes im Lernpfad" } : null, cheer };
  },
  badges: ({ courseId = null } = {}) => BADGES.filter((b) => b.global || courseId != null).map((b) => badgeOut(b, courseId)),
  set_goal: ({ xp }) => (db.goal = xp),
  set_tour: ({ version }) => (db.tour = Math.max(db.tour ?? 0, version)),
  // Nur die App-Tour: unsichtbare Einheit (kein Kurs, also nicht im Pfad, in Falsche oder Wiederholen) mit ihren Fragen
  demo_tour: ({ questions, terms }) => {
    const unit = { id: db.nextId++, course_id: null, document_id: null, idx: 99, page_from: 1, page_to: 1, title: "So funktioniert Lernpfad", summary: "", status: "ready", q_state: 2, tour: true };
    db.units.push(unit);
    for (const { figure, ...x } of questions) handlers.create_question({ unitId: unit.id, ...x, ...(figure === "chart" ? { figureId: 2, spots: CURVE_SPOTS } : {}) });
    db.terms.push(...terms.map(([term, definition]) => ({ id: db.nextId++, unit_id: unit.id, term, definition })));
    return unit.id;
  },
  retry_questions: () => null,
  unit_questions: ({ unitId }) => db.questions.filter((x) => x.unit_id === unitId).map(full),
  question: ({ questionId }) => full(db.questions.find((x) => x.id === questionId)),
  create_question: ({ unitId, kind, ...rest }) => {
    const x = { id: db.nextId++, unit_id: unitId, kind, prompt: "", options: [], answer: "", why: "", groups: [], spots: [], figure_id: null, box: 0, due_at: 0, hidden: false };
    db.questions.push(x);
    try {
      return handlers.update_question({ questionId: x.id, ...rest });
    } catch (e) {
      db.questions = db.questions.filter((y) => y !== x);
      throw e;
    }
  },
  update_question: ({ questionId, prompt, options = [], answer = "", why = "", groups = [], spots = [], figureId, image }) => {
    const x = db.questions.find((y) => y.id === questionId);
    if (prompt.trim().length < 8) throw "So geht die Aufgabe nicht: Sie braucht mindestens 8 Zeichen.";
    if (["sort", "order", "cloze", "label"].includes(x.kind)) {
      if (x.kind === "sort" && groups.filter((g) => g.items.length).length < 2) throw "So geht die Aufgabe nicht: Zuordnen braucht 2 bis 4 Felder.";
      if (x.kind === "order" && options.length < 3) throw "So geht die Aufgabe nicht: Eine Reihenfolge braucht 3 bis 7 Schritte.";
      if (x.kind === "cloze" && !clozeParts(prompt)[1].length) throw "So geht die Aufgabe nicht: Markiere 1 bis 5 Lücken mit [eckigen Klammern].";
      if (x.kind === "label") {
        if (!spots.length || spots.some((s) => !s.label)) throw "So geht die Aufgabe nicht: Setze Stellen ins Bild und beschrifte jede.";
        if (image) db.figures.push({ id: (figureId = db.nextId++), unit_id: x.unit_id, page: null, image });
        x.figure_id = figureId ?? x.figure_id;
      }
      Object.assign(x, { prompt: prompt.trim(), options, why: why.trim(), groups: groups.filter((g) => g.items.length), spots });
      return full(summarize(x));
    }
    if (x.kind === "true_false") options = ["Richtig", "Falsch"];
    if (!options.some((o) => norm(o) === norm(answer))) throw "So geht die Frage nicht: Die richtige Antwort muss unter den Optionen stehen.";
    Object.assign(x, { prompt: prompt.trim(), options, answer: options.find((o) => norm(o) === norm(answer)), why: why.trim() });
    return full(x);
  },
  // Wie api::sheet. ?dense vervielfacht den Stoff, um den Satz über mehrere Seiten zu prüfen.
  sheet: ({ courseId }) => {
    const weak = (x) => (WRONG.has(x.id) ? 1 : x.box === 0 ? 0.7 : x.box <= 2 ? 0.4 : 0.1);
    const base = db.units
      .filter((u) => u.course_id === courseId && u.status === "ready")
      .sort((a, b) => a.idx - b.idx)
      .flatMap((u) => {
        const qs = db.questions.filter((x) => x.unit_id === u.id);
        const seen = qs.filter((x) => !x.hidden);
        if (qs.length && !seen.length) return [];
        return [
          {
            id: u.id,
            title: u.title,
            core: !!u.exam?.length || seen.some((x) => x.marked),
            weak: seen.length ? seen.reduce((t, x) => t + weak(x), 0) / seen.length : 0.7,
            points: sheetMine.get(u.id) ?? sheetParts.get(u.id) ?? null,
            mine: sheetMine.has(u.id),
            terms: db.terms.filter((t) => t.unit_id === u.id).map(({ term, definition }) => ({ term, definition })),
            questions: seen
              .filter((x) => ["order", "sort", "label"].includes(x.kind) || WRONG.has(x.id))
              .map((x) => ({ ...x, image: x.kind === "label" ? (db.figures.find((f) => f.id === x.figure_id)?.image ?? null) : null, wrong: WRONG.has(x.id) })),
          },
        ];
      });
    const units = q.has("dense") ? [1, 2, 3, 4, 5, 6].flatMap((n) => base.map((u) => ({ ...u, id: u.id * 100 + n, title: n > 1 ? `${u.title} ${n}` : u.title }))) : base;
    return { units, pending: db.units.filter((u) => u.course_id === courseId && u.status === "pending").length };
  },
  // Wie api::sheet_part: wish = eigene Fassung, reset = sie löschen
  sheet_part: async ({ unitId, wish, reset }) => {
    const id = unitId > 99 ? Math.floor(unitId / 100) : unitId;
    if (reset) sheetMine.delete(id);
    if (!wish && sheetParts.has(id)) return sheetParts.get(id);
    await new Promise((r) => setTimeout(r, 400));
    const terms = db.terms.filter((t) => t.unit_id === id);
    const p = {
      kern: terms[0] ? `${terms[0].term}: ${terms[0].definition}` : "",
      punkte: (wish ? terms.slice(1, 2) : terms.slice(1, 4)).map((t) => `${t.term}: ${t.definition}`),
      folge: id === 2 ? ["Preis zu hoch", "Angebotsüberschuss", "Verkäufer senken den Preis", "Gleichgewicht"] : [],
    };
    (wish ? sheetMine : sheetParts).set(id, p);
    return p;
  },
  // Wie api::sheet_command, nur mit Wortsuche statt KI: „ergänze X und entferne Y, fasse Z kürzer zusammen“
  sheet_command: async ({ text }) => {
    if (text.trim().length < 2 || text.trim().length > 300) throw "Schreib der KI in 2 bis 300 Zeichen, was sie ändern soll.";
    await new Promise((r) => setTimeout(r, 500));
    return text
      .split(/\s+und\s+|[,;]/)
      .map((part) => {
        const p = part.trim();
        const tun = /entfern|streich|lösch|remove|delete/i.test(p) ? "entfernen" : /fass|neu|kürzer|zusammen|rewrite|shorter/i.test(p) ? "neu" : "ergaenzen";
        const thema = p
          .replace(/^(bitte\s+)?(ergänze|ergänz|füge|add|entferne|streiche|lösche|remove|fasse|fass|rewrite)\s+/i, "")
          .replace(/^(das|die|den|der|the)\s+/i, "")
          .replace(/\s+(neu|kürzer|hinzu|weg|zusammen|shorter)(\s+(neu|zusammen))*$/i, "")
          .trim();
        return { tun, thema: tun === "neu" && !thema ? "alle" : thema, wunsch: tun === "neu" ? p : "" };
      })
      .filter((a) => a.thema);
  },
  // Wie api::sheet_topic: nur was im Kurs steht (hier: Titel, Zusammenfassung, Begriffe), sonst ohne KI „nicht gefunden“
  sheet_topic: async ({ courseId, topic }) => {
    const t = topic.trim();
    if (t.length < 2 || t.length > 80) throw "Gib ein Thema mit 2 bis 80 Zeichen ein.";
    const key = t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    const compact = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    const terms = db.terms.filter((x) => db.units.find((u) => u.id === x.unit_id)?.course_id === courseId && compact(`${x.term} ${x.definition}`).includes(key));
    const units = db.units.filter((u) => u.course_id === courseId && u.status === "ready" && compact(`${u.title} ${u.summary}`).includes(key));
    if (!terms.length && !units.length) return { found: false, points: null };
    await new Promise((r) => setTimeout(r, 600));
    return { found: true, points: { kern: units[0]?.summary ?? terms[0].definition, punkte: terms.slice(0, 3).map((x) => `${x.term}: ${x.definition}`), folge: [] } };
  },
  hide_question: ({ questionId, hidden }) => (db.questions.find((x) => x.id === questionId).hidden = hidden),
  mark_question: ({ questionId, marked }) => (db.questions.find((x) => x.id === questionId).marked = marked),
  include_orga: ({ unitId }) => {
    const u = db.units.find((x) => x.id === unitId);
    Object.assign(u, { orga: 0, status: "pending", title: `Seiten ${u.page_from}-${u.page_to}` });
    setTimeout(() => {
      Object.assign(u, { status: "ready", title: "Einführung und Überblick" });
      fire("course-updated", u.course_id);
    }, 1500);
  },
  leave_course: ({ courseId }) => {
    left.push(db.courses.find((c) => c.id === courseId));
    db.courses = db.courses.filter((c) => c.id !== courseId);
  },
  left_courses: () => left.map((c) => ({ id: c.id, name: c.name })),
  rejoin_course: ({ courseId }) => {
    db.courses.push(left.find((c) => c.id === courseId));
    left = left.filter((c) => c.id !== courseId);
  },
  // Fehler melden (core/src/report.rs): Regeln wie im Kern, die KI ist hier nachgestellt
  version: () => ({ version: "0.4.0-dev", repo: "Lupus7477/Lernplattform-LinusCreations", normal: ["kein zugriff", "eingescannt", "melde dich an", "passwort", "zu viele", "kein gueltiges pdf"] }),
  device_info: () => ({ version: "0.4.0-dev", build: "debug", os: "linux", arch: "x86_64", os_name: "Mock-Linux", cpu_threads: 8, ram_total_mb: 16000, ram_free_mb: 9000, ki: { ...ai, backend: "Vulkan", on_gpu: true }, db: { schema: 4, courses: db.courses.length } }),
  triage_error: ({ message }) => {
    if (/typeerror|unbekannter befehl|undefined/i.test(message)) return { code: true, hint: "", by: "regel" };
    if (/kein zugriff|eingescannt/i.test(message)) return { code: false, hint: "", by: "regel" };
    return { code: !/datei|pdf/i.test(message), hint: "Das sieht nach einem Fehler im Programm aus.", by: "ki" };
  },
  draft_issue: ({ kind, text, error, question, device }) => ({
    title: kind === "idea" ? "Wunsch: " + (text.split("\n")[0] || "Idee").slice(0, 60) : (text || error).split("\n")[0].slice(0, 70) || "Fehler",
    body: `## Beschreibung (KI)\n\n(Mock) ${text}\n\n## Originaltext\n\n\`\`\`text\n${text}\n\`\`\`\n${error ? `\n## Fehlermeldung\n\n\`\`\`text\n${error}\n\`\`\`\n` : ""}${question ? `\n## Frage\n\n\`\`\`text\n${question}\n\`\`\`\n` : ""}\n<details><summary>Gerät</summary>\n\n\`\`\`json\n${JSON.stringify(device, null, 2)}\n\`\`\`\n</details>\n`,
    label: kind === "idea" ? "enhancement" : "bug",
  }),
  report_issue: ({ device, auto, message }) => {
    if (!device) throw "Die Systemdaten des Geräts fehlen.";
    const known = auto && reported.has(message);
    if (auto) reported.add(message);
    return { number: 42, url: "https://github.com/Lupus7477/Lernplattform-LinusCreations/issues/42", known };
  },
  delete_account: ({ current }) => {
    if (current !== "richtig-gutes-passwort") throw "Das aktuelle Passwort stimmt nicht.";
    user = null;
  },
  delete_question: ({ questionId }) => (db.questions = db.questions.filter((x) => x.id !== questionId)),
  // Server-Modus (?server): Konto, Geräte, Mitglieder
  session: () => (SERVER ? { mode: "server", user, setup: false, report: true } : { mode: "local", user: null }),
  login: ({ name, password }) => {
    if (password !== "richtig-gutes-passwort") {
      if (++fails >= 4) throw { locked: 30, message: "Zu viele Versuche." };
      throw "Name oder Passwort stimmt nicht.";
    }
    user = { name, admin: true };
    return { ok: true };
  },
  logout: () => (user = null),
  sessions_list: () => sessions,
  session_revoke: ({ id }) => sessions.splice(sessions.findIndex((x) => x.id === id), 1),
  sessions_revoke_others: () => sessions.splice(0, sessions.length, ...sessions.filter((x) => x.current)),
  change_password: ({ current }) => {
    if (current !== "richtig-gutes-passwort") throw "Das aktuelle Passwort stimmt nicht.";
  },
  members: () => members,
  member_disable: ({ id, disabled }) => (members.find((m) => m.id === id).disabled = disabled),
  invite_create: ({ userId }) => ({ link: `${location.origin}/#/${userId ? "reset" : "join"}/c0ffee${Date.now().toString(16)}`, expires_at: now() + 7 * DAY }),
  connect_link: () => ({ link: `https://${location.host}/#pin=${"ab".repeat(32)}` }),
};
let fails = 0;
let left = [];
const reported = new Set();
function full(x) {
  return { id: x.id, unit_id: x.unit_id, kind: x.kind, prompt: x.prompt, options: x.options, answer: x.answer, why: x.why, groups: x.groups, spots: x.spots, figure_id: x.figure_id, hidden: x.hidden, marked: !!x.marked, mine: true, shared: !!db.courses[0]?.shared };
}
function storeFigures(documentId, figures) {
  let n = 0;
  for (const f of figures.slice(0, 30)) {
    const units = db.units.filter((u) => u.document_id === documentId);
    const u = units.find((x) => f.page >= x.page_from && f.page <= x.page_to) ?? units[0];
    if (!u) continue;
    const id = db.nextId++;
    db.figures.push({ id, unit_id: u.id, page: f.page, image: f.image });
    n++;
    if (f.spots.length >= 3) db.questions.push(summarize({ id: db.nextId++, unit_id: u.id, kind: "label", prompt: f.title ? `Beschrifte die Grafik „${f.title}“.` : "Beschrifte die Grafik.", options: [], answer: "", why: "", groups: [], spots: f.spots, figure_id: id, box: 0, due_at: 0, hidden: false }));
  }
  return n;
}

class Channel {
  onmessage = null;
}

// Erfolgsfragen wie im Kern, im Mock schon ab Box 2 (sonst gäbe es in den Beispieldaten keine)
{
  const plain = handlers.start_lesson;
  handlers.start_lesson = (a) => {
    const r = plain(a);
    if (!r.ready) return { ...r, boost: [], cheers: [] };
    const known = visible().filter((x) => x.box >= 2 && ["mc", "true_false", "fill_blank"].includes(x.kind) && !r.exercises.some((e) => e.id === x.id));
    return { ...r, boost: shuffle(known).slice(0, 3).map(toExercise), cheers: ["Siehst du, das sitzt!", "Na also, das kannst du.", "Genau, das hast du drauf."] };
  };
}

export const backend = {
  core: {
    Channel,
    // wie src-tauri/src/lib.rs: rpc(cmd, args) und rpc_stream(cmd, args, onToken)
    async invoke(_name, { cmd, args = {}, onToken } = {}) {
      await wait(60);
      if (!handlers[cmd]) throw `Unbekannter Befehl: ${cmd}`;
      return structuredClone((await handlers[cmd]({ ...args, onToken })) ?? null);
    },
  },
  // Lern-Erinnerung: wie tauri-plugin-notification (nur Ausgabe in der Konsole)
  notification: {
    isPermissionGranted: async () => true,
    requestPermission: async () => "granted",
    sendNotification: (n) => console.info("[Benachrichtigung]", n),
    cancel: async () => {},
    Schedule: { at: (date, repeating = false, allowWhileIdle = false) => ({ at: { date, repeating, allowWhileIdle } }) },
  },
  event: {
    async listen(ev, fn) {
      (listeners[ev] ||= []).push(fn);
      return () => (listeners[ev] = listeners[ev].filter((f) => f !== fn));
    },
  },
};
