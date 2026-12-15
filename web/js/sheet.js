// Hilfsblatt: ein Zettel, den man in die Prüfung mitnehmen darf, genau so viele Seiten lang wie gewählt.
// Was draufkommt, entscheidet der Code: zuerst die Prüfungsthemen, darin zuerst, was ich zuletzt falsch hatte oder nie geübt habe.
// Die KI schreibt nur Kurztexte je Einheit (der Kern prüft sie am Material). Gesetzt wird durch Messen und Packen:
// größte Schrift, bei der der Prüfungsstoff passt, dann nach Wichtigkeit auffüllen, bis jede Spalte voll ist.
import { call } from "./api.js";
import { h, icon, pref, segmented, toast, zoomable } from "./ui.js";
import { state, subscribe } from "./state.js";
import { fail } from "./report.js";

const PAGES = [1, 2, 3, 4];
const MAX_EXTRAS = 12;
const FIELDS = [
  { label: "Name", value: "" },
  { label: "Matrikelnummer", value: "" },
];
const MM = 96 / 25.4;
const PT = 96 / 72;
const PAGE_W = 210 * MM;
// Schrift in pt: kleinste, die gedruckt noch lesbar ist; bevorzugte Obergrenze für den Prüfungsstoff; absolute Obergrenze bei wenig Stoff
const S_MIN = 6.5;
const S_PREF = 9;
const S_MAX = 12;
const S_WIDE = 10.5; // bis hier drei Spalten; darüber zwei breitere, sonst passen kaum Wörter in eine Zeile
const SIZES = Array.from({ length: (S_MAX - S_MIN) / 0.25 + 1 }, (_, i) => S_MIN + i * 0.25);
const STRUCT = new Set(["order", "sort", "label"]);
// shortcut: Android- und iOS-WebView können nicht drucken (print() tut nichts). Nativer Druckdialog per Plugin, falls gewünscht.
const canPrint = () => !(window.__TAURI__ && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent));

function loadFields() {
  try {
    const f = JSON.parse(pref.get("sheet-fields", "null"));
    if (Array.isArray(f)) return f.map((x) => ({ label: String(x.label ?? ""), value: String(x.value ?? "") }));
  } catch {
    /* kaputter Eintrag: Standard */
  }
  return FIELDS.map((f) => ({ ...f }));
}

