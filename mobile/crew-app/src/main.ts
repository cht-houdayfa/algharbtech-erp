// The crew app's screens: the school's address, sign-in, the bus's trips of the day and the trip in progress.
// The position itself is taken and sent by the phone (tracker.ts), also when this screen is closed.
import { bus, login, logout, verifyCode, type LoginReply } from "./api";
import { DICTS, deviceLang, fill, isLang, LANG_NAMES, LANGS, type Dict, type Lang } from "./i18n";
import { markLocally, nextMark } from "./marks";
import { deliverMarks, keepMark, pendingMarks, type PendingMark } from "./outbox";
import { schoolLabel, schoolOrigin } from "./school";
import { CrewTracker, type TrackerStatus } from "./tracker";
import type { Info, Mark, Run, Trip } from "./types";

type Screen = "school" | "login" | "totp" | "trips";
const state = {
  screen: "school" as Screen,
  lang: "ar" as Lang,
  base: null as string | null,
  token: null as string | null,
  name: "",
  pending: "",          // half-done sign-in waiting for the authenticator code
  info: null as Info | null,
  tracker: null as TrackerStatus | null,
  notice: "",
  error: "",
  busy: false,
  loginValue: "",
};

const app = document.getElementById("app")!;
const t = (): Dict => DICTS[state.lang];

// ------------------------------------------------------------------ tiny DOM helper

type Child = Node | string | null | false | undefined;
function h(tag: string, attrs: Record<string, unknown> = {}, ...children: (Child | Child[])[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on") && typeof value === "function") el.addEventListener(key.slice(2), value as EventListener);
    else if (key === "class") el.className = String(value);
    else el.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children.flat()) if (child) el.append(child);
  return el;
}
const bdi = (text: string) => h("bdi", {}, text);
const clock = (ms: number) =>
  new Intl.DateTimeFormat(`${state.lang === "ar" ? "ar-MA" : state.lang}-u-nu-latn`, { hour: "2-digit", minute: "2-digit" }).format(ms);

// ------------------------------------------------------------------ session

async function saveSession(values: { base?: string | null; token?: string | null; lang?: Lang }) {
  await CrewTracker.setSession(values);
}

function loginError(reply: LoginReply): string {
  if (reply.ok) return "";
  const e = t().login.errors;
  switch (reply.error) {
    case "invalid": return e.invalid;
    case "invalidCode": return e.invalidCode;
    case "missing": return e.missing;
    case "locked": return fill(e.locked, { n: reply.minutes ?? 15 });
    case "expired": return e.expired;
    case "notCrew": return e.notCrew;
    case "offline": return t().errors.offline;
    default: return t().errors.unavailable;
  }
}

async function signedIn(reply: LoginReply) {
  if (!reply.ok) return;
  state.token = reply.token;
  state.name = reply.name;
  state.pending = "";
  await saveSession({ token: reply.token });
  await loadInfo();
}

/** The school ended the session (or it expired): back to sign-in; the phone keeps what it has not sent yet. */
async function sessionLost() {
  state.token = null;
  state.info = null;
  state.screen = "login";
  state.notice = t().account.signedOut;
  await saveSession({ token: null });
  render();
}

// ------------------------------------------------------------------ data

async function loadInfo() {
  if (!state.base || !state.token) return;
  state.busy = true;
  render();
  const reply = await bus<Info>(state.base, state.token, state.lang, { op: "info" });
  state.busy = false;
  if (!reply.ok && reply.error === "session") return sessionLost();
  if (reply.ok) {
    state.info = reply.result;
    state.error = "";
  } else {
    state.error = reply.error === "offline" ? t().errors.offline : reply.message ?? t().errors.unavailable;
  }
  state.screen = "trips";
  state.tracker = await CrewTracker.status();
  render();
}

const running = (): Trip | null => state.info?.trips.find((x) => x.run?.state === "running") ?? null;

async function share(trip: Trip, run: Run) {
  const n = t().notification;
  const result = await CrewTracker.start({
    runId: run.id, channel: n.channel, title: fill(n.title, { route: trip.route_name }), text: n.text,
  });
  state.error = result.started ? "" : t().run.permission;
  state.tracker = await CrewTracker.status();
}

