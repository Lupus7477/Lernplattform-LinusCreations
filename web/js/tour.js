// App-Tour: beim ersten Start (pro Konto: set_tour, stats.tour) und jederzeit im Profil.
// Läuft in der echten App mit den Beispieldaten aus dev/mock-tauri.js (?demo=<gesehene Version>): erst eine Lektion zum
// Ausprobieren, dann ein Rundgang mit Hervorhebungen und Tipp-Fragen auf den echten Bildschirmen. Die eigenen Daten bleiben unberührt.
// Neue Funktion → Eintrag mit höherem `since` anhängen (Ziel per data-tour="…" in der Ansicht markieren, Beispieldaten im Mock).
// Wer die Tour kennt, bekommt beim nächsten Start nur das Neue.
import { call } from "./api.js";
import { h, icon, openSheet, popLayer, pushLayer, reduceMotion } from "./ui.js";
import { state } from "./state.js";

/** Teil 1: Fragen über die App, jeder Aufgabentyp einmal. `why` erklärt nach der Antwort. */
const QUESTIONS = [
  {
    since: 1,
    kind: "mc",
    prompt: "Was lädst du hoch, damit dir die KI Fragen im Stil deiner Prüfung stellt?",
    options: ["Eine Altklausur", "Ein Foto vom Hörsaal", "Deinen Stundenplan", "Eine Einkaufsliste"],
    answer: "Eine Altklausur",
    why: "Unter „Hinzufügen“ wählst du Skript, Übung oder Altklausur. Aufgaben aus Übungen und Altklausuren übernimmt die App und stellt dir ähnliche Fragen.",
  },
  {
    since: 1,
    kind: "true_false",
    prompt: "Bevor du Fragen bekommst, musst du alle Folien durchgehen.",
    answer: "Falsch",
    why: "„Folien durchgehen“ ist freiwillig: Folie für Folie mit einer Notiz, worum es geht und was wichtig ist. Du kannst auch direkt mit den Fragen starten.",
  },
  {
    since: 1,
    kind: "cloze",
    prompt: "Deinen Zettel für die Klausur baut dir das [Hilfsblatt]. Was du falsch beantwortest, übst du gezielt unter [Falsche wiederholen].",
    options: ["Lernkarte"],
    why: "Das Hilfsblatt fasst den Stoff deiner Prüfungsthemen auf druckbaren Seiten zusammen. Falsche Antworten sammelt die App, bis sie sitzen.",
  },
  {
    since: 1,
    kind: "order",
    prompt: "In welcher Reihenfolge läuft das Lernen ab?",
    options: ["Skript hochladen", "Die KI teilt es in Einheiten", "Eine Lektion üben", "Fällige Fragen wiederholen"],
    why: "Nach dem Hochladen liest die KI dein Skript und schreibt Fragen. Gelerntes kommt zur Wiederholung zurück, kurz bevor du es vergessen würdest.",
  },
  {
    since: 1,
    kind: "sort",
    prompt: "Wo findest du was?",
    groups: [
      { name: "Lernen", items: ["Lernpfad", "Folien durchgehen"] },
      { name: "Wiederholen", items: ["Falsche wiederholen", "Für die Klausur"] },
    ],
    why: "Unter „Lernen“ gehst du Einheit für Einheit voran. Unter „Wiederholen“ holst du Fälliges, Falsches und für die Klausur Gemerktes nach.",
  },
  {
    since: 1,
    kind: "label",
    figure: "chart", // Beispielgrafik des Mocks
    prompt: "Aus Grafiken in deinen Folien werden solche Aufgaben. Beschrifte das Diagramm.",
    why: "Begriffe ziehst oder tippst du an ihre Stelle. Mit der Lupe oben zoomst du in die Grafik.",
  },
];

/** Zum Schluss der Lektion: Begriffe zuordnen (ab 3 Begriffen). */
const TERMS = [
  { since: 1, term: "Lernkarte", def: "Zusammenfassung einer Einheit mit allen Begriffen" },
  { since: 1, term: "Prüfungstraining", def: "Fragen zu deinen Prüfungsthemen und Altklausuren" },
  { since: 1, term: "Flamme", def: "Deine Lerntage in Folge" },
  { since: 1, term: "Warum?", def: "Die KI erklärt dir eine Antwort, die nicht gepasst hat" },
];

