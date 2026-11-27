// Hilfsblatt: ein Zettel, den man in die Prüfung mitnehmen darf, genau so viele Seiten lang wie gewählt.
// Was draufkommt, entscheidet der Code: zuerst die Prüfungsthemen, darin zuerst, was ich zuletzt falsch hatte oder nie geübt habe.
// Die KI schreibt nur Kurztexte je Einheit (der Kern prüft sie am Material). Gesetzt wird durch Messen und Packen:
// größte Schrift, bei der der Prüfungsstoff passt, dann nach Wichtigkeit auffüllen, bis jede Spalte voll ist.
import { call } from "./api.js";
import { h, icon, pref, segmented } from "./ui.js";
import { state, subscribe } from "./state.js";
import { fail } from "./report.js";

const PAGES = [1, 2, 3, 4];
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
  let stopped = false;

  const preview = h("div.sheet-pages", { role: "region", "aria-label": "Vorschau des Hilfsblatts" });
  const progress = h("div");
  const fitHint = h("p.hint", { role: "status" });
  const fieldList = h("div.sheet-fields");

  let seq = 0;
  async function draw() {
    const mine = ++seq;
    const out = await typeset(data.units, pages, fields, sizes);
    if (mine !== seq || stopped) return;
    if (!out) {
      preview.replaceChildren(h("p.muted", data.pending ? "Die KI bereitet den Kurs noch vor. Das Hilfsblatt füllt sich, sobald die ersten Einheiten fertig sind." : "In diesem Kurs gibt es noch nichts für das Hilfsblatt."));
      fitHint.textContent = "";
      return;
    }
    preview.replaceChildren(...out.pages);
    zoom();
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

  // Vorschau auf Bildschirmbreite verkleinern (gedruckt wird immer in echter Größe)
  const zoom = () => preview.style.setProperty("zoom", String(Math.min(1, (preview.parentElement?.clientWidth || PAGE_W) / PAGE_W)));
  const resize = new ResizeObserver(zoom);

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

  // Fehlende Kurztexte der Prüfungsthemen nacheinander schreiben lassen; das Blatt wächst nach jedem mit
  let busy = false;
  async function generate() {
    if (busy || stopped || state.ai?.state !== "ready") return;
    const todo = data.units.filter((u) => u.core && !u.points).map((u) => u.id);
    if (!todo.length) return;
    busy = true;
    let failed = 0;
    let last;
    const bar = h("i", { style: { "--p": "0" } });
    const count = h("span.muted");
    progress.replaceChildren(h("div.notice", { role: "status" }, icon("sparkle"), h("b", "Die KI fasst deine Prüfungsthemen zusammen"), count, h("div.bar", bar)));
    for (const [i, id] of todo.entries()) {
      if (stopped) break;
      count.textContent = `${i + 1} von ${todo.length}. Du kannst schon drucken, die Kurztexte kommen dazu.`;
      bar.style.setProperty("--p", String(i / todo.length));
      try {
        const p = await call("sheet_part", { unitId: id });
        const u = data.units.find((x) => x.id === id);
        if (u) u.points = p;
        drawSoon(0);
      } catch (e) {
        failed++;
        last = e;
      }
    }
    busy = false;
    progress.replaceChildren();
    if (failed === todo.length && !stopped) fail(last);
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
  );

  const actions = canPrint()
    ? h(
        "div.stack",
        h("button.btn.block", { type: "button", onclick: print }, icon("file-pdf"), "Drucken oder als PDF speichern"),
        h("p.hint", "Gelb markiert ist, was du zuletzt falsch hattest. Druckt dein Browser trotzdem Datum oder Adresse an den Rand, schalte im Druckdialog „Kopf- und Fußzeilen“ aus."),
      )
    : h("div.notice", icon("file-pdf"), h("b", "Drucken geht am PC"), h("span.muted", "Öffne das Hilfsblatt in der PC-App oder im Browser über deinen Server. Die Handy-App kann nicht drucken."));

  const view = h("div.page.sheet-view", back, head, settings, progress, actions, fitHint, preview);
  resize.observe(view);

  const unsubscribe = subscribe(async (kind, id) => {
    if (kind === "ai") generate();
    // Der Hintergrund-Worker hat Kurztexte geschrieben oder Einheiten zugeordnet
    if (kind === "course-updated" && (id == null || id === courseId) && !busy) {
      try {
        data = await call("sheet", { courseId });
        sizes = await imageSizes(data.units);
      } catch {
        return;
      }
      drawSoon();
      generate();
    }
  });
  view.cleanup = () => {
    stopped = true;
    clearTimeout(drawTimer);
    resize.disconnect();
    unsubscribe();
  };

  await draw();
  generate();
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

/** Stolperstelle als fertiger Satz mit der richtigen Antwort im Textmarker. */
function stolperEl(q) {
  let body;
  if (q.kind === "fill_blank") {
    const [a, b = ""] = q.prompt.split("___");
    body = [a, mark(q.answer), b];
  } else if (q.kind === "cloze") body = q.prompt.split(/\[([^\]]*)\]/).map((t, i) => (i % 2 ? mark(t) : t));
  else if (q.kind === "true_false") body = q.answer === "Richtig" ? [q.prompt, " ", mark("Stimmt.")] : [mark("Falsch:"), ` „${q.prompt}“`, q.why ? ` ${q.why}` : ""];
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

/** Grafik mit nummerierten Punkten an den Stellen der (im Bild übermalten) Beschriftungen. Hochkant: Legende daneben mit Linien. */
function figureEl(u, q, size) {
  const ar = size.w / size.h;
  const spots = q.spots.map((s) => ({ label: s.label, x: s.x + s.w / 2, y: s.y + s.h / 2 })).sort((a, b) => a.y - b.y || a.x - b.x);
  return h(
    `figure.sa.sa-fig.${ar < 1.25 ? "side" : "below"}${q.wrong ? ".is-wrong" : ""}`,
    h("figcaption.sa-ftitle", u.title),
    h(
      "div.sa-fig-body",
      h(
        "div.sa-fig-img",
        { style: { "--ar": String(ar) } },
        h("img", { src: q.image, alt: `Grafik zu ${u.title}` }),
        spots.map((s, i) => h("span.sa-pin", { "aria-hidden": "true", style: { left: `${s.x * 100}%`, top: `${s.y * 100}%` } }, String(i + 1))),
      ),
      h("ol.sa-legend", spots.map((s) => h("li", s.label))),
    ),
  );
}

/** Linien von jedem Punkt zu seinem Legendeneintrag (nur „daneben“). Gemessen in echter Größe, daher vor dem Verkleinern. */
function leaders(fig) {
  const NS = "http://www.w3.org/2000/svg";
  const box = fig.getBoundingClientRect();
  const items = fig.querySelectorAll(".sa-legend li");
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "sa-leads");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", String(box.width));
  svg.setAttribute("height", String(box.height));
  fig.querySelectorAll(".sa-pin").forEach((pin, i) => {
    const a = pin.getBoundingClientRect();
    const b = items[i]?.getBoundingClientRect();
    if (!b) return;
    const line = document.createElementNS(NS, "line");
    const y2 = b.top + a.height / 2 - box.top;
    for (const [k, v] of Object.entries({ x1: a.right - box.left, y1: a.top + a.height / 2 - box.top, x2: b.left - box.left - 2, y2 })) line.setAttribute(k, v.toFixed(1));
    svg.append(line);
  });
  fig.append(svg);
}