async function startTrip(trip: Trip) {
  if (!state.base || !state.token) return;
  state.busy = true;
  render();
  const reply = await bus<Run>(state.base, state.token, state.lang, { op: "start", trip_id: trip.id });
  state.busy = false;
  if (!reply.ok) {
    if (reply.error === "session") return sessionLost();
    state.error = reply.error === "offline" ? t().errors.offline : reply.message ?? t().errors.generic;
    return render();
  }
  if (state.info) {
    state.info.trips = state.info.trips.map((x) =>
      x.id === trip.id ? { ...x, run: reply.result } : x.run?.state === "running" ? { ...x, run: { ...x.run, state: "done" } } : x);
  }
  await share(trip, reply.result);
  render();
  window.scrollTo({ top: 0 });
}

async function finishTrip(trip: Trip) {
  if (!trip.run || !state.base || !state.token || !window.confirm(t().run.confirmFinish)) return;
  state.busy = true;
  render();
  await CrewTracker.flush(); // the last positions go first
  await sendMarks();
  const reply = await bus<Run>(state.base, state.token, state.lang, { op: "finish", run_id: trip.run.id });
  state.busy = false;
  if (!reply.ok) {
    if (reply.error === "session") return sessionLost();
    state.error = reply.error === "offline" ? t().errors.offline : reply.message ?? t().errors.generic;
    return render();
  }
  await CrewTracker.stop();
  await loadInfo();
}

async function sendMark(item: PendingMark): Promise<"sent" | "refused" | "offline"> {
  if (!state.base || !state.token) return "offline";
  const reply = await bus(state.base, state.token, state.lang, { op: "mark", ...item });
  if (reply.ok) return "sent";
  if (reply.error === "offline" || reply.error === "unavailable" || reply.error === "session" || reply.error === "busy") return "offline";
  return "refused";
}

async function sendMarks() {
  if (pendingMarks(localStorage).length) await deliverMarks(localStorage, sendMark);
}

async function mark(trip: Trip, pupilId: number, value: Mark) {
  if (!trip.run) return;
  const index = trip.pupils.findIndex((p) => p.id === pupilId);
  if (index < 0) return;
  const next = nextMark(trip.pupils[index], value);
  const at = Date.now() / 1000;
  trip.pupils[index] = markLocally(trip.pupils[index], next, at);
  render();
  const item: PendingMark = { run_id: trip.run.id, student_id: pupilId, mark: next, at };
  await sendMarks(); // older marks first, so the newest one wins
  const result = pendingMarks(localStorage).length ? "offline" : await sendMark(item);
  if (result === "offline") keepMark(localStorage, item);
  if (result === "refused") state.error = t().errors.generic;
  render();
}

/** Arrival at school: every pupil still on the bus gets off now. One call when the network is there; otherwise each
 * pupil's drop-off is kept on the phone, with this time, and sent later. */
async function dropAll(trip: Trip) {
  if (!trip.run || !state.base || !state.token) return;
  const onBoard = trip.pupils.filter((p) => p.mark === "boarded");
  if (!onBoard.length || !window.confirm(fill(t().run.dropAllConfirm, { n: onBoard.length }))) return;
  const at = Date.now() / 1000;
  trip.pupils = trip.pupils.map((p) => (p.mark === "boarded" ? markLocally(p, "dropped", at) : p));
  render();
  await sendMarks();
  const reply = pendingMarks(localStorage).length ? null : await bus(state.base, state.token, state.lang, { op: "drop_all", run_id: trip.run.id, at });
  if (!reply || (!reply.ok && (reply.error === "offline" || reply.error === "unavailable" || reply.error === "session" || reply.error === "busy"))) {
    for (const p of onBoard) keepMark(localStorage, { run_id: trip.run.id, student_id: p.id, mark: "dropped", at });
  } else if (!reply.ok) {
    state.error = reply.message ?? t().errors.generic;
  }
  render();
}

async function stopHere(trip: Trip, stopId: number) {
  const s = state.tracker;
  if (!trip.run || !state.base || !state.token) return;
  if (!s || s.lat === null || s.lon === null || Date.now() - s.fixAt > 60_000) {
    state.error = t().run.noFix;
    return render();
  }
  const reply = await bus<{ lat: number; lon: number }>(state.base, state.token, state.lang,
    { op: "stop_here", run_id: trip.run.id, stop_id: stopId, lat: s.lat, lon: s.lon, accuracy: s.accuracy });
  if (!reply.ok) {
    if (reply.error === "session") return sessionLost();
    state.error = reply.error === "offline" ? t().errors.offline : reply.message ?? t().errors.generic;
  } else {
    state.error = "";
    state.notice = t().run.stopSaved;
    trip.stops = trip.stops.map((x) => (x.id === stopId ? { ...x, lat: reply.result.lat, lon: reply.result.lon } : x));
  }
  render();
}

