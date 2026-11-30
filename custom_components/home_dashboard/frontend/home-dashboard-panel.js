/*
 * home-dashboard-panel — the primary "Home" dashboard (phase 2: Home status view).
 *
 * A dependency-free web component registered as a Home Assistant custom panel.
 * It renders the rules-engine entities published by the integration
 * (sensor.home_dashboard_security / _attention / _bedtime / _context) plus a few
 * raw entities (climate zones, weather station, Open-Meteo forecast), in the
 * Shades-dashboard visual family with an automatic dark variant.
 *
 * Rendering: the shell is built once; the view is re-rendered only when a
 * watched entity's state object changes (HA replaces state objects on change),
 * when the forecast subscription delivers, or on a 30 s tick (relative ages).
 *
 * Pure helpers are exported for node unit tests (tests/js).
 */

/* ------------------------------------------------------------------ pure helpers */

const BAD = new Set(["unavailable", "unknown", "", "none", undefined, null]);
export const isBad = (v) => BAD.has(v);

/** A Date, or null for missing/invalid input (never throws). */
export function safeDate(value) {
  if (value === undefined || value === null || value === "" || isBad(value)) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** YYYY-MM-DD from an input_datetime-style state ("2026-12-03" or "2026-12-03 08:00:00"). */
export function dateOnly(value) {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(value ?? ""));
  return m ? m[1] : null;
}

