// App-Tour: beim ersten Start (pro Konto: set_tour, stats.tour) und jederzeit im Profil.
// Läuft in der echten App mit den Beispieldaten aus dev/mock-tauri.js (?demo=<gesehene Version>). Man tippt selbst:
// Einheit öffnen, Lernkarte, Frage aus- und einblenden, eigene Aufgabe, eine Beispiel-Lektion, Hilfsblatt, Hochladen …
// Die eigenen Daten bleiben unberührt.
// Neue Funktion → Schritt mit höherem `since` anhängen (Ziel per data-tour="…" in der Ansicht markieren, Beispieldaten im Mock).
// Wer die Tour kennt, bekommt beim nächsten Start nur das Neue.
import { call } from "./api.js";
import { h, icon, openSheet, popLayer, pushLayer, reduceMotion } from "./ui.js";
import { state } from "./state.js";

/**
 * Ein Schritt: `target` ist ein data-tour-Anker (mehrere → ein gemeinsamer Rahmen) oder ein Selektor.
 * `route`: vorher dorthin. `tap`: Mitmachen, nur das Ziel lässt sich antippen, die App reagiert echt, dann geht es weiter.
 * `free`: die App ist frei bedienbar (z. B. eine Aufgabe ausprobieren). `away`: Tour pausiert, bis die Lektion zu ist.
 * `when`: nur wenn es das gibt. `next`: eigene Beschriftung für „Weiter“.
 */