/**
 * Bausteine („Atome“) in Lesereihenfolge: Prüfungsthemen in Kursreihenfolge, danach der übrige Stoff.
 * `prio`: Prüfungsstoff vor dem Rest; darin Titel vor Stolperstellen vor KI-Punkten und Grafiken vor Begriffen; innerhalb einer Stufe die unsicherere Einheit.
 * `keep`: nicht allein unten in der Spalte stehen lassen. `float`: Grafik oder Matrix, darf in die nächste Spalte rutschen.
 */
function atomsOf(units, sizes) {
  const atoms = [];
  for (const u of [...units].sort((a, b) => b.core - a.core)) {
    const base = (u.core ? 10 : 0) + u.weak;
    const head = { el: h("div.sa.sa-head", h("h2", u.title), u.points?.kern || u.summary ? h("p.sa-kern", u.points?.kern || u.summary) : null), unit: u.id, core: u.core, prio: base + 5, kind: "head", keep: true };
    head.cont = h("p.sa.sa-cont", `${u.title} (Forts.)`);
    atoms.push(head);
    const put = (el, tier, float = false) => atoms.push({ el, unit: u.id, core: u.core, prio: base + tier, head, float });
    for (const q of u.questions) if (!STRUCT.has(q.kind)) put(stolperEl(q), 4);
    (u.points?.punkte ?? []).forEach((t, i) => put(h("p.sa.sa-point", t), i < 3 ? 3 : 2));
    // Ein geprüfter Ablauf aus den Fragen schlägt den der KI
    if (u.points?.folge?.length && !u.questions.some((q) => q.kind === "order")) put(chainEl(u.points.folge, false), 2);
    for (const q of u.questions) {
      if (q.kind === "label" && sizes.has(q.image) && q.spots.length) put(figureEl(u, q, sizes.get(q.image)), q.wrong ? 4 : 3, true);
      else if (q.kind === "sort" && q.groups.length) put(matrixEl(u, q), q.wrong ? 4 : 2, true);
      else if (q.kind === "order" && q.options.length) put(chainEl(q.options, q.wrong), q.wrong ? 4 : 2);
    }
    // Beginnt ein KI-Punkt schon mit dem Begriff, steht seine Erklärung dort
    const said = (u.points?.punkte ?? []).map((t) => t.toLowerCase());
    u.terms
      .filter((t) => !said.some((p) => p.startsWith(t.term.toLowerCase())))
      .forEach((t, i) => put(h("p.sa.sa-term", h("b", t.term), " ", t.definition), i < 3 ? 2 : 1));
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
async function typeset(units, N, fields, sizes) {
  fontsReady ??= Promise.all(["400 10pt Figtree", "700 10pt Figtree", "700 10pt Bricolage"].map((f) => document.fonts.load(f))).then(() => document.fonts.ready);
  await fontsReady;
  const atoms = atomsOf(units, sizes);
  if (!atoms.length) return null;
  const meas = measurer(atoms, fields);
  try {
    const { m, cols, dropped } = choose(atoms, meas, N);
    meas.apply(m.s);
    meas.page.style.setProperty("--fig-max", `${m.figMax.toFixed(1)}px`);
    for (const fig of meas.page.querySelectorAll(".sa-fig.side")) leaders(fig);
    const colEls = cols.map((c) => columnEl(c, m));
    const style = { "--s": `${m.s}pt`, "--k": String(m.k), "--fig-max": `${m.figMax.toFixed(1)}px` };
    const pages = Array.from({ length: N }, (_, p) => h("section.sheet-page", { style }, headerEl(fields), h("div.sheet-cols", colEls.slice(p * m.k, (p + 1) * m.k))));
    const used = cols.reduce((t, c) => t + c.reduce((u, x) => u + x.g + x.h, 0), 0);
    return { pages, dropped, fill: used / (N * m.k * m.H) };
  } finally {
    meas.done();
  }
}