/** Liste aus dem Gerätespeicher; kaputt oder fehlend → leer. */
function loadList(key) {
  try {
    const v = JSON.parse(pref.get(key, "[]"));
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** Selbst ergänzte Themen: { topic, found, points }. found null = noch nicht nachgesehen. */
function loadExtras(courseId) {
  const ok = (p) => p && typeof p.kern === "string" && Array.isArray(p.punkte) && Array.isArray(p.folge);
  return loadList(`sheet-extra:${courseId}`)
    .filter((x) => typeof x?.topic === "string")
    .map((x) => ({
      topic: x.topic,
      wish: typeof x.wish === "string" ? x.wish : "",
      ...(typeof x.found === "boolean" && (!x.found || ok(x.points)) ? { found: x.found, points: x.found ? x.points : null } : { found: null, points: null }),
    }));
}

const compact = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const sameTopic = (a, b) => compact(a) === compact(b);
/** Meint der KI-Auftrag dieses Thema? Gleich oder (ab 4 Zeichen) im anderen enthalten. */
const meant = (title, thema) => {
  const [a, b] = [compact(title), compact(thema)];
  return a === b || (b.length >= 4 && a.includes(b)) || (a.length >= 4 && b.includes(a));
};

export async function render(arg) {
  const courseId = Number(arg);
  const course = state.courses.find((c) => c.id === courseId);
  if (!course) throw "Kein Zugriff";
  const back = h("div.row", h("a.icon-btn", { href: "#/learn", "aria-label": "Zurück zum Lernpfad" }, icon("arrow-left")));
  const head = h(
    "div.unit-head",
    h("h1", "Hilfsblatt"),
    h("p.muted", `${course.name}: Was du zuletzt falsch hattest und was du noch nicht geübt hast, aus deinen Prüfungsschwerpunkten. Ausgeblendete Fragen bleiben weg.`),
  );
  if (!course.exam_focus) {
    return h(
      "div.page",
      back,
      head,
      h(
        "div.notice",
        icon("target"),
        h("b", "Erst die Prüfungsschwerpunkte eintragen"),
        h("span.muted", "Unter Hinzufügen → Bearbeiten trägst du ein, was in der Prüfung drankommt. Daraus entsteht das Hilfsblatt."),
        h("div.actions", h("a.btn.secondary", { href: "#/add" }, icon("pencil-simple"), "Kurs bearbeiten")),
      ),
    );
  }

  let data = await call("sheet", { courseId });
  let sizes = await imageSizes(data.units);
  let pages = Number(pref.get(`sheet-pages:${courseId}`, "1")) || 1;
  const fields = loadFields();
  const extras = loadExtras(courseId);
  const struck = loadList(`sheet-struck:${courseId}`).filter((x) => typeof x?.key === "string" && typeof x.label === "string");
  let stopped = false;

  const preview = h("div.sheet-pages", { role: "region", "aria-label": "Vorschau des Hilfsblatts", "data-tour": "sheet" });
  // Vorschau auf Bildschirmbreite eingepasst, mit Knöpfen, zwei Fingern oder Strg+Mausrad größer (gedruckt immer in echter Größe)
  const zoomer = zoomable(preview, null, { fitWidth: true, maxH: 0.85, ratio: () => 210 / 297, resize: (px) => preview.style.setProperty("zoom", String(px / PAGE_W)) });
  zoomer.el.classList.add("sheet-zoom");
  const progress = h("div");
  const fitHint = h("p.hint", { role: "status" });
  const fieldList = h("div.sheet-fields");
  const extraList = h("div.hint-chips");
  const struckBox = h("div.stack.sheet-struck");
  const mineBox = h("div.stack");
  let refocus = false; // nach Streichen per Tastatur: Fokus zurück in die Vorschau, statt ihn mit dem Baustein zu verlieren

  let seq = 0;
  async function draw() {
    const mine = ++seq;
    const out = await typeset(data.units, pages, fields, sizes, extras, new Set(struck.map((x) => x.key)));
    if (mine !== seq || stopped) return;
    if (!out) {
      preview.replaceChildren(
        h(
          "p.muted",
          struck.length
            ? "Du hast alles gestrichen. Hol oben etwas zurück."
            : data.pending
              ? "Die KI bereitet den Kurs noch vor. Das Hilfsblatt füllt sich, sobald die ersten Einheiten fertig sind."
              : "In diesem Kurs gibt es noch nichts für das Hilfsblatt.",
        ),
      );
      fitHint.textContent = "";
      return;
    }
    preview.replaceChildren(...out.pages);
    zoomer.refit();
    if (refocus) {
      refocus = false;
      preview.focus({ preventScroll: true });
    }
    const n = pages === 1 ? "eine Seite" : `${pages} Seiten`;
    fitHint.textContent = out.dropped
      ? `Nicht alles passt auf ${n}. Weggelassen ist zuerst, was du schon sicher kannst. Mit mehr Seiten kommt es dazu.`
      : out.fill < 0.95
        ? `Für ${n} reicht der Stoff nicht ganz. Mit weniger Seiten wird das Blatt voll.`
        : "";
  }
  let drawTimer;
  const drawSoon = (ms = 250) => {
    clearTimeout(drawTimer);
    drawTimer = setTimeout(draw, ms);
  };

  function drawFields() {
    const save = () => {
      pref.set("sheet-fields", JSON.stringify(fields));
      drawSoon();
    };
    fieldList.replaceChildren(
      ...fields.map((f, i) =>
        h(
          "div.sheet-field",
          h("input.input", { value: f.label, maxlength: 40, "aria-label": `Feld ${i + 1}: Bezeichnung`, placeholder: "z. B. Studiengang", oninput: (e) => ((f.label = e.target.value), save()) }),
          h("input.input", { value: f.value, maxlength: 80, "aria-label": `Feld ${i + 1}: Eintrag`, placeholder: "frei lassen", oninput: (e) => ((f.value = e.target.value), save()) }),
          h("button.icon-btn", { type: "button", "aria-label": `Feld ${f.label || i + 1} entfernen`, onclick: () => (fields.splice(i, 1), drawFields(), save()) }, icon("x")),
        ),
      ),
      fields.length < 6
        ? h("button.btn.ghost", { type: "button", onclick: () => (fields.push({ label: "", value: "" }), drawFields(), fieldList.querySelector(".sheet-field:last-of-type input")?.focus(), save()) }, icon("plus-circle"), "Feld hinzufügen")
        : null,
    );
  }
  drawFields();

  // ---------- Streichen: Klick oder Enter/Leertaste auf einen Baustein der Vorschau ----------
  const saveStruck = () => pref.set(`sheet-struck:${courseId}`, JSON.stringify(struck));
  function drawStruck() {
    struckBox.replaceChildren(
      ...(struck.length
        ? [
            h("div.row.between", h("b", `Gestrichen (${struck.length})`), h("button.btn.ghost", { type: "button", onclick: () => restore(null) }, icon("arrow-clockwise"), "Alle zurückholen")),
            h("div.hint-chips", struck.map((x) => h("button.hint-chip", { type: "button", "aria-label": `„${x.label}“ zurückholen`, onclick: () => restore(x.key) }, icon("arrow-clockwise"), h("span", x.label)))),
          ]
        : []),
    );
  }
  function restore(key) {
    struck.splice(0, struck.length, ...(key == null ? [] : struck.filter((x) => x.key !== key)));
    saveStruck();
    drawStruck();
    drawSoon(0);
  }
  function strike(items) {
    const fresh = items.filter((x) => !struck.some((y) => y.key === x.key));
    struck.push(...fresh);
    saveStruck();
    drawStruck();
    drawSoon(0);
    return fresh.length;
  }
  function strikeFrom(e) {
    const el = e.target.closest?.(".sa[data-key]");
    if (!el || !preview.contains(el)) return;
    if (e.type === "keydown") {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      refocus = true;
    }
    const { key, label } = el.dataset;
    if (!strike([{ key, label }])) return;
    toast(key.includes("|") ? "Gestrichen" : `Thema „${short(label, 32)}“ gestrichen`, { action: "Rückgängig", onAction: () => restore(key) });
  }
  preview.tabIndex = -1;
  preview.addEventListener("click", strikeFrom);
  preview.addEventListener("keydown", strikeFrom);
  drawStruck();

  // ---------- Ergänzen: eigene Themen, nur aus den Skripten des Kurses ----------
  const saveExtras = () => pref.set(`sheet-extra:${courseId}`, JSON.stringify(extras));
  let writing = null; // Thema, das die KI gerade schreibt
  const empty = (p) => !(p.kern || p.punkte.length || p.folge.length);
  function drawExtras() {
    extraList.replaceChildren(
      ...extras.map((x) => {
        const done = x.found && !empty(x.points);
        const status =
          x === writing
            ? "KI schreibt …"
            : x.found === false
              ? "steht in keinem deiner Skripte"
              : x.found
                ? done
                  ? null
                  : "nichts Sicheres im Skript gefunden"
                : state.ai?.state === "ready"
                  ? "wartet"
                  : "wartet auf die KI";
        return h(
          `span.extra-chip${x.found != null && !done ? ".off" : ""}`,
          { "aria-busy": x === writing ? "true" : null },
          done ? icon("check") : null,
          h("span", x.topic),
          status ? h("span.extra-status", status) : null,
          h("button.icon-btn", { type: "button", "aria-label": `„${x.topic}“ entfernen`, onclick: () => removeExtra(x) }, icon("x")),
        );
      }),
    );
  }
  function removeExtra(x) {
    extras.splice(extras.indexOf(x), 1);
    saveExtras();
    drawExtras();
    drawSoon(0);
  }
  const extraInput = h("input.input", { id: "sheet-extra", maxlength: 80, placeholder: "z. B. Double Diamond", autocomplete: "off" });
  const extraForm = h(
    "form.sheet-extra-form",
    {
      onsubmit: (e) => {
        e.preventDefault();
        const topic = extraInput.value.trim();
        if (topic.length < 2) return extraInput.focus();
        if (extras.some((x) => sameTopic(x.topic, topic))) return toast(`„${topic}“ steht schon in der Liste.`);
        if (extras.length >= MAX_EXTRAS) return toast(`Höchstens ${MAX_EXTRAS} Themen. Entferne erst eins.`);
        extras.push({ topic, found: null, points: null });
        extraInput.value = "";
        saveExtras();
        drawExtras();
        writeExtras();
      },
    },
    extraInput,
    h("button.btn.secondary", { type: "submit" }, icon("plus-circle"), "Hinzufügen"),
  );
  // Der Kern sucht das Thema in den Skripten; nur wenn es dort steht, schreibt die KI (mit Vortritt) daraus
  async function writeExtras() {
    if (writing || stopped) return;
    for (const x of extras) {
      if (x.found != null || stopped || !extras.includes(x)) continue;
      writing = x;
      drawExtras();
      try {
        const r = await call("sheet_topic", { courseId, topic: x.topic, wish: x.wish || null });
        Object.assign(x, { found: r.found, points: r.points });
        saveExtras();
        drawSoon(0);
      } catch (e) {
        writing = null;
        drawExtras();
        if (state.ai?.state === "ready") fail(e); // sonst holt das Ereignis „ai“ es nach
        return;
      }
    }
    writing = null;
    drawExtras();
  }
  drawExtras();

  // Fehlende Kurztexte der Prüfungsthemen nacheinander schreiben lassen; das Blatt wächst nach jedem mit.
  // Mit `wish` (KI-Auftrag „fasse … neu zusammen“): diese Einheiten neu, als eigene Fassung nur für mich.
  let busy = false;
  async function generate(ids = null, wish = "") {
    if (busy || stopped || state.ai?.state !== "ready") return false;
    const todo = ids ?? data.units.filter((u) => u.core && !u.points).map((u) => u.id);
    if (!todo.length) return true;
    busy = true;
    let failed = 0;
    let last;
    const bar = h("i", { style: { "--p": "0" } });
    const count = h("span.muted");
    const what = wish ? "Die KI fasst neu zusammen" : "Die KI fasst deine Prüfungsthemen zusammen";
    progress.replaceChildren(h("div.notice", { role: "status" }, icon("sparkle"), h("b", what), count, h("div.bar", bar)));
    for (const [i, id] of todo.entries()) {
      if (stopped) break;
      count.textContent = `${i + 1} von ${todo.length}. Du kannst schon drucken, die Kurztexte kommen dazu.`;
      bar.style.setProperty("--p", String(i / todo.length));
      try {
        const p = await call("sheet_part", { unitId: id, wish: wish || null });
        const u = data.units.find((x) => x.id === id);
        if (u) Object.assign(u, { points: p, mine: !!wish || u.mine });
        drawSoon(0);
      } catch (e) {
        failed++;
        last = e;
      }
    }
    busy = false;
    progress.replaceChildren();
    if (failed === todo.length && !stopped) fail(last);
    await reload(); // der Kern entdoppelt auch die neuen Texte
    return true;
  }
  async function reload() {
    if (stopped) return;
    try {
      data = await call("sheet", { courseId });
      sizes = await imageSizes(data.units);
    } catch {
      return;
    }
    drawMine();
    drawSoon(0);
  }

  // ---------- Eigene Fassungen („fasse … neu zusammen“): nur für mich, mit Zurücksetzen ----------
  function drawMine() {
    const mine = data.units.filter((u) => u.mine);
    mineBox.replaceChildren(
      ...(mine.length
        ? [
            h("b", "Deine Fassungen"),
            h(
              "div.hint-chips",
              mine.map((u) =>
                h("button.hint-chip", { type: "button", "aria-label": `Eigene Fassung von „${u.title}“ zurücksetzen`, onclick: () => resetMine(u) }, icon("arrow-clockwise"), h("span", u.title)),
              ),
            ),
            h("span.hint", "Antippen holt den gemeinsamen Text zurück."),
          ]
        : []),
    );
  }
  async function resetMine(u) {
    try {
      Object.assign(u, { points: await call("sheet_part", { unitId: u.id, reset: true }), mine: false });
    } catch (e) {
      return fail(e);
    }
    await reload();
  }
  drawMine();

  // ---------- KI-Auftrag: in eigenen Worten (jede Sprache), die KI zerlegt ihn, der Code führt aus ----------
  const askInput = h("textarea.input", { id: "sheet-ask", rows: 2, maxlength: 300, placeholder: "z. B. Ergänze das Wasserfallmodell, streich die Beispiele zu SWOT und fass Elastizität kürzer zusammen" });
  const askBtn = h("button.btn.secondary", { type: "submit" }, icon("sparkle"), "Ausführen");
  const askResult = h("ul.sheet-ask", { "aria-live": "polite" });
  const askForm = h("form.stack", { onsubmit: (e) => (e.preventDefault(), ask()) }, askInput, h("div.row", askBtn));
  askInput.addEventListener("keydown", (e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && (e.preventDefault(), ask()));
  async function ask() {
    const text = askInput.value.trim();
    if (text.length < 2) return askInput.focus();
    if (state.ai?.state !== "ready") return toast("Die KI ist noch nicht bereit. Sobald sie geladen ist, kannst du ihr Aufträge geben.");
    askBtn.disabled = true;
    askResult.replaceChildren(h("li.muted", "Die KI liest deinen Auftrag …"));
    let actions;
    try {
      actions = await call("sheet_command", { courseId, text });
    } catch (e) {
      askResult.replaceChildren();
      askBtn.disabled = false;
      return fail(e);
    }
    askBtn.disabled = false;
    askInput.value = "";
    askResult.replaceChildren(...(actions.length ? actions.map((a) => h("li", act(a, text))) : [h("li", "Das konnte die KI nicht zuordnen. Schreib es anders, z. B. „Ergänze …“, „Entferne …“ oder „Fasse … neu zusammen“.")]));
  }
  /** Einen Auftrag ausführen; Rückgabe = Zeile für das Ergebnis. Alles lässt sich über die Chips oben zurückholen. */
  function act(a, text) {
    const unit = a.thema && a.thema !== "alle" ? data.units.find((u) => meant(u.title, a.thema)) : null;
    const extra = a.thema ? extras.find((x) => meant(x.topic, a.thema)) : null;
    if (a.tun === "ergaenzen") {
      if (extra) return `„${extra.topic}“ steht schon in der Liste.`;
      if (extras.length >= MAX_EXTRAS) return `Höchstens ${MAX_EXTRAS} ergänzte Themen. Entferne erst eins.`;
      extras.push({ topic: a.thema, wish: "", found: null, points: null });
      saveExtras();
      drawExtras();
      writeExtras();
      return `Ergänzt: „${a.thema}“. Die KI sucht es in deinen Skripten.`;
    }
    if (a.tun === "entfernen") {
      if (extra) return removeExtra(extra), `Entfernt: „${extra.topic}“`;
      if (unit) return strike([{ key: `u:${unit.id}`, label: unit.title }]), `Gestrichen: das Thema „${unit.title}“`;
      const key = compact(a.thema);
      // Grafiken nicht: eine Beschriftung im Bild ist kein Grund, das ganze Bild zu streichen (per Klick geht es trotzdem)
      const hits = key.length < 3 ? [] : atomsOf(data.units, sizes, extras).filter((x) => x.el.dataset.key.includes("|") && !x.el.matches(".sa-fig") && compact(x.el.textContent).includes(key));
      const n = strike(hits.map((x) => ({ key: x.el.dataset.key, label: x.el.dataset.label })));
      return n ? `Gestrichen: ${n === 1 ? "ein Baustein" : `${n} Bausteine`} zu „${a.thema}“` : `Zu „${a.thema}“ steht nichts auf dem Blatt.`;
    }
    const wish = a.wunsch || text;
    if (extra) {
      Object.assign(extra, { wish, found: null, points: null });
      saveExtras();
      drawExtras();
      writeExtras();
      return `Wird neu zusammengefasst: „${extra.topic}“`;
    }
    const ids = unit ? [unit.id] : a.thema === "alle" || !a.thema ? data.units.filter((u) => u.core).map((u) => u.id) : [];
    if (!ids.length) return `Kein Thema „${a.thema}“ gefunden.`;
    generate(ids, wish).then((started) => started || toast("Die KI ist gerade beschäftigt. Versuch es gleich noch einmal."));
    return unit ? `Wird neu zusammengefasst, nur für dich: „${unit.title}“` : `Alle Prüfungsthemen werden neu zusammengefasst, nur für dich (${ids.length}).`;
  }

  const print = () => {
    const title = document.title;
    document.title = `Hilfsblatt ${course.name}`; // wird zum Dateinamen des PDFs
    addEventListener("afterprint", () => (document.title = title), { once: true });
    window.print();
  };

  const settings = h(
    "div.card",
    h(
      "div.field",
      h("label", "Seiten"),
      segmented(
        PAGES.map((n) => [n, String(n)]),
        pages,
        (n) => {
          pages = n;
          pref.set(`sheet-pages:${courseId}`, String(n));
          drawSoon(0);
        },
        "Seiten",
      ),
      h("span.hint", "Zwei Seiten passen auf ein Blatt, wenn du beidseitig druckst."),
    ),
    h("div.field", h("label", "Kopfzeile"), fieldList, h("span.hint", "Steht oben auf jeder Seite. Leere Einträge bleiben zum Ausfüllen frei.")),
    h(
      "div.field",
      h("label", { for: "sheet-extra" }, "Ergänzen"),
      extraForm,
      extraList,
      h("span.hint", "Themen, die du sicher auf dem Blatt haben willst, z. B. weil du sie immer vergisst. Die KI schreibt sie aus deinen Skripten. Was dort nicht steht, kommt nicht aufs Blatt."),
    ),
    h(
      "div.field",
      h("label", { for: "sheet-ask" }, "Sag der KI, was sie ändern soll"),
      askForm,
      askResult,
      h("span.hint", "In deinen Worten, auch in einer anderen Sprache: ergänzen, entfernen oder neu zusammenfassen. Neu Zusammengefasstes gilt nur für dich."),
    ),
  );

  const actions = canPrint()
    ? h(
        "div.stack",
        h("button.btn.block", { type: "button", onclick: print }, icon("file-pdf"), "Drucken oder als PDF speichern"),
        h("p.hint", "Gelb markiert ist, was du zuletzt falsch hattest. Druckt dein Browser trotzdem Datum oder Adresse an den Rand, schalte im Druckdialog „Kopf- und Fußzeilen“ aus."),
      )
    : h("div.notice", icon("file-pdf"), h("b", "Drucken geht am PC"), h("span.muted", "Öffne das Hilfsblatt in der PC-App oder im Browser über deinen Server. Die Handy-App kann nicht drucken."));

  const strikeHint = h("p.hint", "Brauchst du etwas nicht? Klick im Blatt darauf. Ein Titel streicht das ganze Thema, die Lücke füllt sich mit dem nächsten Stoff.");
  const view = h("div.page.sheet-view", back, head, settings, progress, actions, fitHint, mineBox, struckBox, strikeHint, zoomer.el);

  const unsubscribe = subscribe(async (kind, id) => {
    if (kind === "ai") {
      generate();
      writeExtras();
      drawExtras();
    }
    // Der Hintergrund-Worker hat Kurztexte geschrieben oder Einheiten zugeordnet
    if (kind === "course-updated" && (id == null || id === courseId) && !busy) {
      await reload();
      generate();
    }
  });
  view.cleanup = () => {
    stopped = true;
    clearTimeout(drawTimer);
    zoomer.stop();
    unsubscribe();
  };

  await draw();
  generate();
  writeExtras();
  return view;
}

/** Natürliche Größe jeder Grafik (für Seitenverhältnis und Lage der Beschriftung). */
async function imageSizes(units) {
  const srcs = new Set(units.flatMap((u) => u.questions.filter((q) => q.kind === "label" && q.image).map((q) => q.image)));
  const out = new Map();
  await Promise.all(
    [...srcs].map(async (src) => {
      const img = new Image();
      img.src = src;
      try {
        await img.decode();
        out.set(src, { w: img.naturalWidth, h: img.naturalHeight });
      } catch {
        /* kaputtes Bild: diese Grafik fehlt auf dem Blatt */
      }
    }),
  );
  return out;
}

// ---------- Bausteine des Blatts ----------

const mark = (t) => h("mark", t);

/** Stolperstelle als fertiger Satz mit der richtigen Antwort im Textmarker (bei `fact` nur das Prinzip). */
function stolperEl(q) {
  let body;
  if (q.kind === "fill_blank") {
    const [a, b = ""] = q.prompt.split("___");
    body = [a, mark(q.answer), b];
  } else if (q.kind === "cloze") body = q.prompt.split(/\[([^\]]*)\]/).map((t, i) => (i % 2 ? mark(t) : t));
  else if (q.kind === "true_false") body = q.answer === "Richtig" ? [q.prompt, " ", mark("Stimmt.")] : [mark("Falsch:"), ` „${q.prompt}“`, q.why ? ` ${q.why}` : ""];
  else if (q.kind === "fact") body = [q.prompt]; // Prinzip hinter einer Anwendungsfrage, ohne das Beispiel
  else body = [q.prompt, " ", mark(q.answer)];
  return h("p.sa.sa-stolper", body);
}

function chainEl(steps, wrong) {
  return h(`ol.sa.sa-chain${wrong ? ".is-wrong" : ""}`, steps.map((s) => h("li", s)));
}

function matrixEl(u, q) {
  const n = q.groups.length === 4 ? 2 : q.groups.length;
  return h(
    `div.sa.sa-matrix${q.wrong ? ".is-wrong" : ""}`,
    h("p.sa-ftitle", u.title),
    h("div.sa-grid", { style: { "--n": String(n) } }, q.groups.map((g) => h("div", h("b", g.name), g.items.map((i) => h("span", i))))),
  );
}

/** Grafik wie in der Lösung: jede Beschriftung steht wieder an ihrer Stelle im Bild (dort hat der Import sie übermalt). */
function figureEl(u, q, size) {
  return h(
    `figure.sa.sa-fig${q.wrong ? ".is-wrong" : ""}`,
    h("figcaption.sa-ftitle", u.title),
    h(
      "div.sa-fig-img",
      { style: { "--ar": String(size.w / size.h) } },
      h("img", { src: q.image, alt: `Grafik zu ${u.title}` }),
      q.spots.map((sp) =>
        h("span.sa-lbl", { style: { left: `${sp.x * 100}%`, top: `${sp.y * 100}%`, width: `${sp.w * 100}%`, height: `${sp.h * 100}%`, "--h": String(sp.h) } }, h("span", sp.label)),
      ),
    ),
  );
}

/** Zum Streichen: Schlüssel und Name am Element. Die geklonten Spalten der Vorschau erben das. */
function strikable(el, key, label, what) {
  el.dataset.key = key;
  el.dataset.label = label;
  el.tabIndex = 0;
  el.setAttribute("role", "button");
  el.setAttribute("aria-label", `${what} „${label}“ streichen`);
  return el;
}

const short = (t, n = 48) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

/**
 * Bausteine („Atome“) in Lesereihenfolge: selbst ergänzte Themen, dann Prüfungsthemen in Kursreihenfolge, dann der übrige Stoff.
 * `prio`: Ergänztes vor Prüfungsstoff vor dem Rest; darin Titel vor Stolperstellen vor KI-Punkten und Grafiken vor Begriffen; innerhalb einer Stufe die unsicherere Einheit.
 * `keep`: nicht allein unten in der Spalte stehen lassen. `float`: Grafik oder Matrix, darf in die nächste Spalte rutschen.
 * Gestrichen (`struck`): ein Titelschlüssel „u:…“/„x:…“ nimmt das ganze Thema raus, jeder andere nur seinen Baustein.
 */
function atomsOf(units, sizes, extras = [], struck = new Set()) {
  const atoms = [];
  const added = extras
    .filter((x) => x.points && (x.points.kern || x.points.punkte.length || x.points.folge.length))
    .map((x) => ({ id: `x:${x.topic}`, title: x.topic, core: true, extra: true, weak: 1, points: x.points, terms: [], questions: [] }));
  for (const u of [...added, ...[...units].sort((a, b) => b.core - a.core)]) {
    const unitKey = u.extra ? u.id : `u:${u.id}`;
    if (struck.has(unitKey)) continue;
    const base = (u.extra ? 20 : u.core ? 10 : 0) + u.weak;
    // Nur Titel und Kernsatz der KI: die Zusammenfassung der Einheit beschreibt das Material („Dieses Material erklärt …“)
    const headEl = strikable(h("div.sa.sa-head", h("h2", u.title), u.points?.kern ? h("p.sa-kern", u.points.kern) : null), unitKey, u.title, "Thema");
    const head = { el: headEl, unit: u.id, core: u.core, prio: base + 5, kind: "head", keep: true };
    head.cont = strikable(h("p.sa.sa-cont", `${u.title} (Forts.)`), unitKey, u.title, "Thema");
    atoms.push(head);
    const put = (el, tier, float = false) => {
      const text = el.textContent.trim();
      const key = `${unitKey}|${el.className}|${text.slice(0, 120)}`;
      if (!struck.has(key)) atoms.push({ el: strikable(el, key, short(text), "Baustein"), unit: u.id, core: u.core, prio: base + tier, head, float });
    };
    for (const q of u.questions) if (!STRUCT.has(q.kind)) put(stolperEl(q), 4);
    (u.points?.punkte ?? []).forEach((t, i) => put(h("p.sa.sa-point", t), i < 3 ? 3 : 2));
    // Ein geprüfter Ablauf aus den Fragen schlägt den der KI
    if (u.points?.folge?.length && !u.questions.some((q) => q.kind === "order")) put(chainEl(u.points.folge, false), 2);
    for (const q of u.questions) {
      if (q.kind === "label" && sizes.has(q.image) && q.spots.length) put(figureEl(u, q, sizes.get(q.image)), q.wrong ? 4 : 3, true);
      else if (q.kind === "sort" && q.groups.length) put(matrixEl(u, q), q.wrong ? 4 : 2, true);
      else if (q.kind === "order" && q.options.length) put(chainEl(q.options, q.wrong), q.wrong ? 4 : 2);
    }
    // Dopplungen mit Punkten, Stolperstellen und anderen Einheiten hat der Kern schon entfernt (api::sheet_dedupe)
    u.terms.forEach((t, i) => put(h("p.sa.sa-term", h("b", t.term), " ", t.definition), i < 3 ? 2 : 1));
  }
  return atoms;
}

function headerEl(fields) {
  const shown = fields.filter((f) => f.label.trim() || f.value.trim());
  if (!shown.length) return null;
  return h(
    "header.sheet-head",
    shown.map((f) => h("span.sh-field", f.label.trim() ? h("span.sh-label", f.label.trim()) : null, f.value.trim() ? h("span.sh-value", f.value.trim()) : h("span.sh-line"))),
  );
}

// ---------- Satz ----------

/** Unsichtbare Seite in echter Größe: misst Spaltenhöhe und die Höhe jedes Bausteins je Schriftgröße. */
function measurer(atoms, fields) {
  const col = h("div.sheet-col");
  const page = h("section.sheet-page", headerEl(fields), h("div.sheet-cols", col));
  const root = h("div.sheet-measure", { "aria-hidden": "true" }, page);
  document.body.append(root);
  const conts = atoms.filter((a) => a.cont).map((a) => a.cont);
  const cache = new Map();
  const apply = (s) => {
    const k = s <= S_WIDE ? 3 : 2;
    page.style.setProperty("--s", `${s}pt`);
    page.style.setProperty("--k", String(k));
    return k;
  };
  return {
    page,
    apply,
    at(s) {
      if (cache.has(s)) return cache.get(s);
      const k = apply(s);
      col.replaceChildren();
      const H = col.getBoundingClientRect().height;
      page.style.setProperty("--fig-max", `${(H * 0.42).toFixed(1)}px`);
      col.append(...atoms.map((a) => a.el), ...conts);
      const m = {
        s,
        k,
        H,
        figMax: H * 0.42,
        hs: new Map(atoms.map((a) => [a, a.el.getBoundingClientRect().height])),
        ch: new Map(conts.map((c) => [c, c.getBoundingClientRect().height])),
        gapIn: s * PT * 0.3,
        gapOut: s * PT * 1.1,
      };
      cache.set(s, m);
      return m;
    },
    done: () => root.remove(),
  };
}

/**
 * Bausteine der Reihe nach in Spalten der Höhe `m.H` legen. Passt eine Grafik nicht mehr, wartet sie, und Text füllt die Lücke;
 * sie kommt, sobald wieder Platz ist. Geht eine Einheit in der nächsten Spalte weiter, steht ihr Titel dort klein noch einmal.
 */
function pack(list, m) {
  const cols = [];
  let col;
  let y;
  let prev;
  const open = () => {
    col = [];
    cols.push(col);
    y = 0;
    prev = null;
  };
  const gap = (a) => (!prev ? 0 : a.unit === prev.unit ? m.gapIn : m.gapOut);
  const room = (need) => y + need <= m.H + 0.5;
  const place = (a, el, hgt) => {
    const g = gap(a);
    col.push({ el, g, h: hgt, unit: a.unit });
    y += g + hgt;
    prev = a;
  };
  const waiting = [];
  const flush = () => {
    for (let i = 0; i < waiting.length; ) {
      const f = waiting[i];
      if (room(gap(f) + m.hs.get(f))) {
        place(f, f.el, m.hs.get(f));
        waiting.splice(i, 1);
      } else i++;
    }
  };
  let lastText = null;
  open();
  list.forEach((a, i) => {
    const ha = m.hs.get(a);
    if (a.float) {
      if (!waiting.length && room(gap(a) + ha)) place(a, a.el, ha);
      else waiting.push(a);
      return;
    }
    const next = a.keep ? list[i + 1] : null;
    const need = gap(a) + ha + (next && next.unit === a.unit && !next.float ? m.gapIn + m.hs.get(next) : 0);
    if (!room(need) && col.length) {
      open();
      if (lastText?.unit === a.unit && a.head) place(a.head, a.head.cont, m.ch.get(a.head.cont));
    }
    place(a, a.el, ha);
    lastText = a;
    flush();
  });
  while (waiting.length) {
    open();
    const n = waiting.length;
    flush();
    if (waiting.length === n) {
      const f = waiting.shift(); // höher als eine Spalte: allein, unten abgeschnitten
      place(f, f.el, m.hs.get(f));
    }
  }
  return cols;
}

/**
 * Was kommt drauf, wie groß? 1. größte Schrift (bis S_PREF), bei der der ganze Prüfungsstoff auf N Seiten passt;
 * 2. nach Wichtigkeit auffüllen, solange es passt (zuletzt kleine Begriffe, die Lücken stopfen);
 * 3. bleibt Platz, mit derselben Auswahl die Schrift vergrößern, bis die Seiten voll sind: erst mit drei Spalten,
 *    dann (sehr wenig Stoff) mit zwei breiteren. Getrennt gesucht, weil der Wechsel auf zwei Spalten Platz kostet.
 */
function choose(atoms, meas, N) {
  const ordered = (set) => atoms.filter((a) => set.has(a));
  const fits = (set, m) => pack(ordered(set), m).length <= N * m.k;
  const largest = (lo, hi, ok) => {
    let a = SIZES.indexOf(lo);
    let b = SIZES.indexOf(hi);
    if (!ok(SIZES[a])) return SIZES[a];
    while (a < b) {
      const mid = Math.ceil((a + b) / 2);
      if (ok(SIZES[mid])) a = mid;
      else b = mid - 1;
    }
    return SIZES[a];
  };
  const core = new Set(atoms.filter((a) => a.core));
  let s = largest(S_MIN, S_PREF, (x) => fits(core, meas.at(x)));
  let m = meas.at(s);
  let set = new Set();
  for (const a of [...atoms].sort((x, y) => y.prio - x.prio)) {
    if (set.has(a)) continue;
    const trial = new Set(set).add(a);
    if (a.head) trial.add(a.head);
    if (fits(trial, m)) set = trial;
  }
  const ok = (x) => fits(set, meas.at(x));
  s = largest(s, S_WIDE, ok);
  const wide = SIZES[SIZES.indexOf(S_WIDE) + 1];
  if (s === S_WIDE && ok(wide)) s = largest(wide, S_MAX, ok);
  m = meas.at(s);
  return { m, cols: pack(ordered(set), m), dropped: atoms.some((a) => a.core && !set.has(a)) };
}

/**
 * Rest einer Spalte auf alle Abstände verteilen, zwischen Einheiten dreimal so viel wie innerhalb.
 * Bei vielen Bausteinen sind das Bruchteile einer Zeile; gedeckelt, damit eine fast leere Spalte nicht auseinanderfällt.
 */
function columnEl(col, m) {
  const used = col.reduce((t, x) => t + x.g + x.h, 0);
  const weight = col.map((x, i) => (i === 0 ? 0 : x.unit !== col[i - 1].unit ? 3 : 1));
  const total = weight.reduce((t, w) => t + w, 0);
  const each = total ? Math.min(Math.max(0, m.H - used - 1) / total, m.s * PT * 1.22 * 0.8) : 0;
  return h(
    "div.sheet-col",
    col.map((x, i) => {
      const el = x.el.cloneNode(true);
      el.style.marginTop = `${(x.g + weight[i] * each).toFixed(2)}px`;
      return el;
    }),
  );
}

let fontsReady;
async function typeset(units, N, fields, sizes, extras, struck) {
  fontsReady ??= Promise.all(["400 10pt Figtree", "700 10pt Figtree", "700 10pt Bricolage"].map((f) => document.fonts.load(f))).then(() => document.fonts.ready);
  await fontsReady;
  const atoms = atomsOf(units, sizes, extras, struck);
  if (!atoms.length) return null;
  const meas = measurer(atoms, fields);
  try {
    const { m, cols, dropped } = choose(atoms, meas, N);
    meas.apply(m.s);
    meas.page.style.setProperty("--fig-max", `${m.figMax.toFixed(1)}px`);
    const colEls = cols.map((c) => columnEl(c, m));
    const style = { "--s": `${m.s}pt`, "--k": String(m.k), "--fig-max": `${m.figMax.toFixed(1)}px` };
    const pages = Array.from({ length: N }, (_, p) => h("section.sheet-page", { style }, headerEl(fields), h("div.sheet-cols", colEls.slice(p * m.k, (p + 1) * m.k))));
    const used = cols.reduce((t, c) => t + c.reduce((u, x) => u + x.g + x.h, 0), 0);
    return { pages, dropped, fill: used / (N * m.k * m.H) };
  } finally {
    meas.done();
  }
}