/**
 * Teil 2: Rundgang. `target`: data-tour-Anker (mehrere → ein gemeinsamer Rahmen) oder ein Selektor.
 * `ask`: Tipp-Frage auf dem echten Bildschirm, `text` erklärt danach. `open`: vorher öffnen, `when`: nur wenn es das gibt.
 */
const STEPS = [
  {
    since: 1,
    route: "#/add",
    target: "kinds",
    title: "Hochladen",
    ask: "Wo stellst du ein, dass du eine Altklausur hochlädst? Tippe darauf.",
    text: "Hier wählst du Skript, Übung oder Altklausur. Aufgaben aus Übungen und Altklausuren übernimmt die App, Altklausuren kommen auch ins Prüfungstraining.",
  },
  { since: 1, route: "#/add", target: "drop", title: "PDF ablegen", text: "Zieh die PDF hierher oder tippe zum Auswählen. Die KI liest sie, teilt sie in Einheiten und schreibt Fragen, offline auf deinem Gerät." },
  {
    since: 1,
    route: "#/learn",
    target: "next-unit",
    title: "Dein Lernpfad",
    ask: "Mit welcher Einheit geht es weiter? Tippe darauf.",
    text: "Der Pfad führt dich Einheit für Einheit durchs Skript. „Start“ zeigt, wo du weitermachst, der Ring füllt sich, je sicherer du bist.",
  },
  {
    since: 1,
    route: "#/learn",
    open: async () => (await find("next-unit"))?.[0].querySelector("button").click(),
    target: ".sheet-foot",
    title: "Eine Einheit",
    text: "„Lektion starten“ heißt Fragen üben. „Folien durchgehen“ zeigt dir vorher jede Folie mit einer Notiz. Die Lernkarte fasst die Einheit mit allen Begriffen zusammen.",
  },
  {
    since: 1,
    route: "#/learn",
    target: "course",
    title: "Deine Prüfung",
    text: "Mit dem Prüfungsdatum plant die App, wie viel du pro Tag schaffen solltest. „Prüfungsthemen üben“ ist dein Prüfungstraining, das Hilfsblatt dein Zettel für die Klausur.",
  },
  {
    since: 1,
    route: "#/sheet/1",
    target: "sheet",
    title: "Hilfsblatt",
    text: "Was du zuletzt falsch hattest und noch nicht geübt hast, aus deinen Prüfungsschwerpunkten. Zum Drucken oder als PDF.",
  },
  { since: 1, route: "#/review", target: "due", title: "Wiederholen", text: "Gelernte Fragen kommen zurück, kurz bevor du sie vergessen würdest. Hier startest du die fälligen." },
  {
    since: 1,
    route: "#/review",
    target: ["wrong", "klausur"],
    title: "Gezielt üben",
    text: "Was du falsch beantwortet hast, übst du hier, bis es sitzt. Unter „Für die Klausur“ stehen gemerkte Fragen und deine Prüfungsthemen.",
  },
  { since: 1, route: "#/learn", target: "streak", title: "Dranbleiben", text: "Die Flamme zählt deine Lerntage in Folge, der Ring dein Tagesziel in XP." },
  {
    since: 1,
    route: "#/profile",
    target: "level",
    title: "Level und Erfolge",
    text: "Jeder Kurs hat eigene Level mit Titeln, darunter sammelst du Erfolge. Im Profil stellst du auch Tagesziel und Erinnerung ein.",
  },
  {
    since: 1,
    route: "#/profile",
    target: "about",
    title: "Fehler melden und diese Tour",
    text: "Klappt etwas nicht oder hast du eine Idee? Hier meldest du es. Und hier startest du diese Tour jederzeit wieder.",
  },
  {
    since: 1,
    route: "#/battle",
    target: "battle",
    when: () => state.session?.mode === "server",
    title: "Battle",
    text: "Fordere andere auf deinem Server heraus: an jeder Stelle dieselbe Aufgabenart, mehr Richtige gewinnt.",
  },
];

export const TOUR_VERSION = Math.max(...[...QUESTIONS, ...TERMS, ...STEPS].map((x) => x.since));
const fresh = (list, seen) => list.filter((x) => x.since > seen);
console.assert(fresh([{ since: 1 }, { since: 2 }], 1).length === 1 && !fresh(STEPS, TOUR_VERSION).length, "Tour: nur Neues");