const STEPS = [
  {
    since: 1,
    route: "#/learn",
    target: "next-unit",
    tap: true,
    title: "Dein Lernpfad",
    text: "Lernpfad teilt dein Skript in kleine Einheiten, eine nach der anderen. Tippe auf die Einheit mit „Start“.",
  },
  {
    since: 1,
    target: "card-link",
    tap: true,
    title: "Eine Einheit",
    text: "Von hier startest du eine Lektion oder gehst vorher die Folien durch. Schau dir zuerst die Lernkarte an: Tippe auf „Lernkarte ansehen“.",
  },
  {
    since: 1,
    target: "questions",
    tap: true,
    title: "Die Lernkarte",
    text: "Sie fasst die Einheit kurz zusammen, mit den wichtigsten Begriffen. Hier stehen alle Fragen der Einheit. Tippe darauf, um sie aufzuklappen.",
  },
  {
    since: 1,
    target: '.q-item:not(.is-hidden) [data-tour="q-toggle"]',
    tap: true,
    title: "Frage ausblenden",
    text: "Eine Frage ist unklar oder kommt in der Prüfung gar nicht dran? Dann blende sie aus. Probier's: Tippe auf „Ausblenden“.",
  },
  {
    since: 1,
    target: '.q-item.is-hidden [data-tour="q-toggle"]',
    tap: true,
    title: "Und wieder einblenden",
    text: "Gut gemacht! Ausgeblendete Fragen kommen in keiner Lektion mehr vor. Hol sie zurück: Tippe auf „Einblenden“.",
  },
  { since: 1, target: "q-add", tap: true, title: "Eigene Aufgaben", text: "Dir fehlt eine Frage? Dann schreib sie einfach selbst. Tippe auf „Aufgabe hinzufügen“." },
  {
    since: 1,
    target: "q-kinds",
    free: true,
    next: "Ausprobieren",
    title: "Deine Aufgabe",
    text: "Probier's ruhig aus: Art wählen, Frage und Antwort eintragen, dann „Aufgabe anlegen“. Ab der nächsten Lektion übst du sie mit. Bist du fertig, tippst du oben auf „Fertig“.",
  },
  { since: 1, target: "unit-start", tap: true, title: "Jetzt wird geübt", text: "Genug geschaut, jetzt bist du dran! Tippe auf „Lektion starten“." },
  {
    since: 1,
    target: "q-menu",
    away: true,
    next: "Los geht's",
    title: "Deine erste Lektion",
    text: "Beantworte die Fragen ganz in Ruhe, Fehler sind hier ausdrücklich erlaubt. Über ⋯ oben bearbeitest du eine Frage, blendest sie aus oder meldest einen Fehler. Danach geht die Tour weiter.",
  },
  {
    since: 1,
    route: "#/learn",
    target: "course",
    title: "Deine Prüfung",
    text: "Mit deinem Prüfungsdatum plant Lernpfad, wie viel du pro Tag schaffen solltest. „Prüfungsthemen üben“ trainiert genau das, was in der Klausur drankommt.",
  },
  { since: 1, route: "#/learn", target: "sheet-link", tap: true, title: "Dein Hilfsblatt", text: "Für die Klausur bekommst du einen Spickzettel. Tippe auf „Hilfsblatt zum Mitnehmen“." },
  {
    since: 1,
    target: "sheet",
    title: "Hilfsblatt",
    text: "Alles Wichtige zu deinen Prüfungsthemen auf wenigen Seiten, zum Drucken oder als PDF. Was du zuletzt falsch hattest, steht gleich mit drauf.",
  },
  { since: 1, route: "#/review", target: "due", title: "Wiederholen", text: "Gelerntes kommt zurück, kurz bevor du es vergessen würdest. So bleibt es wirklich hängen." },
  {
    since: 1,
    route: "#/review",
    target: ["wrong", "klausur"],
    title: "Gezielt üben",
    text: "Was du falsch hattest, übst du hier, bis es sitzt. Unter „Für die Klausur“ findest du gemerkte Fragen und deine Prüfungsthemen.",
  },
  {
    since: 1,
    route: "#/add",
    target: '[data-tour="kinds"] button:last-child',
    tap: true,
    title: "Hochladen",
    text: "Hier kommen deine Unterlagen rein: Skripte, Übungen und Altklausuren. Tippe auf „Altklausur“.",
  },
  {
    since: 1,
    route: "#/add",
    target: "drop",
    title: "PDF ablegen",
    text: "Aus Altklausuren und Übungen übernimmt Lernpfad die Aufgaben und stellt dir ähnliche Fragen. Die PDF ziehst du hierher oder tippst zum Auswählen.",
  },
  { since: 1, route: "#/learn", target: "streak", title: "Dranbleiben", text: "Die Flamme zählt deine Lerntage in Folge, der Ring zeigt dein Tagesziel. Schon ein paar Minuten am Tag machen viel aus." },
  {
    since: 1,
    route: "#/profile",
    target: "level",
    title: "Level und Erfolge",
    text: "Mit jeder Lektion sammelst du XP, steigst im Level auf und schaltest Erfolge frei. Tagesziel und Erinnerung stellst du hier im Profil ein.",
  },
  { since: 1, route: "#/profile", target: "about", title: "Wir helfen dir", text: "Klemmt etwas oder hast du eine Idee? Hier meldest du es. Und hier startest du diese Tour jederzeit wieder." },
  {
    since: 1,
    route: "#/battle",
    target: "battle",
    when: () => state.session?.mode === "server",
    title: "Battle",
    text: "Fordere andere auf deinem Server heraus: gleiche Aufgabenarten, wer mehr richtig hat, gewinnt.",
  },
];

