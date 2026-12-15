// Folien durchgehen: Folie für Folie mit einer kurzen Notiz der KI („Es geht um … · Wichtig ist …“), danach üben, wenn man will.
import { call, message } from "./api.js";
import { docName, h, icon } from "./ui.js";
import { state } from "./state.js";
import { aiMissing } from "./unit.js";

export async function render(id) {
  const u = await call("unit", { unitId: Number(id) });
  // Dieselbe Grenze wie `PAGE_BREAK` im Kern: so passen die Notizen der Reihe nach zu den Folien
  const pages = u.text.split("\n\n").filter((p) => p.trim());
  const lesson = `#/lesson/${u.id}`;
  let notes = null; // null = die KI schreibt noch
  let hint = null; // warum es keine Notizen gibt
  let i = 0;

  const counter = h("p.muted.num", { "aria-live": "polite" });
  const bar = h("i", { style: { "--p": "0" } });
  const note = h("div.card.slide-note");
  const text = h("div.card.source-text");
  const prev = h("button.btn.secondary", { type: "button", onclick: () => go(-1) }, icon("arrow-left"), "Zurück");
  const next = h("button.btn", { type: "button", onclick: () => go(1) }, "Weiter", icon("arrow-left", "flip"));
  const practice = h("a.btn", { href: lesson }, "Jetzt üben");
  const nav = h("div.row.between.slide-nav");

  function draw() {
    counter.textContent = `Folie ${i + 1} von ${pages.length}`;
    bar.style.setProperty("--p", String((i + 1) / pages.length));
    text.textContent = pages[i];
    const n = notes?.[i];
    note.hidden = notes !== null && !n && !hint;
    if (notes === null) note.replaceChildren(h("p.muted.typing", "Die KI schreibt die Notizen …"));
    else if (n) note.replaceChildren(h("p", h("b", "Es geht um: "), n.about), h("p", h("b", "Wichtig ist: "), n.key));
    else if (hint) note.replaceChildren(h("p.muted", hint));
    prev.disabled = i === 0;
    nav.replaceChildren(prev, i === pages.length - 1 ? practice : next);
  }
  function go(step) {
    const to = Math.min(pages.length - 1, Math.max(0, i + step));
    if (to === i) return;
    i = to;
    draw();
    scrollTo({ top: 0 });
  }

  const head = [
    h("div.row.between", h("a.icon-btn", { href: "#/learn", "aria-label": "Zurück zum Lernpfad" }, icon("arrow-left")), h("a.btn.ghost", { href: lesson }, "Gleich üben")),
    h("div.unit-head", h("h1", u.title), h("p.muted", `Folien durchgehen · aus ${docName(u.document)}, Seiten ${u.page_from}-${u.page_to}`)),
  ];
  if (!pages.length) return h("div.page", ...head, h("p", "Auf diesen Seiten steht nur Organisatorisches."), h("a.btn.block", { href: lesson }, "Lektion starten"));

  const page = h("div.page.slides", ...head, h("div.bar", bar), counter, note, text, nav);
  if (state.ai?.state !== "ready") {
    notes = [];
    hint = aiMissing() ?? "Die Notizen kommen, sobald die KI eingerichtet ist.";
  } else {
    call("slide_notes", { unitId: u.id })
      .then((n) => (notes = n))
      .catch((e) => ((notes = []), (hint = `Keine Notizen: ${message(e)}`)))
      .finally(() => page.isConnected && draw());
  }
  // Pfeiltasten blättern, außer in Eingabefeldern oder bei offenem Fenster darüber
  const onKey = (e) => {
    if (e.target instanceof Element && e.target.closest("input, textarea, select, dialog")) return;
    if (e.key === "ArrowRight") go(1);
    else if (e.key === "ArrowLeft") go(-1);
  };
  addEventListener("keydown", onKey);
  page.cleanup = () => removeEventListener("keydown", onKey);
  draw();
  return page;
}