/** null = echte App, sonst die Version, die das Konto schon kennt (0 = alles zeigen). */
export const DEMO = (() => {
  const d = new URLSearchParams(location.search).get("demo");
  return d == null ? null : Number(d) || 0;
})();

/** Echte App: Tour anbieten, wenn dieses Konto sie in dieser Version noch nicht gesehen oder übersprungen hat. */
export function offerTour(seen = state.stats?.tour ?? 0) {
  if (DEMO != null || seen >= TOUR_VERSION) return;
  const news = fresh(STEPS, seen).map((s) => s.title);
  const go = h("button.btn.block", { type: "button" }, icon("path"), "Tour starten");
  const skip = h("button.btn.ghost.block", { type: "button" }, "Überspringen");
  let start = false;
  const s = openSheet({
    title: seen ? "Neu in Lernpfad" : "Willkommen bei Lernpfad",
    body: seen
      ? [h("p", "Seit deinem letzten Besuch ist dazugekommen:"), news.length ? h("ul", news.map((t) => h("li", t))) : h("p", "Neue Aufgaben zum Ausprobieren.")]
      : [
          h("p", "Eine kurze Tour zeigt dir an einem Beispielkurs, wie alles funktioniert: Hochladen, Fragen, Folien durchgehen, Wiederholen, Hilfsblatt und mehr."),
          h("p.muted", "Etwa 3 Minuten. Deine eigenen Daten bleiben dabei unberührt."),
        ],
    foot: [go, skip],
    // Schließen zählt wie Überspringen: kein Nachfragen bei jedem Start. Im Profil startet die Tour jederzeit.
    onClose: () =>
      call("set_tour", { version: TOUR_VERSION })
        .catch(() => {}) // ohne Verbindung: nächstes Mal wieder anbieten
        .finally(() => start && startTour(seen)),
  });
  go.addEventListener("click", () => ((start = true), s.close()));
  skip.addEventListener("click", () => s.close());
}

/** Neu laden mit den Beispieldaten. Battle gibt es nur mit Server-Konto, also nur dann auch in der Demo. */
export function startTour(seen = 0) {
  const q = new URLSearchParams(location.search);
  q.set("demo", String(seen));
  if (state.session?.mode === "server") q.set("tourserver", "");
  location.replace(`${location.pathname}?${q}#/learn`);
}

function leave() {
  const q = new URLSearchParams(location.search);
  q.delete("demo");
  q.delete("tourserver");
  const rest = String(q);
  location.replace(`${location.pathname}${rest ? `?${rest}` : ""}#/learn`);
}

/** Demo: Tour-Lektion, dann Rundgang. Aufgerufen von main.js, sobald die App mit den Beispieldaten steht. */
export async function runTour() {
  const qs = fresh(QUESTIONS, DEMO);
  const terms = fresh(TERMS, DEMO);
  const steps = fresh(STEPS, DEMO).filter((s) => !s.when || s.when());
  const t = overlay();
  if (!qs.length && !steps.length) {
    await t.card({ title: "Nichts Neues", text: "Du kennst schon alles. Viel Erfolg beim Lernen!", next: "Zur App" });
    return leave();
  }
  const intro = DEMO
    ? { title: "Neu in Lernpfad", text: "Ich zeige dir, was dazugekommen ist. Das hier ist ein Beispielkurs, deine eigenen Daten bleiben unberührt." }
    : { title: "Willkommen zur Tour", text: "Das hier ist ein Beispielkurs, deine eigenen Daten bleiben unberührt. Erst probierst du die Aufgaben aus, dann zeige ich dir, wo alles ist." };
  if ((await t.card({ ...intro, next: qs.length ? "Los geht's" : "Weiter" })) === "end") return leave();
  if (qs.length) {
    t.hide();
    const unit = await call("demo_tour", { questions: qs.map(({ since, ...x }) => x), terms: terms.map((x) => [x.term, x.def]) });
    await lessonDone(unit);
  }
  let back = false;
  for (let i = 0; i < steps.length; ) {
    const a = await t.step(steps[i], i, steps.length);
    if (a === "end") return leave();
    if (a !== "skip") back = a === "back";
    i = back && i > 0 ? i - 1 : i + 1; // fehlt ein Ziel, geht es in derselben Richtung weiter
  }
  await t.card({ title: "Jetzt bist du dran", text: "Lade unter „Hinzufügen“ dein erstes Skript hoch. Die Tour findest du jederzeit im Profil.", next: "Zur App" });
  leave();
}