export function ageText(iso, now = new Date()) {
  const d = safeDate(iso);
  if (!d) return "";
  const m = Math.max(0, Math.round((now - d) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h${h < 4 && m % 60 ? ` ${m % 60} min` : ""}`;
  return `${Math.floor(h / 24)} d`;
}

export function greeting(hour) {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export function localParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hour: "numeric", minute: "numeric", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const get = (t) => Number(parts.find((p) => p.type === t)?.value);
  return { hour: get("hour"), minute: get("minute"), ymd: `${get("year")}-${String(get("month")).padStart(2, "0")}-${String(get("day")).padStart(2, "0")}` };
}

/**
 * Calendar day (YYYY-MM-DD) of a daily forecast entry. Providers such as
 * Open-Meteo write the date as UTC midnight ("2026-11-30T00:00:00+00:00"):
 * take that date as-is. Anything else is converted to the HA time zone.
 */
export function forecastDay(datetime, timeZone) {
  if (/T00:00:00(\.0+)?(\+00:00|Z)$/.test(datetime)) return datetime.slice(0, 10);
  return localParts(new Date(datetime), timeZone).ymd;
}

export function weekdayOf(ymd) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d, 12)));
}

export function rangePct(value, min = 55, max = 82) {
  return Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
}

/** Routine order for a context mode (first = primary). */
export function routineOrder(mode) {
  switch (mode) {
    case "away": return ["return_home", "lock_doors", "lights_off"];
    case "morning": return ["wake_up", "leave", "guest_wake", "movie", "lock_doors", "lights_off", "sleep"];
    case "bedtime":
    case "night":
    case "evening": return ["sleep", "movie", "lights_off", "lock_doors", "leave", "wake_up", "guest_wake"];
    default: return ["leave", "movie", "return_home", "lock_doors", "lights_off", "sleep", "wake_up", "guest_wake"];
  }
}

export const WEATHER_ICON = {
  sunny: "mdi:weather-sunny", "clear-night": "mdi:weather-night", partlycloudy: "mdi:weather-partly-cloudy",
  cloudy: "mdi:weather-cloudy", rainy: "mdi:weather-rainy", snowy: "mdi:weather-snowy", "snowy-rainy": "mdi:weather-snowy-rainy",
  pouring: "mdi:weather-pouring", fog: "mdi:weather-fog", windy: "mdi:weather-windy", "windy-variant": "mdi:weather-windy-variant",
  lightning: "mdi:weather-lightning", "lightning-rainy": "mdi:weather-lightning-rainy", hail: "mdi:weather-hail", exceptional: "mdi:alert-circle-outline",
};
export const WEATHER_NAME = {
  sunny: "Sunny", "clear-night": "Clear", partlycloudy: "Partly cloudy", cloudy: "Cloudy", rainy: "Rain", snowy: "Snow",
  "snowy-rainy": "Sleet", pouring: "Heavy rain", fog: "Fog", windy: "Windy", "windy-variant": "Windy", lightning: "Storms",
  "lightning-rainy": "Storms", hail: "Hail", exceptional: "Unusual",
};

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Split a sensor value into a number (or null). */
export const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };

/* ------------------------------------------------------------------ styles */

const FONT_URL = "/home_dashboard/static/instrument-sans-latin.woff2";

const CSS = `
:host { display:block; height:100%; font-family:"Instrument Sans",system-ui,-apple-system,sans-serif; -webkit-font-smoothing:antialiased; }
.root {
  --bg:#F5F1EA; --rail:#F1EADC; --surface:#FFFDF9; --surface2:#FAF6EF; --line:#E2DACB; --line2:#ECE5D8;
  --ink:#26211B; --ink2:#4A4237; --muted:#8A8177; --faint:#B5AC9E;
  --accent:#C67B3B; --accent-ink:#FFFFFF; --accent-soft:color-mix(in oklab,#C67B3B 13%,#FFFDF9);
  --ok:#557A4C; --ok-soft:#E5EDDC; --warn:#B07A1F; --warn-soft:#F7EBD1; --crit:#B0442F; --crit-soft:#F6DED7;
  --info:#4F6F8C; --info-soft:#E1E9F0; --heat:#CF742A; --cool:#3F7EA2;
  --shadow:0 1px 2px rgba(38,33,27,.05),0 6px 18px rgba(38,33,27,.05);
  --bar:#26211B; --bar-ink:#F5F1EA;
  color-scheme:light; color:var(--ink); background:var(--bg); height:100%;
}
.root.dark {
  --bg:#181511; --rail:#1D1915; --surface:#231F1A; --surface2:#29241E; --line:#3A332A; --line2:#2E2922;
  --ink:#F2EBE0; --ink2:#D6CCBC; --muted:#9C9182; --faint:#6E665B;
  --accent:#DD9455; --accent-ink:#1B1712; --accent-soft:color-mix(in oklab,#DD9455 17%,#231F1A);
  --ok:#97B88A; --ok-soft:#28311F; --warn:#E3B25B; --warn-soft:#3A2F1C; --crit:#E8806C; --crit-soft:#3F241F;
  --info:#95B1C9; --info-soft:#232E37; --heat:#EB9D59; --cool:#82B4D0;
  --shadow:none; --bar:#F2EBE0; --bar-ink:#1B1712; color-scheme:dark;
}
* { box-sizing:border-box; }
button { font:inherit; color:inherit; }
ha-icon { --mdc-icon-size:20px; display:inline-flex; }
.app { container-type:inline-size; height:100%; display:flex; position:relative; overflow:hidden; }
.rail { display:none; }
.main { flex:1; min-width:0; height:100%; overflow-y:auto; -webkit-overflow-scrolling:touch; }
.app { padding-left:env(safe-area-inset-left,0px); padding-right:env(safe-area-inset-right,0px); }
.view { padding:calc(14px + env(safe-area-inset-top,0px)) 16px 104px; display:flex; flex-direction:column; gap:14px; max-width:1500px; }
.routines { display:flex; gap:8px; overflow-x:auto; scrollbar-width:none; margin:0 -16px; padding:2px 16px; }
.routine { flex:0 0 auto; width:104px; min-height:88px; border-radius:16px; border:1px solid var(--line); background:var(--surface); padding:11px; display:flex; flex-direction:column; align-items:flex-start; gap:7px; cursor:pointer; text-align:left; box-shadow:var(--shadow); }
.routine ha-icon { --mdc-icon-size:23px; color:var(--accent); }
.routine b { font-size:13.5px; line-height:1.15; }
.routine span { font-size:11px; color:var(--muted); line-height:1.2; }
.routine.on { background:var(--accent-soft); border-color:color-mix(in oklab,var(--accent) 45%,var(--line)); }
.routine[disabled] { opacity:.55; }
.chips { display:flex; flex-wrap:wrap; gap:6px; }
.tabs { position:absolute; left:0; right:0; bottom:0; padding:8px 8px calc(10px + env(safe-area-inset-bottom,0px)); display:flex; justify-content:space-around;
  background:color-mix(in oklab,var(--surface) 94%,transparent); backdrop-filter:blur(10px); -webkit-backdrop-filter:blur(10px); border-top:1px solid var(--line); z-index:20; }
.tab { flex:1; display:flex; flex-direction:column; align-items:center; gap:3px; background:none; border:0; color:var(--muted); font-size:10.5px; font-weight:600; cursor:pointer; position:relative; padding:2px 0; }
.tab ha-icon { --mdc-icon-size:24px; }
.tab.on { color:var(--accent); }
.tab .dot { position:absolute; top:0; left:calc(50% + 7px); width:9px; height:9px; border-radius:50%; background:var(--warn); border:2px solid var(--surface); }
.tab .dot.crit { background:var(--crit); }
.tab .ext { position:absolute; top:0; left:calc(50% + 9px); font-size:9px; opacity:.7; }

.hdr { display:flex; align-items:flex-start; gap:10px; }
.hdr .menu { width:38px; height:38px; margin:-2px 0 0 -6px; border-radius:12px; border:0; background:transparent; color:var(--ink2); display:grid; place-items:center; cursor:pointer; flex-shrink:0; }
.hdr .menu ha-icon { --mdc-icon-size:24px; }
.hdr h1 { font-size:23px; line-height:1.1; margin:0; letter-spacing:-.3px; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.hdr .sub { font-size:13px; color:var(--muted); margin-top:4px; font-weight:500; white-space:nowrap; }
.people { display:flex; gap:6px; }
.avatar { width:38px; height:38px; border-radius:50%; display:grid; place-items:center; font-weight:700; font-size:14px; position:relative;
  background:var(--surface); border:1.5px solid var(--line); color:var(--ink2); cursor:pointer; }
.avatar.home { border-color:var(--ok); box-shadow:0 0 0 3px var(--ok-soft); }
.avatar.away { opacity:.78; border-style:dashed; }
.avatar small { position:absolute; bottom:-15px; left:50%; transform:translateX(-50%); font-size:9.5px; color:var(--muted); font-weight:600; white-space:nowrap; }

.card { background:var(--surface); border:1px solid var(--line); border-radius:18px; box-shadow:var(--shadow); padding:16px; min-width:0; }
.card h2 { margin:0; font-size:13px; letter-spacing:1.3px; text-transform:uppercase; color:var(--muted); font-weight:700; display:flex; align-items:center; gap:8px; }
.card h2 ha-icon { --mdc-icon-size:17px; }
.link { color:var(--accent); font-size:12px; letter-spacing:.2px; text-transform:none; font-weight:600; cursor:pointer; background:none; border:0; padding:0; white-space:nowrap; }
.kicker { font-size:11px; letter-spacing:1.3px; text-transform:uppercase; color:var(--muted); font-weight:700; margin:4px 2px 0; display:flex; align-items:center; gap:8px; }
.kicker ha-icon { --mdc-icon-size:16px; }
.muted { color:var(--muted); }
.row { display:flex; align-items:center; gap:10px; }
.grow { flex:1; min-width:0; }
.pill { display:inline-flex; align-items:center; gap:6px; padding:6px 11px; border-radius:999px; border:1px solid var(--line); background:var(--surface2); font-size:12.5px; font-weight:600; color:var(--ink2); white-space:nowrap; }
.pill ha-icon { --mdc-icon-size:16px; }
.pill.accent { background:var(--accent-soft); border-color:color-mix(in oklab,var(--accent) 40%,var(--line)); color:var(--ink); }
.pill.ok { background:var(--ok-soft); border-color:transparent; color:var(--ok); }
.pill.warn { background:var(--warn-soft); border-color:transparent; color:var(--warn); }
.btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; height:34px; padding:0 14px; border-radius:11px; border:1px solid var(--line); background:var(--surface); font-weight:650; font-size:13px; cursor:pointer; white-space:nowrap; }
.btn.primary { background:var(--accent); border-color:var(--accent); color:var(--accent-ink); }
.btn.sm { height:30px; padding:0 11px; font-size:12px; border-radius:9px; }
.btn[disabled] { opacity:.55; cursor:default; }
.btn ha-icon { --mdc-icon-size:17px; }

.sec-head { display:flex; gap:13px; align-items:center; }
.sec-ico { width:52px; height:52px; border-radius:16px; display:grid; place-items:center; flex-shrink:0; }
.sec-ico ha-icon { --mdc-icon-size:30px; }
.sec-ico.ok { background:var(--ok-soft); color:var(--ok); }
.sec-ico.info { background:var(--info-soft); color:var(--info); }
.sec-ico.warn { background:var(--warn-soft); color:var(--warn); }
.sec-ico.alert, .sec-ico.critical { background:var(--crit-soft); color:var(--crit); }
.sec-title { font-size:21px; font-weight:700; letter-spacing:-.2px; line-height:1.15; }
.sec-sub { font-size:13px; color:var(--muted); margin-top:3px; }
.sec-grid { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:14px; }
.stat { background:var(--surface2); border:1px solid var(--line2); border-radius:13px; padding:9px 11px; min-width:0; display:grid; grid-template-columns:26px 1fr; column-gap:8px; align-items:center; text-align:left; cursor:pointer; }
.stat ha-icon { --mdc-icon-size:21px; color:var(--ok); grid-row:span 2; }
.stat.bad ha-icon { color:var(--crit); } .stat.meh ha-icon { color:var(--warn); }
.stat b { display:block; font-size:14px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.stat span { display:block; font-size:11px; color:var(--muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.issues { margin-top:12px; display:flex; flex-direction:column; gap:7px; }
.issue { display:flex; align-items:center; gap:11px; padding:10px 11px; border-radius:13px; background:var(--surface2); border:1px solid var(--line2); }
.issue .sev { width:30px; height:30px; border-radius:10px; display:grid; place-items:center; flex-shrink:0; }
.issue .sev ha-icon { --mdc-icon-size:18px; }
.issue.alert .sev, .issue.critical .sev { background:var(--crit-soft); color:var(--crit); }
.issue.warn .sev { background:var(--warn-soft); color:var(--warn); }
.issue.info .sev { background:var(--info-soft); color:var(--info); }
.issue .t { font-weight:650; font-size:14px; }
.issue .s { font-size:12px; color:var(--muted); margin-top:1px; }
.note { font-size:12px; color:var(--muted); margin-top:10px; display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
.note ha-icon { --mdc-icon-size:15px; }
.banner { border-radius:18px; padding:14px 16px; background:#B0442F; color:#fff; display:flex; gap:12px; align-items:center; font-weight:650; }
.banner ha-icon { --mdc-icon-size:28px; }
.attn { display:flex; flex-direction:column; gap:8px; margin-top:10px; }
.attn .issue { background:var(--surface); border-color:var(--line); box-shadow:var(--shadow); }

.zone { display:flex; align-items:center; gap:12px; padding:11px 0; border-top:1px solid var(--line2); cursor:pointer; }
.zone:first-child { border-top:0; }
.zone .temp { font-size:28px; font-weight:650; letter-spacing:-.5px; width:62px; }
.zone .nm { font-weight:650; font-size:14.5px; }
.zone .st { font-size:12px; color:var(--muted); margin-top:2px; display:flex; align-items:center; gap:5px; }
.zone .st ha-icon { --mdc-icon-size:14px; }
.flame { color:var(--heat); } .snow { color:var(--cool); }
.rangebar { position:relative; height:6px; border-radius:3px; background:var(--line2); width:100%; margin-top:8px; }
.rangebar .band { position:absolute; top:0; bottom:0; border-radius:3px; background:color-mix(in oklab,var(--ok) 35%,var(--line2)); }
.rangebar .cur { position:absolute; top:-4px; width:14px; height:14px; border-radius:50%; background:var(--ink); border:3px solid var(--surface); transform:translateX(-50%); }
.minis { display:flex; flex-wrap:wrap; gap:6px; margin-top:12px; }
.mini { font-size:12px; padding:5px 9px; border-radius:9px; background:var(--surface2); border:1px solid var(--line2); color:var(--ink2); font-weight:600; display:inline-flex; gap:5px; align-items:center; cursor:pointer; }
.mini ha-icon { --mdc-icon-size:15px; }
.mini.heat { background:color-mix(in oklab,var(--heat) 14%,var(--surface)); border-color:transparent; color:var(--heat); }

.wx-now { display:flex; align-items:center; gap:12px; cursor:pointer; }
.wx-now .big { font-size:50px; font-weight:600; letter-spacing:-2px; line-height:1; }
.wx-now ha-icon { --mdc-icon-size:46px; color:var(--accent); }
.wx-hilo { text-align:right; font-size:13px; color:var(--muted); }
.wx-hilo b { color:var(--ink); font-size:16px; }
.wx-metrics { display:grid; grid-template-columns:repeat(4,1fr); gap:6px; margin-top:12px; }
.wx-metrics div { background:var(--surface2); border:1px solid var(--line2); border-radius:11px; padding:7px 8px; font-size:11px; color:var(--muted); min-width:0; }
.wx-metrics b { display:block; color:var(--ink); font-size:14px; margin-top:2px; white-space:nowrap; }
.strip { display:flex; gap:4px; margin-top:12px; overflow-x:auto; scrollbar-width:none; }
.strip div { flex:1; min-width:44px; text-align:center; font-size:11px; color:var(--muted); padding:6px 2px; border-radius:10px; }
.strip div ha-icon { display:flex; justify-content:center; --mdc-icon-size:21px; color:var(--ink2); margin:3px 0; }
.strip div b { color:var(--ink); font-size:13px; }
.strip div.now { background:var(--accent-soft); color:var(--ink2); }
.days { display:flex; flex-direction:column; margin-top:10px; }
.day { display:grid; grid-template-columns:44px 26px 1fr 84px; align-items:center; gap:8px; font-size:13px; padding:5px 0; }
.day ha-icon { --mdc-icon-size:19px; color:var(--ink2); }
.day .tbar { height:5px; border-radius:3px; background:var(--line2); position:relative; }
.day .tbar i { position:absolute; top:0; bottom:0; border-radius:3px; background:linear-gradient(90deg,var(--cool),var(--heat)); }
.day .hl { text-align:right; font-variant-numeric:tabular-nums; }
.wx-foot { display:flex; gap:12px; flex-wrap:wrap; margin-top:10px; font-size:12px; color:var(--muted); }
.wx-foot span { display:inline-flex; align-items:center; gap:4px; }
.wx-foot ha-icon { --mdc-icon-size:15px; }

.next { background:var(--bar); color:var(--bar-ink); border-color:var(--bar); }
.next h2 { color:color-mix(in oklab,var(--bar-ink) 60%,transparent); }
.next .big { font-size:19px; font-weight:700; margin-top:8px; }
.next .sub { color:color-mix(in oklab,var(--bar-ink) 72%,transparent); font-size:13px; }
.next .chk { display:flex; flex-direction:column; gap:6px; margin:10px 0 12px; }
.next .chk div { display:flex; gap:8px; align-items:center; font-size:13.5px; }
.next .chk ha-icon { --mdc-icon-size:18px; }
.next .chk .okc { color:#9BC08D; } .next .chk .badc { color:#F0A46F; }
.root.dark .next .chk .okc { color:#557A4C; } .root.dark .next .chk .badc { color:#B0442F; }
.next .grp { font-size:10.5px; letter-spacing:1.2px; text-transform:uppercase; font-weight:700; opacity:.6; margin-top:6px; }
.next .btn:not(.primary) { background:transparent; color:var(--bar-ink); border-color:color-mix(in oklab,var(--bar-ink) 30%,transparent); }
.next .fade { opacity:.62; }

.home-grid { display:flex; flex-direction:column; gap:14px; }
.home-grid .col { display:contents; }

.backdrop { position:absolute; inset:0; background:rgba(20,16,12,.38); z-index:40; display:none; }
.backdrop.show { display:block; }
.sheet { position:absolute; left:0; right:0; bottom:0; background:var(--surface); border-radius:24px 24px 0 0; padding:10px 18px calc(24px + env(safe-area-inset-bottom,0px)); z-index:41; transform:translateY(105%); transition:transform .26s ease; }
.sheet.show { transform:none; }
.sheet .grab { width:40px; height:5px; border-radius:3px; background:var(--line); margin:0 auto 12px; }
.sheet h3 { margin:0 0 4px; font-size:20px; }
.toast { position:absolute; left:50%; bottom:96px; transform:translateX(-50%) translateY(16px); opacity:0; transition:all .22s; background:var(--bar); color:var(--bar-ink); padding:10px 14px; border-radius:12px; font-size:13px; z-index:60; max-width:92%; pointer-events:none; }
.toast.show { opacity:1; transform:translateX(-50%); }

@container (min-width: 760px) {
  .view { padding:calc(22px + env(safe-area-inset-top,0px)) 24px 104px; }
  .routines { margin:0; padding:2px; }
  .sheet { left:50%; right:auto; bottom:auto; top:50%; width:440px; border-radius:22px; transform:translate(-50%,-46%) scale(.98); opacity:0; pointer-events:none; transition:all .2s; }
  .sheet.show { transform:translate(-50%,-50%); opacity:1; pointer-events:auto; }
  .sheet .grab { display:none; }
  .hdr h1 { font-size:25px; }
}
@container (min-width: 1100px) {
  .view { padding-bottom:40px; }
  .tabs, .compact-only { display:none; }
  .toast { bottom:24px; }
  .root:not(.narrow) .hdr .menu { display:none; }
  .rail { display:flex; flex-direction:column; gap:14px; width:236px; flex-shrink:0; background:var(--rail); border-right:1px solid var(--line); padding:22px 16px; overflow-y:auto; }
  .rail .brand { font-size:21px; font-weight:700; letter-spacing:-.2px; }
  .rail .clock { font-size:12px; color:var(--muted); margin-top:2px; font-weight:600; }
  .rail .nav { display:flex; flex-direction:column; gap:2px; }
  .rail .nav button { display:flex; align-items:center; gap:11px; height:40px; padding:0 11px; border:0; border-radius:11px; background:transparent; font-weight:650; font-size:14px; color:var(--ink2); cursor:pointer; text-align:left; }
  .rail .nav button ha-icon { color:var(--muted); }
  .rail .nav button.on { background:var(--surface); color:var(--ink); box-shadow:var(--shadow); }
  .rail .nav button.on ha-icon { color:var(--accent); }
  .rail .nav .badge { margin-left:auto; font-size:11px; padding:1px 7px; border-radius:999px; background:var(--warn-soft); color:var(--warn); }
  .rail .nav .badge.crit { background:var(--crit-soft); color:var(--crit); }
  .rail .nav .ext { margin-left:auto; font-size:11px; color:var(--faint); }
  .rail .sect { font-size:10px; letter-spacing:1.4px; color:var(--muted); font-weight:700; margin:6px 4px -6px; }
  .rail .who { display:flex; flex-direction:column; gap:6px; }
  .rail .who div { display:flex; align-items:center; gap:9px; font-size:13px; font-weight:600; cursor:pointer; }
  .rail .who .avatar { width:30px; height:30px; font-size:12px; }
  .rail .who span.where { color:var(--muted); font-weight:500; margin-left:auto; font-size:12px; }
  .rail .rlist { display:flex; flex-direction:column; gap:6px; }
  .rail .rlist button { display:flex; align-items:center; gap:9px; padding:8px 10px; border-radius:11px; border:1px solid var(--line); background:var(--surface); font-weight:650; font-size:12.5px; cursor:pointer; text-align:left; }
  .rail .rlist button ha-icon { color:var(--accent); --mdc-icon-size:18px; }
  .rail .rlist button.on { background:var(--accent-soft); }
  .rail .links { display:flex; flex-wrap:wrap; gap:5px; }
  .rail .links button { font-size:11.5px; font-weight:600; color:var(--ink2); padding:4px 8px; border-radius:8px; background:var(--surface2); border:1px solid var(--line2); cursor:pointer; }
  .hdr .people, .phone-only { display:none; }
  .home-grid { display:grid; grid-template-columns:1.12fr 1fr 1fr; gap:16px; align-items:start; }
  .home-grid .col { display:flex; flex-direction:column; gap:14px; min-width:0; }
}
`;

/* ------------------------------------------------------------------ component */

const I = (icon, cls = "") => `<ha-icon icon="${esc(icon)}"${cls ? ` class="${cls}"` : ""}></ha-icon>`;

const ROUTINES = {
  wake_up: { name: "Wake Up", icon: "mdi:weather-sunny", desc: "Lights, disarm, shades", call: ["script", "turn_on", { entity_id: "script.wake_up" }] },
  sleep: { name: "Sleep", icon: "mdi:power-sleep", desc: "Lock, arm, lights off", call: ["script", "turn_on", { entity_id: "script.sleep" }] },
  return_home: { name: "Return Home", icon: "mdi:home-import-outline", desc: "Disarm, lights, unlock", confirm: "Disarm the alarm, turn on the welcome lights and unlock the front and garage-entry doors? (The garage door stays closed.)", call: ["script", "turn_on", { entity_id: "script.return_home", variables: { open_garage: false } }] },
  leave: { name: "Leave", icon: "mdi:exit-run", desc: "Arm away, lock, lights off", confirm: "Arm away, turn off lights, TVs and fireplaces, close both garages and lock every door?", call: ["automation", "trigger", { entity_id: "automation.james_and_kyle_leave_home_secure_house", skip_condition: true }] },
  movie: { name: "Movie Mode", icon: "mdi:movie-open-outline", desc: "Close living room", toggle: "input_boolean.movie_mode", call: ["input_boolean", "toggle", { entity_id: "input_boolean.movie_mode" }] },
  guest_wake: { name: "Guest Wake", icon: "mdi:account-heart-outline", desc: "Guest-safe lights", call: ["script", "turn_on", { entity_id: "script.guest_wake_up" }] },
  lights_off: { name: "Lights Off", icon: "mdi:lightbulb-group-off-outline", desc: "Whole house", call: ["script", "turn_on", { entity_id: "script.lights_off" }] },
  lock_doors: { name: "Lock Doors", icon: "mdi:lock-check-outline", desc: "Verify + retry", call: ["script", "turn_on", { entity_id: "script.lock_doors" }] },
};

const Base = typeof HTMLElement === "undefined" ? class {} : HTMLElement;

export class HomeDashboardPanel extends Base {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._cfg = null;
    this._hass = null;
    this._seen = new Map();
    this._forecast = { daily: null, hourly: null };
    this._unsubs = [];
    this._pending = new Map();
    this._view = "home";
  }

  /* ---- HA panel API ---- */
  set panel(panel) {
    this._cfg = (panel && panel.config) || {};
    this._maybeRender(true);
  }
  set narrow(v) {
    this._narrow = !!v;
    if (this._root) this._root.classList.toggle("narrow", this._narrow);
  }
  set route(_v) {}
  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (first) this._subscribeForecast();
    this._maybeRender(false);
  }

  connectedCallback() {
    ensureFont();
    if (!this._built) this._build();
    this._timer = setInterval(() => this._maybeRender(true), 30000);
    if (this._hass && !this._unsubs.length) this._subscribeForecast();
    // HA sets panel/hass before attaching the element: render now, not on the next update.
    this._maybeRender(true);
  }
  disconnectedCallback() {
    clearInterval(this._timer);
    clearTimeout(this._forecastRetry);
    this._unsubs.forEach((p) => Promise.resolve(p).then((u) => typeof u === "function" && u()).catch(() => {}));
    this._unsubs = [];
  }

  /* ---- data ---- */
  _e(key) { return (this._cfg.entities || {})[key]; }
  _s(id) { return id && this._hass ? this._hass.states[id] : undefined; }
  _v(id) { const s = this._s(id); return s ? s.state : undefined; }
  _a(id, attr) { const s = this._s(id); return s ? s.attributes[attr] : undefined; }

  _watched() {
    const c = this._cfg;
    const ids = Object.values(c.entities || {});
    (c.people || []).forEach((p) => ids.push(p.entity_id));
    const cl = c.climate || {};
    (cl.zones || []).forEach((z) => ids.push(z.entity_id));
    (cl.fireplaces || []).forEach((f) => ids.push(f.switch, f.entity_id));
    (cl.radiant || []).forEach((r) => ids.push(r.entity_id));
    (cl.bed || []).forEach((b) => ids.push(b.entity_id));
    ids.push(cl.outside, cl.away_schedule, cl.return_date);
    Object.values(c.weather || {}).forEach((v) => typeof v === "string" && v.includes(".") && ids.push(v));
    ids.push("input_boolean.movie_mode");
    return ids.filter(Boolean);
  }

  _subscribeForecast() {
    const entity = (this._cfg && this._cfg.weather && this._cfg.weather.forecast) || null;
    if (!entity || !this._hass || !this._hass.connection || this._unsubs.length) return;
    this._forecastError = false;
    for (const type of ["daily", "hourly"]) {
      const p = this._hass.connection.subscribeMessage(
        (msg) => { this._forecast[type] = msg.forecast || []; this._maybeRender(true); },
        { type: "weather/subscribe_forecast", entity_id: entity, forecast_type: type },
      );
      p.catch(() => {
        // e.g. the weather entity is not loaded yet: show it and retry in a minute
        this._forecastError = true;
        this._unsubs = [];
        this._maybeRender(true);
        clearTimeout(this._forecastRetry);
        this._forecastRetry = setTimeout(() => this.isConnected && this._subscribeForecast(), 60000);
      });
      this._unsubs.push(p);
    }
  }

  _maybeRender(force) {
    if (!this._built || !this._hass || !this._cfg) return;
    let changed = force;
    for (const id of this._watched()) {
      const s = this._hass.states[id];
      if (this._seen.get(id) !== s) { this._seen.set(id, s); changed = true; }
    }
    const dark = this._isDark();
    if (dark !== this._dark) { this._dark = dark; this._root.classList.toggle("dark", dark); changed = true; }
    if (changed) this._render();
  }

  _isDark() {
    if (this._hass.themes && this._hass.themes.darkMode) return true;
    return this._a(this._e("context"), "night") === true;
  }

  _tz() {
    const browser = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (this._hass.locale && this._hass.locale.time_zone === "local") return browser;
    return (this._hass.config && this._hass.config.time_zone) || browser;
  }
  _fmt(d, opts) { return new Intl.DateTimeFormat("en-US", { timeZone: this._tz(), ...opts }).format(d); }
  _time(d) { return this._fmt(d, { hour: "numeric", minute: "2-digit" }); }

  /* ---- shell ---- */
  _build() {
    this._built = true;
    this.shadowRoot.innerHTML = `<style>${CSS}</style><div class="root"><div class="app">
      <aside class="rail"></aside><main class="main"><div class="view"></div></main><nav class="tabs"></nav>
      <div class="backdrop"></div><div class="sheet"></div><div class="toast"></div></div></div>`;
    this._root = this.shadowRoot.querySelector(".root");
    this._root.classList.toggle("narrow", !!this._narrow);
    this._rail = this.shadowRoot.querySelector(".rail");
    this._viewEl = this.shadowRoot.querySelector(".view");
    this._tabs = this.shadowRoot.querySelector(".tabs");
    this.shadowRoot.addEventListener("click", (ev) => this._onClick(ev));
  }

  _render() {
    const strip = this._viewEl.querySelector(".strip");
    const stripScroll = strip ? strip.scrollLeft : 0;
    const routinesEl = this._viewEl.querySelector(".routines");
    const routinesScroll = routinesEl ? routinesEl.scrollLeft : 0;
    try {
      this._renderInner();
    } catch (err) {
      // Never leave the panel blank or throw into Home Assistant's update loop.
      console.error("home-dashboard-panel render failed", err);
      this._viewEl.innerHTML = `<div class="card"><h2>${I("mdi:alert-circle-outline")} Home dashboard</h2><div class="note">Something in the data could not be shown (${esc(err && err.message)}). The rest of Home Assistant is unaffected.</div></div>`;
      return;
    }
    const s2 = this._viewEl.querySelector(".strip");
    if (s2) s2.scrollLeft = stripScroll;
    const r2 = this._viewEl.querySelector(".routines");
    if (r2) r2.scrollLeft = routinesScroll;
  }

  _renderInner() {
    const ctxId = this._e("context");
    const mode = this._v(ctxId) || "day";
    const now = new Date();
    const lp = localParts(now, this._tz());
    const dateLine = `${this._fmt(now, { weekday: "long", month: "short", day: "numeric" })} · ${this._time(now)}`;
    const sec = this._s(this._e("security"));
    const secIssues = (sec && sec.attributes.issues) || [];
    const att = (this._s(this._e("attention")) || { attributes: {} }).attributes.items || [];
    const level = sec ? sec.state : "unknown";

    // rail (laptop)
    this._rail.innerHTML = `<div><div class="brand">Home</div><div class="clock">${esc(dateLine)}</div></div>
      <div class="who">${this._people(false)}</div>
      <div class="nav">${this._navItems().map((n) => `<button class="${n.key === "home" ? "on" : ""}" data-nav="${n.key}">${I(n.icon)}${esc(n.name)}${
        n.key === "home" && att.length ? `<span class="badge">${att.length}</span>` : n.key === "security" && secIssues.length ? `<span class="badge ${level === "warn" || level === "info" ? "" : "crit"}">${secIssues.length}</span>` : n.path ? `<span class="ext">↗</span>` : ""}</button>`).join("")}</div>
      <div class="sect">ROUTINES</div><div class="rlist">${this._routines(mode).slice(0, 6).map((r) => `<button class="${r.on ? "on" : ""}" data-routine="${r.key}" ${this._pending.has(`routine:${r.key}`) ? "disabled" : ""}>${I(r.icon)}${esc(r.name)}</button>`).join("")}</div>
      <div style="flex:1"></div><div class="sect">DASHBOARDS</div>
      <div class="links">${(this._cfg.links || []).map((l) => `<button data-path="${esc(l.path)}">${esc(l.title)}</button>`).join("")}</div>`;

    // tabs (phone)
    this._tabs.innerHTML = this._navItems().map((n) => `<button class="tab ${n.key === "home" ? "on" : ""}" data-nav="${n.key}">${I(n.icon)}${esc(n.name)}${
      n.key === "security" && secIssues.length ? `<span class="dot ${level === "warn" || level === "info" ? "" : "crit"}"></span>` : n.key === "home" && att.length ? '<span class="dot"></span>' : ""}</button>`).join("");

    const hdr = `<div class="hdr"><button class="menu" data-menu title="Menu">${I("mdi:menu")}</button><div class="grow"><h1>${greeting(lp.hour)}</h1><div class="sub">${esc(dateLine)}</div></div>
      <div class="people">${this._people(true)}</div></div>`;

    const compactRoutines = `<div class="compact-only"><div class="kicker">${I("mdi:play-circle-outline")} Routines</div><div class="routines" style="margin-top:8px">${this._routines(mode).map((r) => `<button class="routine ${r.on ? "on" : ""}" data-routine="${r.key}" ${this._pending.has(`routine:${r.key}`) ? "disabled" : ""}>${I(r.icon)}<b>${esc(r.name)}</b><span>${esc(r.desc)}</span></button>`).join("")}</div></div>`;
    const compactLinks = `<div class="compact-only"><div class="kicker">${I("mdi:view-dashboard-outline")} Dashboards</div><div class="chips" style="margin-top:8px">${(this._cfg.links || []).map((l) => `<button class="pill" data-path="${esc(l.path)}">${esc(l.title)}</button>`).join("")}</div></div>`;
    this._viewEl.innerHTML = `${hdr}${this._critical(secIssues)}${this._context(mode, secIssues, att)}${compactRoutines}
      <div class="home-grid"><div class="col">${this._security(sec)}${this._attention(att)}</div><div class="col">${this._climate()}</div><div class="col">${this._weather(now)}</div></div>${compactLinks}`;
  }

  _navItems() {
    const tabs = this._cfg.tabs || [];
    return [{ key: "home", name: "Home", icon: "mdi:home-variant-outline" }, ...tabs];
  }

  _people(compact) {
    return (this._cfg.people || []).map((p) => {
      const v = this._v(p.entity_id);
      const home = v === "home";
      const where = home ? "Home" : isBad(v) ? "Unknown" : v === "not_home" ? `Away · ${ageText(this._s(p.entity_id).last_changed)}` : v;
      const init = esc((p.name || "?").slice(0, 1).toUpperCase());
      return compact
        ? `<div class="avatar ${home ? "home" : "away"}" data-more="${esc(p.entity_id)}" title="${esc(p.name)}: ${esc(where)}">${init}<small>${home ? "Home" : "Away"}</small></div>`
        : `<div data-more="${esc(p.entity_id)}"><span class="avatar ${home ? "home" : "away"}">${init}</span>${esc(p.name)}<span class="where">${esc(where)}</span></div>`;
    }).join("");
  }

  _routines(mode) {
    return routineOrder(mode).map((key, i) => {
      const r = ROUTINES[key];
      const on = r.toggle ? this._v(r.toggle) === "on" : false;
      return { ...r, key, on, desc: key === "movie" && on ? "On · shades held" : r.desc, primary: i === 0 && !on };
    });
  }

  /* ---- cards ---- */
  _issueRow(x, idx, list) {
    const pending = this._pending.get(x.key);
    const act = x.action
      ? `<button class="btn sm ${x.severity === "alert" || x.severity === "critical" ? "primary" : ""}" data-act="${list}:${idx}" ${pending ? "disabled" : ""}>${pending ? "…" : esc(x.action.label)}</button>`
      : "";
    const sub = [x.detail, x.since ? ageText(x.since) : ""].filter(Boolean).join(" · ");
    return `<div class="issue ${esc(x.severity)}"><div class="sev">${I(x.icon || "mdi:alert-circle-outline")}</div><div class="grow"><div class="t">${esc(x.title)}</div>${sub ? `<div class="s">${esc(sub)}</div>` : ""}</div>${act}</div>`;
  }

  _critical(issues) {
    return issues.filter((x) => x.severity === "critical").map((x) =>
      `<div class="banner">${I(x.icon || "mdi:alert")}<div class="grow">${esc(x.title)}<div style="font-weight:500;font-size:12px;opacity:.85">${esc(ageText(x.since))}</div></div></div>`).join("");
  }

  _security(sec) {
    if (!sec || isBad(sec.state)) {
      return `<div class="card"><div class="sec-head"><div class="sec-ico warn">${I("mdi:shield-alert-outline")}</div><div class="grow"><div class="sec-title">Security status unavailable</div><div class="sec-sub">The Home Dashboard integration is not reporting.</div></div></div></div>`;
    }
    const a = sec.attributes;
    const level = sec.state;
    this._lists = this._lists || {};
    const shown = (a.issues || []).filter((x) => x.severity !== "critical");
    this._lists.security = shown;
    const icon = level === "ok" ? "mdi:shield-check" : level === "warn" || level === "info" ? "mdi:shield-alert-outline" : "mdi:shield-alert";
    const st = a.stats || {};
    const alarm = (st.alarm || {}).state;
    const doors = { locked: 0, total: 0, ...(st.doors || {}) }, gar = { closed: 0, total: 0, ...(st.garages || {}) }, op = { open: 0, total: 0, ...(st.openings || {}) };
    const tiles = [
      { icon: alarm && alarm.startsWith("armed") ? "mdi:shield-home" : "mdi:shield-off-outline", b: (st.alarm || {}).label || "—", s: "Alarm", cls: "", more: (this._cfg.security || {}).alarm },
      { icon: doors.locked === doors.total ? "mdi:lock" : "mdi:lock-open-variant", b: doors.locked === doors.total ? `${doors.locked} locked` : `${(doors.total || 0) - (doors.locked || 0)} not locked`, s: "Doors", cls: doors.locked === doors.total ? "" : "bad" },
      { icon: gar.closed === gar.total ? "mdi:garage" : "mdi:garage-open-variant", b: gar.closed === gar.total ? `${gar.closed} closed` : `${(gar.total || 0) - (gar.closed || 0)} not closed`, s: "Garages", cls: gar.closed === gar.total ? "" : "bad" },
      { icon: op.open ? "mdi:door-open" : "mdi:door-closed", b: op.open ? `${op.open} open` : "All closed", s: "Doors & windows", cls: op.open ? "bad" : "" },
    ];
    const dog = a.dog_door;
    const notes = [];
    if (dog && dog.state === "open") notes.push(`${I("mdi:dog-side")} Dog door open · ${esc(ageText(dog.since))}`);
    notes.push(`<span class="grow"></span>${a.safety_clear === false ? "" : `${I("mdi:smoke-detector-variant")} Smoke & CO clear`}`);
    return `<div class="card">
      <div class="sec-head"><div class="sec-ico ${esc(level)}">${I(icon)}</div>
        <div class="grow"><div class="sec-title">${esc(a.title)}</div><div class="sec-sub">${esc(a.subtitle)}</div></div>
        <button class="link" data-path="${esc((this._cfg.security || {}).path || "/security")}">Security ›</button></div>
      ${shown.length ? `<div class="issues">${shown.map((x, i) => this._issueRow(x, i, "security")).join("")}</div>` : ""}
      <div class="sec-grid">${tiles.map((t) => `<button class="stat ${t.cls}" ${t.more ? `data-more="${esc(t.more)}"` : `data-path="${esc((this._cfg.security || {}).path || "/security")}"`}>${I(t.icon)}<b>${esc(t.b)}</b><span>${esc(t.s)}</span></button>`).join("")}</div>
      <div class="note">${notes.join(" ")}</div></div>`;
  }

  _attention(items) {
    this._lists = this._lists || {};
    this._lists.attention = items;
    if (!items.length) return "";
    return `<div><div class="kicker">${I("mdi:bell-ring-outline")} Needs attention <span class="grow"></span><span style="text-transform:none;letter-spacing:0">${items.length}</span></div>
      <div class="attn">${items.map((x, i) => this._issueRow(x, i, "attention")).join("")}</div></div>`;
  }

  _zone(z) {
    const s = this._s(z.entity_id);
    if (!s) return "";
    const v = s.state, a = s.attributes;
    const cur = num(a.current_temperature);
    const lo = num(a.target_temp_low ?? a.temperature), hi = num(a.target_temp_high);
    const act = a.hvac_action;
    let stTxt;
    if (isBad(v)) stTxt = "Offline";
    else if (v === "off") stTxt = "Off";
    else if (act === "heating") stTxt = `${I("mdi:fire", "flame")} Heating to ${lo ?? "—"}°`;
    else if (act === "cooling") stTxt = `${I("mdi:snowflake", "snow")} Cooling to ${hi ?? lo ?? "—"}°`;
    else stTxt = `Idle · ${lo ?? "—"}${hi != null ? `–${hi}` : ""}°`;
    const bar = v === "off" || isBad(v) || cur == null ? "" : `<div class="rangebar">${lo != null ? `<div class="band" style="left:${rangePct(lo)}%;width:${rangePct(hi ?? lo + 0.6) - rangePct(lo)}%"></div>` : ""}<div class="cur" style="left:${rangePct(cur)}%"></div></div>`;
    return `<div class="zone" data-more="${esc(z.entity_id)}"><div class="temp">${cur == null ? "—" : `${Math.round(cur)}°`}</div><div class="grow"><div class="nm">${esc(z.name)}</div><div class="st">${stTxt}</div>${bar}</div>${I("mdi:chevron-right", "muted")}</div>`;
  }

  _climate() {
    const cl = this._cfg.climate || {};
    const zones = cl.zones || [];
    const inside = zones.map((z) => this._s(z.entity_id)).filter((s) => s && s.state !== "off" && !isBad(s.state)).map((s) => num(s.attributes.current_temperature)).filter((v) => v != null);
    const out = num(this._v(cl.outside));
    const away = this._v(cl.away_schedule) === "on";
    const minis = [];
    (cl.fireplaces || []).forEach((f) => {
      if (this._v(f.switch) === "on") minis.push(`<span class="mini heat" data-more="${esc(f.entity_id)}">${I("mdi:fireplace")} ${esc(f.name)} · ${esc(ageText(this._s(f.switch).last_changed))}</span>`);
    });
    (cl.radiant || []).forEach((r) => {
      const s = this._s(r.entity_id);
      if (s && s.state === "heat") minis.push(`<span class="mini ${s.attributes.hvac_action === "heating" ? "heat" : ""}" data-more="${esc(r.entity_id)}">${I("mdi:heating-coil")} ${esc(r.name)} ${num(s.attributes.current_temperature) == null ? "" : `${Math.round(s.attributes.current_temperature)}°`}</span>`);
    });
    (cl.bed || []).forEach((b) => {
      const s = this._s(b.entity_id);
      if (s && s.state !== "off" && !isBad(s.state)) minis.push(`<span class="mini heat" data-more="${esc(b.entity_id)}">${I("mdi:bed")} ${esc(b.name)} ${num(s.attributes.temperature) == null ? "" : `${Math.round(s.attributes.temperature)}°`}</span>`);
    });
    if (!minis.length) minis.push(`<span class="mini">${I("mdi:fireplace-off")} Fireplaces off</span>`);
    return `<div class="card"><h2>${I("mdi:thermostat")} Climate <span class="grow"></span><button class="link" data-path="${esc(cl.path || "/climate")}">Adjust ›</button></h2>
      <div class="row" style="margin:10px 0 4px;gap:8px;flex-wrap:wrap">
        <span class="pill">${I("mdi:home-thermometer-outline")} Inside ${inside.length ? `${Math.round(Math.min(...inside))}–${Math.round(Math.max(...inside))}°` : "—"}</span>
        <span class="pill" data-more="${esc(cl.outside || "")}">${I("mdi:thermometer")} Outside ${out == null ? "—" : `${Math.round(out)}°`}</span>
        <span class="pill ${away ? "warn" : "ok"}">${I("mdi:calendar-clock")} ${away ? "Away schedule" : "Home schedule"}</span></div>
      <div>${zones.map((z) => this._zone(z)).join("")}</div><div class="minis">${minis.join("")}</div></div>`;
  }

  _weather(now) {
    const w = this._cfg.weather || {};
    const t = num(this._v(w.temperature)), fl = num(this._v(w.feels_like));
    const cond = this._v(w.condition);
    const tz = this._tz();
    const today = localParts(now, tz).ymd;
    const daily = this._forecast.daily || [];
    let hourly = this._forecast.hourly || [];
    // Days from today on; providers may already have dropped "today" (UTC dates).
    const days = daily.filter((d) => safeDate(d.datetime) && forecastDay(d.datetime, tz) >= today).slice(0, 5);
    let td = days.length && forecastDay(days[0].datetime, tz) === today ? days[0] : null;
    hourly = hourly.filter((h) => safeDate(h.datetime));
    let hi = hourly.findIndex((h) => safeDate(h.datetime) > new Date(now.getTime() - 3600000));
    if (hi < 0) hi = 0;
    const hours = hourly.slice(hi, hi + 8);
    if (!td) {
      // Rest of today from the hourly forecast.
      const rest = hourly.slice(hi).filter((h) => localParts(new Date(h.datetime), tz).ymd === today);
      const temps = rest.map((h) => num(h.temperature)).filter((v) => v != null);
      if (temps.length) {
        td = { temperature: Math.max(...temps), templow: Math.min(...temps), condition: rest[0].condition, precipitation: rest.reduce((s, h) => s + (num(h.precipitation) || 0), 0), partial: true };
      }
    }
    const lows = days.map((d) => num(d.templow)).filter((v) => v != null), highs = days.map((d) => num(d.temperature)).filter((v) => v != null);
    const lo = Math.min(...lows), hiT = Math.max(...highs);
    const depth = num(this._v(w.snow_depth));
    const snowToday = td && /snow/.test(td.condition || "");
    const rise = safeDate(this._v(w.sunrise)), set = safeDate(this._v(w.sunset));
    const r0 = (v) => (v == null ? "—" : Math.round(v));
    const metric = (label, id, unit, digits = 0) => { const v = num(this._v(id)); return `<div>${label}<b>${v == null ? "—" : v.toFixed(digits)}${unit}</b></div>`; };
    return `<div class="card"><h2>${I("mdi:weather-partly-cloudy")} Weather <span class="grow"></span>${w.full_path ? `<button class="link" data-path="${esc(w.full_path)}">Full forecast ›</button>` : ""}</h2>
      <div class="row" style="margin-top:12px"><div class="wx-now grow" data-more="${esc(w.condition || "")}"><span class="big">${t == null ? "—" : `${Math.round(t)}°`}</span>${I(WEATHER_ICON[cond] || "mdi:weather-cloudy")}
        <div><div style="font-weight:650">${esc(WEATHER_NAME[cond] || cond || "")}</div><div class="muted" style="font-size:12.5px">Feels ${fl == null ? "—" : `${Math.round(fl)}°`}</div></div></div>
        ${td ? `<div class="wx-hilo">${td.partial ? '<span style="font-size:11px">Rest of today</span><br>' : ""}<b>${r0(num(td.temperature))}°</b> / ${r0(num(td.templow))}°<div>${esc(WEATHER_NAME[td.condition] || td.condition || "")}${num(td.precipitation) ? ` · ${Math.round(num(td.precipitation) * 100) / 100}"` : ""}</div></div>` : ""}</div>
      ${snowToday || (depth != null && depth > 0) ? `<div class="row" style="margin-top:10px;gap:6px;flex-wrap:wrap"><span class="pill accent">${I("mdi:snowflake")} Snow ${snowToday ? "expected today" : "on the ground"}</span>${depth == null ? "" : `<span class="pill" data-more="${esc(w.snow_depth)}">${I("mdi:ruler")} Snow depth ${depth}"</span>`}</div>` : ""}
      <div class="wx-metrics">${metric("Wind", w.wind, " mph")}${metric("Gust today", w.gust_max, " mph")}${metric("Humidity", w.humidity, "%")}${metric("Rain today", w.rain_today, '"', 2)}</div>
      ${hours.length ? `<div class="strip">${hours.map((h, i) => `<div class="${i === 0 ? "now" : ""}">${i === 0 ? "Now" : this._fmt(new Date(h.datetime), { hour: "numeric" }).replace(" ", "").toLowerCase()}${I(WEATHER_ICON[h.condition] || "mdi:weather-cloudy")}<b>${r0(num(h.temperature))}°</b></div>`).join("")}</div>` : ""}
      ${days.length ? `<div class="days">${days.map((d, i) => { const pc = (v) => ((v - lo) / (hiT - lo || 1)) * 100; return `<div class="day"><span>${forecastDay(d.datetime, tz) === today ? "Today" : weekdayOf(forecastDay(d.datetime, tz))}</span>${I(WEATHER_ICON[d.condition] || "mdi:weather-cloudy")}<div class="tbar"><i style="left:${pc(num(d.templow))}%;right:${100 - pc(num(d.temperature))}%"></i></div><span class="hl"><span class="muted">${r0(num(d.templow))}°</span> ${r0(num(d.temperature))}°</span></div>`; }).join("")}</div>` : `<div class="note">${this._forecastError ? "Forecast unavailable · retrying" : "Loading forecast…"}</div>`}
      <div class="wx-foot">${rise ? `<span>${I("mdi:weather-sunset-up")} ${this._time(rise)}</span>` : ""}${set ? `<span>${I("mdi:weather-sunset-down")} ${this._time(set)}</span>` : ""}<span>${I("mdi:access-point")} ${esc(w.source_label || "")}</span></div></div>`;
  }

  _context(mode, secIssues, att) {
    if (mode === "morning") {
      return `<div class="card next"><h2>${I("mdi:weather-sunset-up")} Good morning</h2><div class="sub" style="margin-top:6px">Kitchen, pantry & bedside lights · sound machine off · disarm · open bedroom + north shades</div>
        <div class="row" style="margin-top:12px"><button class="btn primary" data-routine="wake_up">${I("mdi:weather-sunny")} Wake Up</button></div></div>`;
    }
    if (mode === "away") {
      const cl = this._cfg.climate || {};
      const away = this._v(cl.away_schedule) === "on";
      const ret = dateOnly(this._v(cl.return_date));
      const today = localParts(new Date(), this._tz()).ymd;
      const back = ret && ret >= today ? ` · back ${weekdayOf(ret)}, ${this._fmt(safeDate(`${ret}T12:00:00Z`), { month: "short", day: "numeric", timeZone: "UTC" })}` : "";
      const secA = (this._s(this._e("security")) || { attributes: {} }).attributes;
      return `<div class="card next"><h2>${I("mdi:airplane")} Away mode</h2><div class="big">${secIssues.length ? esc(secA.title) : "House is closed up"}</div>
        <div class="sub">${esc(((secA.stats || {}).alarm || {}).label || "")} · HVAC on the ${away ? "away" : "home"} schedule${esc(back)}</div>
        <div class="row" style="margin-top:12px;gap:8px;flex-wrap:wrap"><button class="btn" data-path="${esc((this._cfg.security || {}).path || "/security")}">${I("mdi:cctv")} Cameras & security</button></div></div>`;
    }
    if (mode === "bedtime") {
      const b = (this._s(this._e("bedtime")) || { attributes: {} }).attributes;
      const needs = b.needs_you || [], handles = b.sleep_handles || [];
      const floorEntries = Object.entries(b.lights_on_by_floor || {});
      const floors = floorEntries.length === 1 && floorEntries[0][0] === "other" ? ""
        : floorEntries.map(([f, n]) => `${(this._cfg.floor_names || {})[f] || (f === "other" ? "Other" : f)} ${n}`).join(" · ");
      const youRows = needs.map((x) => `<div>${I(x.icon || "mdi:alert-circle-outline", "badc")} ${esc(x.title)} <span class="fade">· ${esc([x.detail, ageText(x.since)].filter(Boolean).join(" · "))}${x.kind === "security" ? " · Sleep can't fix this" : ""}</span></div>`).join("");
      const fixRows = [
        ...handles.map((x) => `<div>${I("mdi:check-circle-outline", "okc")} ${esc(x.title)} <span class="fade">· ${esc(ageText(x.since))}</span></div>`),
        b.lights_on ? `<div>${I("mdi:check-circle-outline", "okc")} ${b.lights_on} lights on${floors ? ` <span class="fade">· ${esc(floors)}</span>` : ""}</div>` : "",
      ].join("");
      const n = needs.length;
      return `<div class="card next"><h2>${I("mdi:weather-night")} Bedtime check</h2><div class="big">${n ? `${n} thing${n === 1 ? "" : "s"} need${n === 1 ? "s" : ""} you before bed` : "Ready for bed"}</div>
        <div class="chk">${youRows ? `<div class="grp">Needs you</div>${youRows}` : ""}${fixRows ? `<div class="grp">Sleep will take care of</div>${fixRows}` : ""}</div>
        <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn primary" data-routine="sleep">${I("mdi:power-sleep")} Sleep</button>${this._cfg.rooms_path ? `<button class="btn" data-path="${esc(this._cfg.rooms_path)}">${I("mdi:lightbulb-outline")} Lights</button>` : ""}<span class="grow"></span><span class="sub" style="font-size:12px">Closes garages · locks doors · arms Home · shades + lights off</span></div></div>`;
    }
    return "";
  }

  /* ---- interaction ---- */
  _onClick(ev) {
    const t = ev.target.closest("[data-act],[data-routine],[data-nav],[data-path],[data-more],[data-menu],[data-confirm-yes],[data-close],.backdrop");
    if (!t) return;
    if (t.classList.contains("backdrop") || t.hasAttribute("data-close")) return this._closeSheet();
    if (t.hasAttribute("data-menu")) return this.dispatchEvent(new Event("hass-toggle-menu", { bubbles: true, composed: true }));
    if (t.dataset.confirmYes !== undefined) { const run = this._confirmRun; this._closeSheet(); if (run) run(); return; }
    if (t.dataset.nav) {
      const n = this._navItems().find((x) => x.key === t.dataset.nav);
      if (n && n.path) this._navigate(n.path);
      return;
    }
    if (t.dataset.path) return this._navigate(t.dataset.path);
    if (t.dataset.more) return this._moreInfo(t.dataset.more);
    if (t.dataset.routine) {
      const key = t.dataset.routine;
      const r = ROUTINES[key];
      if (!r || this._pending.has(`routine:${key}`)) return;
      const run = () => {
        const pk = `routine:${key}`;
        this._pending.set(pk, true);
        this._maybeRender(true);
        const done = () => { this._pending.delete(pk); this._maybeRender(true); };
        const timer = setTimeout(done, 5000);
        this._call(r.call[0], r.call[1], r.call[2], r.toggle ? `${r.name} toggled` : `${r.name} started`, () => { clearTimeout(timer); done(); });
      };
      return r.confirm ? this._confirm(r.name, r.confirm, run) : run();
    }
    if (t.dataset.act) {
      const [list, idx] = t.dataset.act.split(":");
      const item = ((this._lists || {})[list] || [])[Number(idx)];
      if (!item || !item.action) return;
      const a = item.action;
      const run = () => {
        if (this._pending.has(item.key)) return;
        this._pending.set(item.key, true);
        this._maybeRender(true);
        const done = () => { this._pending.delete(item.key); this._maybeRender(true); };
        const timer = setTimeout(done, 15000);
        const data = { ...(a.data || {}) };
        if (a.target && a.target.length) data.entity_id = a.target.length === 1 ? a.target[0] : a.target;
        this._call(a.domain, a.service, data, `${a.label} sent`, () => { clearTimeout(timer); done(); });
      };
      return a.confirm ? this._confirm(a.label, item.title, run) : run();
    }
  }

  async _call(domain, service, data, okMsg, onError) {
    try {
      // notifyOnError=false: this panel shows its own message (no duplicate HA toast)
      await this._hass.callService(domain, service, data, undefined, false);
      this._toast(okMsg);
    } catch (err) {
      if (onError) onError(err);
      this._toast(`Failed: ${(err && err.message) || err}`);
    }
  }

  _confirm(title, body, run) {
    this._confirmRun = run;
    const sheet = this.shadowRoot.querySelector(".sheet");
    sheet.innerHTML = `<div class="grab"></div><h3>${esc(title)}?</h3><div class="muted" style="font-size:13.5px;margin:6px 0 16px">${esc(body)}</div>
      <div class="row" style="gap:8px"><button class="btn" style="flex:1" data-close>Cancel</button><button class="btn primary" style="flex:1" data-confirm-yes>${esc(title)}</button></div>`;
    sheet.classList.add("show");
    this.shadowRoot.querySelector(".backdrop").classList.add("show");
  }
  _closeSheet() {
    this._confirmRun = null;
    this.shadowRoot.querySelector(".sheet").classList.remove("show");
    this.shadowRoot.querySelector(".backdrop").classList.remove("show");
  }
  _toast(msg) {
    const t = this.shadowRoot.querySelector(".toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => t.classList.remove("show"), 2600);
  }
  _navigate(path) {
    history.pushState(null, "", path);
    window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
  }
  _moreInfo(entityId) {
    if (!entityId) return;
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }
}

function ensureFont() {
  if (typeof document === "undefined" || document.getElementById("home-dashboard-font")) return;
  const style = document.createElement("style");
  style.id = "home-dashboard-font";
  style.textContent = `@font-face{font-family:"Instrument Sans";font-style:normal;font-weight:400 700;font-display:swap;src:url(${FONT_URL}) format("woff2");}`;
  document.head.appendChild(style);
}

if (typeof customElements !== "undefined" && !customElements.get("home-dashboard-panel")) {
  customElements.define("home-dashboard-panel", HomeDashboardPanel);
}