export const TOUR_VERSION = Math.max(...STEPS.map((x) => x.since));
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
    title: seen ? "Neu in Lernpfad" : "Willkommen bei Lernpfad!",
    body: seen
      ? [h("p", "Schön, dass du wieder da bist! Seit deinem letzten Besuch ist dazugekommen:"), h("ul", news.map((t) => h("li", t)))]
      : [
          h("p", "Schön, dass du da bist! Magst du eine kurze Tour? An einem Beispielkurs probierst du selbst aus, wie alles funktioniert."),
          h("p.muted", "Dauert etwa 4 Minuten, deine eigenen Daten bleiben unberührt. Du findest die Tour auch später im Profil."),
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

/** Demo: der Rundgang. Aufgerufen von main.js, sobald die App mit den Beispieldaten steht. */
export async function runTour() {
  const steps = fresh(STEPS, DEMO).filter((s) => !s.when || s.when());
  const t = overlay();
  if (!steps.length) {
    await t.card({ title: "Alles beim Alten", text: "Du kennst schon alles. Viel Erfolg beim Lernen!", next: "Zur App" });
    return leave();
  }
  const intro = DEMO
    ? { title: "Schön, dass du wieder da bist!", text: "Ich zeige dir an einem Beispielkurs, was neu ist. Deine eigenen Daten bleiben unberührt." }
    : {
        title: "Hallo und willkommen!",
        text: "Das hier ist ein Beispielkurs zum Ausprobieren. Du tippst selbst und kannst nichts kaputt machen, deine eigenen Daten bleiben unberührt. Mit „Tour beenden“ hörst du jederzeit auf.",
      };
  if ((await t.card({ ...intro, next: "Los geht's" })) === "end") return leave();
  let back = false;
  for (let i = 0; i < steps.length; ) {
    const s = steps[i];
    const prev = steps[i - 1];
    // Zurück nur zu Schritten, die sich selbst herstellen (mit route); nach einem Tipp bleibt offen, was er geöffnet hat
    const a = await t.step(s, { head: `${i + 1} von ${steps.length}`, canBack: !!prev?.route && !s.away, keep: !!prev?.tap });
    if (a === "end") return leave();
    if (s.away && location.hash.startsWith("#/lesson/")) {
      t.hide(); // Beispiel-Lektion gehört ganz dir, danach (fertig oder abgebrochen) geht es weiter
      await lessonLeft();
    }
    if (a !== "skip") back = a === "back";
    i = back && i > 0 ? i - 1 : i + 1; // fehlt ein Ziel, geht es in derselben Richtung weiter
  }
  await t.card({ title: "Super, das war's schon!", text: "Jetzt bist du dran: Lade unter „Hinzufügen“ dein erstes Skript hoch. Viel Erfolg beim Lernen! Die Tour findest du jederzeit im Profil.", next: "Zur App" });
  leave();
}

const lessonLeft = () =>
  new Promise((done) => {
    const check = () => location.hash.startsWith("#/lesson/") || (removeEventListener("hashchange", check), done());
    addEventListener("hashchange", check);
  });

const PRESS = "a, button, summary";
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
  const back = h("button.btn.ghost", { type: "button" }, icon("arrow-left"), "Zurück");
  const doIt = h("button.btn.secondary", { type: "button" }, "Für mich tippen");
  const next = h("button.btn", { type: "button" });
  const card = h("section.tour-card", { role: "dialog", "aria-modal": "true", "aria-labelledby": "tour-title" }, h("div.tour-head", count, end), title, text, h("div.tour-actions", back, doIt, next));
  const root = h("div.tour", catcher, ring, card);
  document.body.append(root);

  let act = null; // Auflösen des aktuellen Schritts: "next" | "back" | "end"
  let els = null;
  let mode = "info"; // info: App nur zu sehen · tap: nur das Ziel antippbar · free: App frei bedienbar
  const resolve = (a) => act?.(a);
  end.addEventListener("click", () => resolve("end"));
  back.addEventListener("click", () => resolve("back"));
  next.addEventListener("click", () => resolve("next"));
  // ohne Zeigen (Tastatur, Screenreader) oder wenn man es nicht findet
  doIt.addEventListener("click", () => (els?.[0].matches(PRESS) ? els[0] : els?.[0].querySelector(PRESS))?.click());
  catcher.addEventListener("click", (e) => mode === "tap" && tapMark(root, e.clientX, e.clientY));
  // Tipp aufs Ziel: Die App reagiert selbst (öffnet, navigiert), die Tour geht kurz danach weiter
  document.addEventListener(
    "click",
    (e) => {
      const hit = e.target instanceof Element && e.target.closest(PRESS); // nur was die App auch bedient, nicht z. B. ein Titeltext
      if (mode !== "tap" || !hit || !els?.some((x) => x.contains(hit))) return;
      ring.classList.add("right");
      setTimeout(() => resolve("next"), 250);
    },
    true,
  );

  // Pfeile, Enter und Esc gehören während der Tour ihr (das offene Sheet darunter soll nicht mitschließen)
  function onKey(e) {
    if (root.hidden || (e.target instanceof Element && e.target.closest("input, textarea, select"))) return; // Tippen im Editor (Ausprobieren)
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
    // Mitmachen: Loch im Fänger, nur dort kommt ein Tipp bei der App an
    const r = f.left + f.width;
    const b = f.top + f.height;
    catcher.style.clipPath = mode === "tap" && els ? `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${f.left}px ${f.top}px, ${r}px ${f.top}px, ${r}px ${b}px, ${f.left}px ${b}px, ${f.left}px ${f.top}px)` : "";
    catcher.hidden = mode === "free";
    // Karte lieber unter das Ziel (darüber steht meist, worum es geht), sonst darüber, sonst auf die freiere Seite.
    // Beim freien Ausprobieren oben, damit unten „Speichern“ frei bleibt.
    const need = card.offsetHeight + 24;
    const above = f.top;
    const below = innerHeight - b;
    card.classList.toggle("at-top", mode === "free" || (!!els && below < need && (above >= need || above > below)));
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
    back.hidden = !canBack;
    doIt.hidden = mode !== "tap";
    next.hidden = mode === "tap";
    next.replaceChildren(nextLabel ?? "Weiter", nextLabel ? "" : icon("arrow-left", "flip"));
  }

  const wait = () => new Promise((r) => (act = (a) => ((act = null), r(a))));

  /** Tour als oberste Ebene: Die App darunter ist nur zu sehen. */
  function raise() {
    root.hidden = false;
    popLayer(root);
    pushLayer(root);
  }

  return {
    hide() {
      root.hidden = true;
      popLayer(root);
    },

    /** Karte ohne Ziel (Begrüßung, Abschluss). */
    async card({ title: label, text: body, next: nextLabel }) {
      mode = "info";
      raise();
      els = null;
      ring.className = "tour-ring bare";
      place();
      fill({ label, body, nextLabel, canBack: false });
      enter();
      return wait();
    },

    /** Ein Schritt: "next" | "back" | "end", oder "skip", wenn sein Ziel fehlt. */
    async step(s, { head, canBack, keep }) {
      mode = "info";
      raise();
      if (!keep) document.querySelector(".scrim.open")?.click(); // offenes Sheet vom letzten Schritt schließen
      if (s.route && location.hash !== s.route) location.hash = s.route;
      await sleep(50);
      els = await find(s.target);
      if (!els) return "skip";
      // oben statt Mitte: sonst verdeckt die Karte unten auf dem Handy das Ziel
      const first = els.reduce((a, b) => (b.getBoundingClientRect().top < a.getBoundingClientRect().top ? b : a));
      first.scrollIntoView({ block: "start", behavior: reduceMotion() ? "auto" : "smooth" });
      await sleep(reduceMotion() ? 0 : 280);
      mode = s.tap ? "tap" : s.free ? "free" : "info";
      if (mode !== "info") popLayer(root); // App bedienbar; beim Mitmachen hält der Fänger alles außer dem Ziel ab
      fill({ head, label: s.title, body: s.text, nextLabel: s.next, canBack });
      ring.className = `tour-ring${mode === "info" ? "" : ` ${mode}`}`;
      place();
      enter();
      let a = await wait();
      if (mode === "free" && a === "next") {
        card.classList.add("mini"); // nur noch Titel und „Fertig“: Die App darunter braucht den Platz
        next.replaceChildren("Fertig", icon("arrow-left", "flip"));
        place();
        a = await wait();
        card.classList.remove("mini");
      }
      els = null;
      mode = "info";
      return a;
    },
  };
}

/** Kurzer Kreis, wo daneben getippt wurde. */
function tapMark(root, x, y) {
  const dot = h("span.tour-tap", { style: { left: `${x}px`, top: `${y}px` } });
  root.append(dot);
  dot.animate([{ opacity: 1, transform: "scale(0.6)" }, { opacity: 0, transform: "scale(1.2)" }], { duration: reduceMotion() ? 300 : 500, easing: "ease-out" }).finished.then(() => dot.remove());
}