/** Lektion öffnen und warten, bis sie zu ist (main.js geht danach von #/lesson/… weg). */
function lessonDone(unit) {
  return new Promise((done) => {
    const check = () => {
      if (location.hash.startsWith("#/lesson/")) return;
      removeEventListener("hashchange", check);
      done();
    };
    addEventListener("hashchange", check);
    location.hash = `#/lesson/${unit}`;
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const anchors = (target) => [target].flat().flatMap((t) => [...document.querySelectorAll(/^[a-z-]+$/.test(t) ? `[data-tour="${t}"]` : t)]);

/** Ziel abwarten (Ansicht baut asynchron), sonst null: Der Schritt fällt weg, die Tour bleibt nie hängen. */
async function find(target) {
  for (let waited = 0; waited <= 1500; waited += 100) {
    const els = anchors(target).filter((e) => e.getClientRects().length);
    if (els.length) return els;
    await sleep(100);
  }
  console.warn("Tour: Ziel fehlt", target);
  return null;
}

/** Rahmen um alle Ziele, auf den sichtbaren Bereich begrenzt (ein langes Hilfsblatt ragt sonst weit hinaus). */
function frame(els) {
  const rs = els.map((e) => e.getBoundingClientRect());
  const pad = 6;
  const top = Math.max(8, Math.min(...rs.map((r) => r.top)) - pad);
  const left = Math.max(8, Math.min(...rs.map((r) => r.left)) - pad);
  const bottom = Math.min(innerHeight - 8, Math.max(...rs.map((r) => r.bottom)) + pad);
  const right = Math.min(innerWidth - 8, Math.max(...rs.map((r) => r.right)) + pad);
  return { top, left, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/** Ebene über der App: Abdunkeln mit Loch (Rahmen), Tipp-Fänger und Karte. */
function overlay() {
  const ring = h("div.tour-ring.bare");
  const catcher = h("div.tour-catch");
  const count = h("span.tour-count");
  const end = h("button.btn.ghost.tour-end", { type: "button" }, "Tour beenden");
  const title = h("h2", { id: "tour-title", tabindex: "-1" });
  const text = h("p.tour-text");
  const result = h("p.tour-result", { "aria-live": "polite" });
  const back = h("button.btn.ghost", { type: "button" }, icon("arrow-left"), "Zurück");
  const show = h("button.btn.secondary", { type: "button" }, "Zeig es mir");
  const next = h("button.btn", { type: "button" });
  const card = h("section.tour-card", { role: "dialog", "aria-modal": "true", "aria-labelledby": "tour-title" }, h("div.tour-head", count, end), title, text, result, h("div.tour-actions", back, show, next));
  const root = h("div.tour", catcher, ring, card);
  document.body.append(root);
  pushLayer(root);

  let act = null; // Auflösen des aktuellen Schritts: "next" | "back" | "end"
  let onTap = null;
  let els = null;
  const resolve = (a) => act?.(a);
  end.addEventListener("click", () => resolve("end"));
  back.addEventListener("click", () => resolve("back"));
  next.addEventListener("click", () => resolve("next"));
  catcher.addEventListener("click", (e) => onTap?.(e));

  // Pfeile, Enter und Esc gehören während der Tour ihr (das offene Sheet darunter soll nicht mitschließen)
  function onKey(e) {
    if (root.hidden) return;
    const onButton = e.target instanceof Element && e.target.closest("button");
    const key = e.key === "Escape" ? "end" : e.key === "ArrowLeft" && !back.hidden ? "back" : (e.key === "ArrowRight" || (e.key === "Enter" && !onButton)) && !next.hidden ? "next" : null;
    if (!key) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    resolve(key);
  }
  document.addEventListener("keydown", onKey, true);

  const place = () => {
    const f = els ? frame(els) : { top: innerHeight / 2, left: innerWidth / 2, width: 0, height: 0 };
    ring.style.transform = `translate(${f.left}px, ${f.top}px)`;
    ring.style.width = `${f.width}px`;
    ring.style.height = `${f.height}px`;
    // Karte in die Hälfte gegenüber dem Ziel
    card.classList.toggle("at-top", !!els && f.top + f.height / 2 > innerHeight / 2);
  };
  const replace = () => requestAnimationFrame(place);
  addEventListener("resize", replace);
  addEventListener("scroll", replace, true);

  function enter() {
    const from = card.classList.contains("at-top") ? "-8px" : "8px";
    card.animate(reduceMotion() ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: `translateY(${from})` }, { opacity: 1, transform: "none" }], {
      duration: reduceMotion() ? 150 : 200,
      easing: "cubic-bezier(0.23, 1, 0.32, 1)",
    });
    title.focus({ preventScroll: true });
  }

  function fill({ head, label, body, nextLabel, canBack }) {
    count.textContent = head ?? "";
    count.hidden = !head;
    title.textContent = label;
    text.textContent = body ?? "";
    text.hidden = !body;
    result.textContent = "";
    result.className = "tour-result";
    back.hidden = !canBack;
    show.hidden = true;
    next.hidden = false;
    next.replaceChildren(nextLabel ?? "Weiter", nextLabel ? "" : icon("arrow-left", "flip"));
  }

  const wait = () => new Promise((r) => (act = (a) => ((act = null), (onTap = null), r(a))));

  function shown() {
    if (root.hidden) {
      root.hidden = false;
      pushLayer(root);
    }
  }

  return {
    hide() {
      root.hidden = true;
      popLayer(root);
    },

    /** Karte ohne Ziel (Begrüßung, Abschluss). */
    async card({ title: label, text: body, next: nextLabel }) {
      shown();
      els = null;
      ring.className = "tour-ring bare";
      place();
      fill({ label, body, nextLabel, canBack: false });
      enter();
      return wait();
    },

    /** Ein Schritt des Rundgangs: "next" | "back" | "end", oder "skip", wenn sein Ziel fehlt. */
    async step(s, i, n) {
      shown();
      document.querySelector(".scrim.open")?.click(); // offenes Sheet vom letzten Schritt schließen
      if (s.route && location.hash !== s.route) location.hash = s.route;
      await sleep(50);
      if (s.open) {
        await s.open();
        await sleep(reduceMotion() ? 60 : 320); // Sheet fährt hoch
        popLayer(root); // Tour wieder ganz nach oben, das Sheet darunter bleibt nur zu sehen
        pushLayer(root);
      }
      els = await find(s.target);
      if (!els) return "skip";
      // oben statt Mitte: sonst verdeckt die Karte unten auf dem Handy das Ziel
      const first = els.reduce((a, b) => (b.getBoundingClientRect().top < a.getBoundingClientRect().top ? b : a));
      first.scrollIntoView({ block: "start", behavior: reduceMotion() ? "auto" : "smooth" });
      await sleep(reduceMotion() ? 0 : 280);
      fill({ head: `${i + 1} von ${n}`, label: s.title, body: s.ask ?? s.text, canBack: i > 0 });
      ring.className = `tour-ring${s.ask ? " ask" : ""}`;
      place();
      enter();
      if (s.ask) {
        next.hidden = true;
        show.hidden = false;
        const reveal = (ok, how) => {
          onTap = null;
          show.hidden = true;
          next.hidden = false;
          ring.className = `tour-ring ${ok ? "right" : "hint"}`;
          text.textContent = s.text;
          result.textContent = how;
          if (ok != null) result.classList.add(ok ? "right" : "wrong");
          next.focus({ preventScroll: true });
        };
        show.onclick = () => reveal(null, "Hier ist es."); // nur gezeigt, nicht falsch getippt: ohne Rot
        onTap = (e) => {
          const f = frame(els);
          const hit = e.clientX >= f.left && e.clientX <= f.left + f.width && e.clientY >= f.top && e.clientY <= f.top + f.height;
          if (!hit) tapMark(root, e.clientX, e.clientY);
          reveal(hit, hit ? "Richtig!" : "Nicht ganz, hier ist es.");
        };
      }
      const a = await wait();
      els = null;
      return a;
    },
  };
}

/** Kurzer roter Kreis, wo daneben getippt wurde. */
function tapMark(root, x, y) {
  const dot = h("span.tour-tap", { style: { left: `${x}px`, top: `${y}px` } });
  root.append(dot);
  dot.animate([{ opacity: 1, transform: "scale(0.6)" }, { opacity: 0, transform: "scale(1.2)" }], { duration: reduceMotion() ? 300 : 500, easing: "ease-out" }).finished.then(() => dot.remove());
}