async function signOut() {
  if (!window.confirm(t().account.confirmSignOut)) return;
  await CrewTracker.stop();
  if (state.base && state.token) await logout(state.base, state.token);
  state.token = null;
  state.info = null;
  state.screen = "login";
  await saveSession({ token: null });
  render();
}

// ------------------------------------------------------------------ screens

function header() {
  const k = t();
  return h("header", { class: "bar" },
    h("strong", {}, k.appTitle),
    h("label", { class: "lang" }, h("span", { class: "sr" }, k.language),
      h("select", {
        onchange: async (e: Event) => {
          const value = (e.target as HTMLSelectElement).value;
          if (!isLang(value)) return;
          state.lang = value;
          await saveSession({ lang: value });
          render();
        },
      }, LANGS.map((l) => h("option", { value: l, selected: l === state.lang }, LANG_NAMES[l])))));
}

function alerts() {
  return [
    state.error && h("p", { class: "alert", role: "alert" }, state.error),
    state.notice && h("p", { class: "note", role: "status" }, state.notice),
  ];
}

function schoolScreen() {
  const k = t().school;
  return h("form", {
    class: "card",
    onsubmit: async (e: Event) => {
      e.preventDefault();
      const value = (new FormData(e.target as HTMLFormElement).get("school") ?? "").toString();
      const origin = schoolOrigin(value);
      if (!origin) {
        state.error = k.invalid;
        return render();
      }
      state.base = origin;
      state.error = "";
      state.screen = "login";
      await saveSession({ base: origin });
      render();
    },
  },
  h("h1", {}, k.title), h("p", { class: "muted" }, k.intro),
  h("label", {}, k.label, h("input", { name: "school", dir: "ltr", autocomplete: "off", autocapitalize: "none", spellcheck: "false", required: true, value: state.base ? schoolLabel(state.base) : "" })),
  h("button", { class: "primary" }, k.next));
}

function loginScreen() {
  const k = t().login;
  const totp = state.screen === "totp";
  return h("form", {
    class: "card",
    onsubmit: async (e: Event) => {
      e.preventDefault();
      if (!state.base || state.busy) return;
      const form = new FormData(e.target as HTMLFormElement);
      state.busy = true;
      state.error = "";
      state.notice = "";
      render();
      let reply: LoginReply;
      if (totp) {
        reply = await verifyCode(state.base, state.pending, String(form.get("code") ?? ""));
      } else {
        state.loginValue = String(form.get("login") ?? "").trim();
        reply = await login(state.base, state.loginValue, String(form.get("password") ?? ""));
      }
      state.busy = false;
      if (reply.ok) return signedIn(reply);
      if (reply.step === "totp" && reply.pending) {
        state.pending = reply.pending;
        state.screen = "totp";
      } else {
        state.error = loginError(reply);
        if (reply.error === "expired") state.screen = "login";
      }
      render();
    },
  },
  h("h1", {}, k.title),
  h("p", { class: "muted" }, k.intro, " ", h("span", { dir: "ltr" }, state.base ? schoolLabel(state.base) : "")),
  totp
    ? h("label", {}, k.code, h("input", { name: "code", inputmode: "numeric", autocomplete: "one-time-code", maxlength: 6, dir: "ltr", required: true }))
    : [
      h("label", {}, k.login, h("input", { name: "login", dir: "ltr", autocomplete: "username", autocapitalize: "none", required: true, value: state.loginValue })),
      h("label", {}, k.password, h("input", { name: "password", type: "password", dir: "ltr", autocomplete: "current-password", required: true })),
    ],
  h("button", { class: "primary", disabled: state.busy }, totp ? k.verify : k.submit),
  h("button", {
    type: "button", class: "link",
    onclick: () => { state.screen = "school"; state.error = ""; render(); },
  }, t().school.change));
}

