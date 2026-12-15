// Wiederholen: fällige Fragen über alle Kurse, Klausurfragen und falsche je Kurs gezielt üben, Begriffe durchsuchen.
import { call } from "./api.js";
import { h, icon } from "./ui.js";
import { loadCourses, loadStats, subscribe } from "./state.js";

export async function render() {
  const courses = await loadCourses();
  const stats = await loadStats(); // nach den Kursen: gilt für den gewählten Kurs
  const results = h("div.terms", { "aria-live": "polite" });
  const search = h("input.input", { id: "term-search", type: "search", autocomplete: "off", placeholder: "z. B. Elastizität" });

  let timer;
  async function find() {
    const items = await call("search_terms", { query: search.value });
    results.replaceChildren(
      ...(items.length
        ? items.map((t) => h("div.term", h("span", h("span.mark", t.term)), h("span", t.definition), h("a.from", { href: `#/unit/${t.unit_id}` }, `aus „${t.unit_title}“`)))
        : [h("p.muted", search.value ? "Kein Begriff passt zu deiner Suche." : "Begriffe erscheinen hier, sobald ein Skript vorbereitet ist.")]),
    );
  }
  search.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(find, 200);
  });
  find();

  const due = stats.due;
  const dueCard = due
    ? h(
        "div.card",
        { "data-tour": "due" },
        h("div.hero-stat", icon("cards", ""), h("div", h("b", String(due)), h("p.muted", due === 1 ? "Frage ist heute fällig" : "Fragen sind heute fällig"))),
        h("a.btn.block", { href: "#/lesson/review" }, "Wiederholung starten"),
      )
    : h("div.empty", h("div.art", icon("seal-check-fill")), h("h2", "Alles wiederholt"), h("p", "Fragen kommen zur Wiederholung zurück, kurz bevor du sie vergessen würdest."));
  dueCard.querySelector(".hero-stat .icon")?.style.setProperty("color", "var(--royal)");

  // Richtig beantwortet verschwindet eine Frage hier und kommt nach ein paar Tagen in der Wiederholung oben zurück.
  const wrong = courses.filter((c) => c.wrong > 0);
  const wrongCard = h(
    "div.card",
    { "data-tour": "wrong" },
    h("h2", "Falsche wiederholen"),
    wrong.length
      ? wrong.map((c) =>
          h(
            "div.wrong-row",
            h("div", h("b", c.name), h("p.muted.num", c.wrong === 1 ? "1 Frage zuletzt falsch" : `${c.wrong} Fragen zuletzt falsch`)),
            h("a.btn.secondary", { href: `#/lesson/wrong-${c.id}` }, "Üben"),
          ),
        )
      : h("p.muted", "Keine falschen Fragen. Was du falsch beantwortest, kannst du hier gezielt üben."),
  );

  // Prüfungstraining: Fragen zu den Prüfungsschwerpunkten des Kurses und für die Klausur gemerkte
  const exam = courses.filter((c) => c.exam > 0);
  const examCard = h(
    "div.card",
    { "data-tour": "klausur" },
    h("h2", "Für die Klausur"),
    exam.length
      ? exam.map((c) =>
          h(
            "div.wrong-row",
            h("div", h("b", c.name), h("p.muted.num", c.exam === 1 ? "1 Frage zu Prüfungsthemen" : `${c.exam} Fragen zu Prüfungsthemen`)),
            h("a.btn.secondary", { href: `#/lesson/exam-${c.id}` }, "Üben"),
          ),
        )
      : h("p.muted", "Merke dir Fragen über ⋯ für die Klausur, oder trag im Kurs die Prüfungsschwerpunkte ein. Dann übst du sie hier gezielt."),
  );

  const page = h(
    "div.page",
    h("h1", "Wiederholen"),
    dueCard,
    examCard,
    wrongCard,
    h("div.card", h("h2", "Begriffe"), h("div.field", h("label", { for: "term-search" }, "Begriff suchen"), search), results),
  );
  page.cleanup = subscribe((kind) => kind === "course-updated" && find());
  return page;
}
