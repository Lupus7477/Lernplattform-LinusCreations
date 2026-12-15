// Brücke zum Kern. Drei Wege, dieselben Befehle:
//  - Tauri-App: invoke("rpc") → Rust (lokal oder, wenn verbunden, an den eigenen Server weitergeleitet)
//  - Web-App vom eigenen Server: fetch("api/rpc/<cmd>"), Ereignisse per Server-Sent Events
//  - Entwicklung im Browser: dev/mock-tauri.js als nachgebautes __TAURI__
//  - App-Tour (?demo): derselbe Mock als __LERNPFAD_DEMO__ vor allem anderen, damit die echten Daten unberührt bleiben
const T = () => window.__LERNPFAD_DEMO__ ?? window.__TAURI__;

/** Text eines Fehlers, überall gleich (Befehle liefern Text, JS wirft Error-Objekte). */
export function message(e) {
  if (typeof e === "string") return e;
  if (e instanceof Error) return `${e.name}: ${e.message}`;
  return e?.message || String(e);
}

// Einzelne UTF-16-Hälften (kaputte PDF-Textebene, abgeschnittene Emojis) lehnt der Kern beim JSON-Lesen ab.
// Deshalb wird jeder Text vor dem Senden repariert: Paare bleiben, einzelne Hälften werden zu �.
const SURROGATES = /[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g;
const wellFormed = (s) => (s.toWellFormed ? s.toWellFormed() : s.replace(SURROGATES, (m) => (m.length === 2 ? m : "\uFFFD")));
function sanitize(v) {
  if (typeof v === "string") return wellFormed(v);
  if (Array.isArray(v)) return v.map(sanitize);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sanitize(x)]));
  return v;
}

/** Server sagt 401: Sitzung abgelaufen oder abgemeldet → main.js zeigt die Anmeldung. */
const loggedOut = () => dispatchEvent(new Event("lernpfad:logged-out"));

async function http(cmd, args, onPiece) {
  let res;
  try {
    res = await fetch(`api/rpc/${cmd}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(args),
      credentials: "same-origin",
    });
  } catch {
    throw "Der Server ist gerade nicht erreichbar.";
  }
  if (res.status === 401) {
    loggedOut();
    throw "Bitte melde dich an.";
  }
  if (res.status === 429) {
    const e = await res.json().catch(() => ({}));
    throw { locked: Number(e.retry_after || res.headers.get("retry-after") || 30), message: e.error || "Zu viele Versuche." };
  }
  if (!res.ok) {
    const body = await res.text();
    // Der eigene Server antwortet mit Text; eine HTML-Fehlerseite (Proxy: 502, 503 …) ist keine Meldung für Nutzer
    throw body && !body.trimStart().startsWith("<") ? body : `Der Server antwortet gerade nicht (Fehler ${res.status}). Versuch es gleich noch einmal.`;
  }
  if (!onPiece) return res.json();

  // NDJSON: {"t": Stück} … dann {"ok": Ergebnis} oder {"err": Meldung}
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read().catch(() => {
      throw "Die Verbindung zum Server ist abgebrochen.";
    });
    if (done) throw "Die Verbindung zum Server ist abgebrochen.";
    buf += value;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!line) continue;
      const m = JSON.parse(line);
      if ("t" in m) onPiece(m.t);
      else if ("ok" in m) return m.ok;
      else throw m.err;
    }
  }
}

/** Tauri: Fehler kommen als Text, bei Server-Verbindung auch als { auth } (Sitzung weg) oder { locked } (Sperre). */
function tauri(name, payload) {
  return T().core.invoke(name, payload).catch((e) => {
    if (e?.auth) {
      loggedOut();
      throw e.message;
    }
    throw e;
  });
}

/** Abgelehnte Befehle melden (für „Fehler melden“: letzte Fehler samt Befehl). */
function noted(cmd, p) {
  return p.catch((e) => {
    dispatchEvent(new CustomEvent("lernpfad:error", { detail: { cmd, message: message(e) } }));
    throw e;
  });
}

export function call(cmd, args = {}) {
  args = sanitize(args);
  return noted(cmd, T() ? tauri("rpc", { cmd, args }) : http(cmd, args));
}

/** Befehl mit gestreamter Antwort: `onPiece` bekommt den Text stückweise. */
export function stream(cmd, args, onPiece) {
  args = sanitize(args);
  if (!T()) return noted(cmd, http(cmd, args, onPiece));
  const ch = new (T().core.Channel)();
  ch.onmessage = onPiece;
  return noted(cmd, tauri("rpc_stream", { cmd, args, onToken: ch }));
}

let events;
export function on(event, fn) {
  if (T()) return T().event.listen(event, (e) => fn(e.payload));
  events ??= new EventSource("api/events");
  events.addEventListener(event, (e) => fn(JSON.parse(e.data)));
}