function tripCard(trip: Trip) {
  const k = t();
  const runState = trip.run?.state;
  return h("li", { class: "trip" },
    h("div", {},
      h("strong", {}, k.directions[trip.direction], " · ", bdi(trip.route_name)),
      h("p", { class: "muted" }, trip.start && h("span", { dir: "ltr" }, `${trip.start}–${trip.end}`), trip.start && " · ",
        fill(k.trips.pupilsN, { n: trip.pupils.length }))),
    runState === "running" ? h("span", { class: "badge live" }, k.run.running)
      : h("button", { class: runState === "done" ? "secondary" : "primary", disabled: state.busy, onclick: () => void startTrip(trip) },
        runState === "done" ? k.trips.restart : k.trips.start),
    runState === "done" && h("span", { class: "badge" }, k.trips.done));
}

function trackerLine() {
  const k = t().run;
  const s = state.tracker;
  const bits: (string | Node)[] = [];
  if (!s || s.fixAt === 0 || s.lat === null) bits.push(k.gpsWaiting);
  else bits.push(fill(k.gpsOk, { m: s.accuracy ?? "?" }));
  if (s?.sentAt) bits.push(" · ", fill(k.sentAt, { time: clock(s.sentAt) }));
  return h("span", { id: "tracker" }, ...bits);
}

function runView(trip: Trip) {
  const k = t();
  const run = trip.run!;
  const s = state.tracker;
  const here = s?.runId === run.id;
  const marks: Mark[] = ["boarded", "dropped", "absent"];
  const morning = trip.direction === "to_school";
  const label = (m: Mark) => (m === "dropped" && morning ? k.marks.atSchool : k.marks[m]);
  const onBoard = trip.pupils.filter((p) => p.mark === "boarded").length;
  const droppedN = trip.pupils.filter((p) => p.mark === "dropped").length;
  const at = (iso: string | null | undefined) => (iso ? clock(Date.parse(iso)) : "");
  const kept = pendingMarks(localStorage).length;
  const groups = [...trip.stops, { id: 0, name: k.run.noStop, time: "", lat: null, lon: null }]
    .map((stop) => ({ stop, pupils: trip.pupils.filter((p) => (p.stop_id ?? 0) === stop.id) }))
    .filter((g) => g.stop.id !== 0 || g.pupils.length > 0);
  return h("section", { class: "run" },
    h("div", { class: "card live" },
      h("p", { class: "eyebrow" }, k.run.running),
      h("h2", {}, k.directions[trip.direction], " · ", bdi(trip.route_name)),
      here
        ? h("p", { class: "muted" }, k.run.background)
        : h("div", { class: "warn" }, h("p", {}, k.run.notShared),
          h("button", { class: "primary", onclick: async () => { await share(trip, run); render(); } }, k.run.shareHere)),
      s?.error === "permission" || state.error === k.run.permission
        ? h("button", { class: "secondary", onclick: () => void CrewTracker.openSettings() }, k.run.openSettings) : null,
      h("dl", {},
        h("dt", {}, k.run.position), h("dd", {}, trackerLine()),
        h("dt", {}, k.run.onBoard), h("dd", {}, h("span", { dir: "ltr" }, `${onBoard} / ${trip.pupils.length}`),
          droppedN ? h("span", { class: "muted" }, " · ", fill(k.run.droppedN, { n: droppedN })) : null)),
      morning && onBoard ? h("button", { class: "primary", disabled: state.busy, onclick: () => void dropAll(trip) },
        fill(k.run.dropAll, { n: onBoard })) : null,
      here && s && s.pending > 1 ? h("p", { class: "muted", id: "pending" }, fill(k.run.pending, { n: s.pending })) : null,
      kept ? h("p", { class: "muted" }, fill(k.marks.kept, { n: kept })) : null),
    h("ol", { class: "stops" }, groups.map((g, i) => h("li", { class: "card" },
      h("div", { class: "stop-head" },
        h("h3", {}, g.stop.id !== 0 ? `${i + 1}. ` : "", bdi(g.stop.name), g.stop.time && h("span", { class: "muted", dir: "ltr" }, g.stop.time)),
        g.stop.id !== 0 && h("button", { class: "link", onclick: () => void stopHere(trip, g.stop.id) },
          g.stop.lat !== null ? k.run.stopAgain : k.run.stopHere)),
      g.pupils.length === 0 ? h("p", { class: "muted" }, "—") : h("ul", { class: "pupils" }, g.pupils.map((p) => h("li", {},
        h("div", { class: `pupil${p.skip && !p.mark ? " skipped" : ""}` },
          h("span", {}, bdi(p.name), h("small", { class: "muted" }, " · ", bdi(p.class_name)),
            p.time && p.time !== g.stop.time ? h("small", { class: "muted" }, " · ", fill(k.trips.ownTime, { time: "" }), h("span", { dir: "ltr" }, p.time)) : null,
            p.boarded_at || p.dropped_at ? h("small", { class: "times" },
              p.boarded_at ? [k.run.gotOn, " ", h("span", { dir: "ltr" }, at(p.boarded_at))] : null,
              p.boarded_at && p.dropped_at ? " · " : null,
              p.dropped_at ? [k.run.gotOff, " ", h("span", { dir: "ltr" }, at(p.dropped_at))] : null) : null,
            p.skip ? h("span", { class: "badge skip" }, k.trips.notRiding[p.skip]) : null,
            p.changed ? h("span", { class: "badge changed" }, k.trips.changedToday, p.note ? [" · ", bdi(p.note)] : null) : null,
            p.health && p.health.length ? h("span", { class: `badge health${p.severe ? " severe" : ""}` }, "⚕ ", p.health.join(" · ")) : null,
            p.emergency_phone && p.emergency_phone !== p.guardian_phone
              ? h("a", { class: "emergency", href: `tel:${p.emergency_phone}` }, k.run.emergency, " ", h("span", { dir: "ltr" }, p.emergency_phone)) : null),
          p.guardian_phone && h("a", { class: "call", href: `tel:${p.guardian_phone}`, "aria-label": `${k.run.call} ${p.guardian_name}` }, k.run.call)),
        h("div", { class: "marks" }, marks.map((m) => h("button", {
          class: `mark ${p.mark === m ? (m === "absent" ? "on absent" : "on") : ""}`,
          "aria-pressed": p.mark === m ? "true" : "false",
          onclick: () => void mark(trip, p.id, m),
        }, label(m)))))))))),
    h("button", { class: "danger", disabled: state.busy, onclick: () => void finishTrip(trip) }, k.run.finish));
}

function tripsScreen() {
  const k = t();
  const info = state.info;
  const current = running();
  return h("div", { class: "stack" },
    info && h("p", { class: "muted who" }, fill(k.account.signedIn, { name: state.name || info.bus.driver, school: info.school }), " · ", bdi(info.bus.name)),
    current?.run ? runView(current) : h("p", { class: "card muted" }, k.trips.pick),
    h("section", {},
      h("div", { class: "row" }, h("h2", {}, k.trips.title, info ? h("span", { class: "muted", dir: "ltr" }, info.date) : ""),
        h("button", { class: "link", disabled: state.busy, onclick: () => void loadInfo() }, k.trips.refresh)),
      info && info.trips.length === 0 ? h("p", { class: "card muted" }, info.day_off ? fill(k.trips.dayOff, { name: info.day_off }) : k.trips.none) : null,
      info ? h("ul", { class: "trips" }, info.trips.map(tripCard)) : null),
    h("button", { class: "link", onclick: () => void signOut() }, k.account.signOut));
}

function render() {
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === "ar" ? "rtl" : "ltr";
  document.title = t().appTitle;
  const body = state.screen === "school" ? schoolScreen()
    : state.screen === "trips" ? tripsScreen()
      : loginScreen();
  app.replaceChildren(header(), h("div", { class: "page" }, ...alerts(), body));
}

/** Every 5 s while a trip runs: the phone's position and what is still to send (only that line is redrawn). */
async function refreshTracker() {
  if (state.screen !== "trips" || !running()) return;
  state.tracker = await CrewTracker.status();
  if (state.tracker.error === "session") return sessionLost();
  if (state.tracker.error === "finished" && !state.tracker.runId) return loadInfo(); // ended elsewhere
  document.getElementById("tracker")?.replaceWith(trackerLine());
}

async function boot() {
  const saved = await CrewTracker.getSession();
  state.lang = isLang(saved.lang) ? saved.lang : deviceLang(navigator.languages ?? [navigator.language]);
  state.base = saved.base;
  state.token = saved.token;
  if (state.base && state.token) await loadInfo();
  else {
    state.screen = state.base ? "login" : "school";
    render();
  }
  setInterval(() => void refreshTracker(), 5000);
  setInterval(() => void sendMarks().then(() => undefined), 15000);
  window.addEventListener("online", () => void sendMarks().then(() => CrewTracker.flush()));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.screen === "trips") void loadInfo();
  });
}

void boot();
