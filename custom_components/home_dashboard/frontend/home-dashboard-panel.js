/*
 * home-dashboard-panel — the primary "Home" dashboard.
 *
 * A dependency-free web component registered as a Home Assistant custom panel.
 * One app, fully custom: the Home hub (status view) and drill-in sub-dashboards
 * at /home-dashboard/<view> — Rooms, Climate, Security and Shades — each with a
 * "‹ Home" back control. Climate embeds the Airzone schedules/zones card and
 * Shades embeds the spatial shade dashboard card (both loaded globally by their
 * own integrations), recoloured where possible to this dashboard's palette.
 *
 * Rendering: the shell is built once; the current view re-renders only when one
 * of its watched entities' state objects changes (HA replaces state objects on
 * change), on forecast pushes, after an action, or on a 30 s tick. Layout width
 * classes come from a ResizeObserver (no CSS containment, so embedded cards'
 * fixed-position menus keep working).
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

/* ------------------------------------------------------------------ pure helpers (new in 0.3) */

export const VIEW_KEYS = ["rooms", "climate", "security", "shades"];

/** View key from the panel sub-path ("/climate" -> "climate"); anything else is Home. */
export function viewFromPath(path, keys = VIEW_KEYS) {
  const seg = String(path || "").replace(/^\/+/, "").split(/[/?#]/)[0];
  return keys.includes(seg) ? seg : "home";
}

/** Width class for the layout: phone < 760 <= tablet < 1100 <= wide. */
export function widthClass(width) {
  if (width >= 1100) return "w-wide";
  if (width >= 760) return "w-tablet";
  return "w-phone";
}

/** "Kitchen Island Lights" in area "Kitchen" -> "Island Lights". */
export function stripArea(name, areaName) {
  const n = String(name || "");
  const a = String(areaName || "");
  if (a && n.toLowerCase().startsWith(`${a.toLowerCase()} `) && n.length > a.length + 1) return n.slice(a.length + 1);
  return n;
}

/** Clamp and round a stepper value to [min, max] on `step`. */
export function stepValue(value, delta, min, max, step = 1) {
  const s = step > 0 ? step : 1;
  let v = Math.round(((Number(value) || 0) + delta) / s) * s;
  if (min != null && v < min) v = min;
  if (max != null && v > max) v = max;
  return Math.round(v * 100) / 100;
}

/**
 * Group the house's lights, fans and playing media by floor and room.
 * `entities`/`devices` are Home Assistant's frontend registries (hass.entities,
 * hass.devices); `cfg` is the panel's rooms config.
 */
export function buildRooms(states, entities, devices, cfg, areaNames = {}) {
  const exclude = cfg && cfg.exclude ? new RegExp(cfg.exclude) : null;
  const fanExclude = cfg && cfg.fan_exclude ? new RegExp(cfg.fan_exclude) : null;
  const byArea = {};
  const watch = [];
  const areaOf = (eid) => {
    const e = entities && entities[eid];
    if (!e) return null;
    if (e.hidden || e.entity_category) return undefined;
    if (e.area_id) return e.area_id;
    const d = e.device_id && devices ? devices[e.device_id] : null;
    return d ? d.area_id : null;
  };
  for (const eid of Object.keys(states || {})) {
    const domain = eid.split(".", 1)[0];
    if (domain !== "light" && domain !== "fan" && domain !== "media_player") continue;
    if (domain === "light" && exclude && exclude.test(eid)) continue;
    if (domain === "fan" && fanExclude && fanExclude.test(eid)) continue;
    const area = areaOf(eid);
    if (!area) continue;
    const st = states[eid];
    watch.push(eid);
    if (domain === "media_player" && !["playing", "paused"].includes(st.state)) continue;
    const room = (byArea[area] = byArea[area] || { lights: [], fans: [], media: [] });
    const name = stripArea(st.attributes.friendly_name || eid, areaNames[area]);
    const item = { entity_id: eid, name, state: st.state, on: st.state === "on", unavailable: isBad(st.state) };
    if (domain === "light") {
      const b = st.attributes.brightness;
      item.brightness = st.state === "on" && typeof b === "number" ? Math.max(1, Math.round((b / 255) * 100)) : null;
      room.lights.push(item);
    } else if (domain === "fan") room.fans.push(item);
    else room.media.push(item);
  }
  const sortByName = (a, b) => a.name.localeCompare(b.name);
  const floors = ((cfg && cfg.floors) || []).map((f) => {
    const rooms = (f.areas || [])
      .filter((a) => byArea[a] && (byArea[a].lights.length || byArea[a].fans.length || byArea[a].media.length))
      .map((a) => {
        const r = byArea[a];
        r.lights.sort(sortByName);
        r.fans.sort(sortByName);
        return { area_id: a, name: areaNames[a] || a, ...r, on: r.lights.filter((l) => l.on).length + r.fans.filter((x) => x.on).length };
      });
    return { key: f.key, name: f.name, rooms, on: rooms.reduce((n, r) => n + r.on, 0) };
  });
  return { floors, entityIds: watch };
}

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
.app { height:100%; display:flex; position:relative; overflow:hidden; }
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

.root { font-family:"Instrument Sans",system-ui,-apple-system,sans-serif; }
.main { position:relative; }
.root.v-shades .main { overflow:hidden; }
.home-view[hidden], .sub[hidden], .pane[hidden] { display:none !important; }
.ext { font-size:11px; color:var(--faint); margin-left:2px; }

/* ---- sub-dashboard shell ---- */
.sub { display:flex; flex-direction:column; min-height:100%; }
.root.v-shades .sub { height:100%; }
.subhdr { position:sticky; top:0; z-index:15; display:flex; align-items:center; gap:12px; flex-wrap:wrap;
  padding:calc(10px + env(safe-area-inset-top,0px)) 16px 10px; background:color-mix(in oklab,var(--bg) 92%,transparent);
  backdrop-filter:blur(10px); -webkit-backdrop-filter:blur(10px); border-bottom:1px solid var(--line); }
.back { display:inline-flex; align-items:center; gap:4px; height:36px; padding:0 12px 0 6px; border-radius:11px; border:1px solid var(--line);
  background:var(--surface); font-weight:650; font-size:14px; cursor:pointer; color:var(--ink); flex-shrink:0; }
.back ha-icon { --mdc-icon-size:22px; color:var(--accent); }
.sh-title { flex:1; min-width:0; }
.sh-title h1 { margin:0; font-size:21px; line-height:1.15; letter-spacing:-.2px; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.sh-title .sub2 { font-size:12.5px; color:var(--muted); font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.switch { display:flex; gap:4px; overflow-x:auto; scrollbar-width:none; }
.switch button { display:inline-flex; align-items:center; gap:6px; height:34px; padding:0 12px; border-radius:10px; border:1px solid transparent; background:transparent;
  font-weight:650; font-size:13px; color:var(--muted); cursor:pointer; white-space:nowrap; }
.switch button ha-icon { --mdc-icon-size:18px; }
.switch button.on { background:var(--surface); border-color:var(--line); color:var(--ink); box-shadow:var(--shadow); }
.switch button.on ha-icon { color:var(--accent); }
.root.w-phone .switch { order:3; flex-basis:100%; margin:0 -16px; padding:0 16px; }
.subbody { flex:1; min-height:0; display:flex; flex-direction:column; }
.pane { padding:14px 16px 40px; display:flex; flex-direction:column; gap:14px; }
.pane.fill { padding:0; flex:1; min-height:0; }
.root:not(.w-phone) .pane { padding:20px 24px 40px; }
.root:not(.w-phone) .pane.fill { padding:0; }
.empty { padding:28px; text-align:center; color:var(--muted); font-size:14px; }

/* ---- grids ---- */
.grid2, .grid3 { display:grid; grid-template-columns:minmax(0,1fr); gap:14px; align-items:start; }
.root:not(.w-phone) .grid2, .root:not(.w-phone) .grid3 { grid-template-columns:repeat(2,minmax(0,1fr)); }
.root.w-wide .grid3 { grid-template-columns:repeat(3,minmax(0,1fr)); }

/* ---- segmented ---- */
.seg { display:flex; background:var(--surface2); border:1px solid var(--line); border-radius:13px; padding:3px; gap:3px; }
.seg button { flex:1; border:0; background:transparent; height:34px; border-radius:10px; font-weight:650; font-size:13px; color:var(--muted); cursor:pointer;
  display:inline-flex; align-items:center; justify-content:center; gap:6px; white-space:nowrap; }
.seg button ha-icon { --mdc-icon-size:17px; }
.seg button.on { background:var(--surface); color:var(--ink); box-shadow:0 1px 3px rgba(0,0,0,.08); }
.seg button .n { font-size:11px; background:var(--accent-soft); color:var(--accent); border-radius:999px; padding:1px 6px; }

/* ---- rooms ---- */
.floors { display:flex; flex-direction:column; gap:12px; }
.floorcol { display:flex; flex-direction:column; gap:12px; min-width:0; }
.floorhead { display:none; align-items:center; gap:8px; font-size:12px; letter-spacing:1.3px; text-transform:uppercase; color:var(--muted); font-weight:700; padding:0 4px; min-height:30px; }
.root.w-tablet .floors { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); align-items:start; }
.root.w-wide .floors { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); align-items:start; }
.root.w-wide .floorhead, .root.w-tablet .floorhead { display:flex; }
.root.w-wide .floor-seg { display:none; }
.room { background:var(--surface); border:1px solid var(--line); border-radius:18px; padding:13px 13px 12px; box-shadow:var(--shadow); }
.room.pinned { border-color:color-mix(in oklab,var(--accent) 35%,var(--line)); }
.room .rh { display:flex; align-items:center; gap:8px; margin-bottom:10px; min-height:30px; }
.room .rh b { font-size:15.5px; }
.room .rh .t { font-size:12.5px; color:var(--muted); font-weight:600; }
.room .rh .cnt { font-size:12px; color:var(--muted); font-weight:600; }
.lights { display:grid; grid-template-columns:1fr 1fr; gap:6px; }
.root.w-wide .lights { display:flex; flex-wrap:wrap; }
.root.w-wide .light { flex:1 1 auto; }
.light { display:flex; align-items:center; gap:8px; padding:9px 10px; border-radius:12px; border:1px solid var(--line2); background:var(--surface2);
  cursor:pointer; text-align:left; min-width:0; user-select:none; -webkit-user-select:none; -webkit-touch-callout:none; }
.light ha-icon { --mdc-icon-size:19px; color:var(--faint); flex-shrink:0; }
.light span { font-size:12.5px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:var(--ink2); }
.light small { margin-left:auto; font-size:11px; color:var(--muted); font-weight:600; padding-left:4px; }
.light.on { background:color-mix(in oklab,#E8B84E 20%,var(--surface)); border-color:color-mix(in oklab,#E8B84E 45%,var(--line)); }
.light.on ha-icon { color:#D9A030; }
.light.na { opacity:.5; }
.light.busy { opacity:.7; }
.mediarow { display:flex; align-items:center; gap:9px; margin-top:8px; padding:8px 10px; border-radius:12px; background:var(--surface2); border:1px solid var(--line2); font-size:12.5px; cursor:pointer; }
.mediarow ha-icon { --mdc-icon-size:19px; color:var(--accent); }
.mediarow .mp { width:30px; height:30px; border-radius:9px; border:1px solid var(--line); background:var(--surface); display:grid; place-items:center; cursor:pointer; flex-shrink:0; }
.hint { font-size:11.5px; color:var(--faint); text-align:center; padding:4px 0 0; }

/* ---- lists (security) ---- */
.list { display:flex; flex-direction:column; margin-top:6px; }
.li { display:flex; align-items:center; gap:12px; padding:11px 0; border-top:1px solid var(--line2); }
.li:first-child { border-top:0; }
.li .ic { width:38px; height:38px; border-radius:12px; background:var(--surface2); border:1px solid var(--line2); display:grid; place-items:center; color:var(--ink2); flex-shrink:0; }
.li .ic ha-icon { --mdc-icon-size:21px; }
.li .ic.ok { color:var(--ok); background:var(--ok-soft); border-color:transparent; }
.li .ic.bad { color:var(--crit); background:var(--crit-soft); border-color:transparent; }
.li .ic.meh { color:var(--warn); background:var(--warn-soft); border-color:transparent; }
.li .ic.acc { color:var(--accent); background:var(--accent-soft); border-color:transparent; }
.li .nm { font-weight:650; font-size:14.5px; }
.li .st { font-size:12px; color:var(--muted); margin-top:1px; }
.src { display:inline-flex; gap:3px; margin-left:4px; vertical-align:1px; }
.src i { width:7px; height:7px; border-radius:50%; background:var(--ok); display:inline-block; }
.src i.x { background:var(--crit); } .src i.u { background:var(--faint); }
.cams { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; margin-top:12px; }
.root:not(.w-phone) .cams { grid-template-columns:repeat(3,minmax(0,1fr)); }
.root.w-wide .cams { grid-template-columns:repeat(4,minmax(0,1fr)); }
.cam { aspect-ratio:16/10; border-radius:14px; position:relative; overflow:hidden; cursor:pointer; background:var(--surface2); border:1px solid var(--line2); padding:0; }
.cam.big { grid-column:span 2; grid-row:span 2; }
.root.w-phone .cam.big { grid-row:auto; }
.cam img { width:100%; height:100%; object-fit:cover; display:block; }
.cam .lbl { position:absolute; left:0; right:0; bottom:0; padding:18px 9px 7px; color:#fff; font-size:12px; font-weight:650; display:flex; justify-content:space-between; gap:6px;
  background:linear-gradient(transparent,rgba(0,0,0,.55)); text-align:left; }
.cam .lbl span:last-child { opacity:.85; font-weight:500; }
.cam .tag { position:absolute; top:7px; left:8px; font-size:10px; font-weight:700; color:#fff; background:rgba(0,0,0,.4); padding:2px 6px; border-radius:6px; letter-spacing:.4px; }
.cam .noimg { position:absolute; inset:0; display:grid; place-items:center; color:var(--faint); }

/* ---- climate (Airzone embed + other heat) ---- */
.az-host { display:block; border-radius:18px; overflow:visible; }
.hx-grid { display:grid; grid-template-columns:minmax(0,1fr); gap:14px; }
.root:not(.w-phone) .hx-grid { grid-template-columns:repeat(2,minmax(0,1fr)); }
.root.w-wide .hx-grid { grid-template-columns:repeat(3,minmax(0,1fr)); }
.hx { background:var(--surface); border:1px solid var(--line); border-radius:18px; box-shadow:var(--shadow); padding:16px; display:flex; flex-direction:column; gap:12px; min-width:0; }
.hx .top { display:flex; align-items:center; gap:12px; padding-bottom:12px; border-bottom:1px solid var(--line2); }
.hx .tile { width:44px; height:44px; border-radius:12px; display:grid; place-items:center; background:var(--surface2); color:var(--muted); flex-shrink:0; }
.hx .tile ha-icon { --mdc-icon-size:24px; }
.hx.on .tile { background:color-mix(in oklab,var(--heat) 16%,var(--surface)); color:var(--heat); }
.hx .nm { font-weight:650; font-size:16px; }
.hx .stl { font-size:12px; color:var(--muted); font-weight:600; }
.hx .cur { text-align:center; }
.hx .cur b { font-size:38px; font-weight:300; letter-spacing:-1px; line-height:1; }
.hx .cur small { display:block; font-size:10.5px; letter-spacing:1.2px; text-transform:uppercase; color:var(--muted); font-weight:700; margin-top:4px; }
.hx .steps { display:flex; justify-content:center; gap:22px; flex-wrap:wrap; }
.stepper { display:flex; flex-direction:column; align-items:center; gap:4px; }
.stepper .ctl { display:flex; align-items:center; gap:10px; }
.stepper button { width:36px; height:36px; border-radius:50%; border:1px solid var(--line); background:var(--surface2); color:var(--ink); cursor:pointer; display:grid; place-items:center; font-size:18px; }
.stepper button[disabled] { opacity:.4; cursor:default; }
.stepper b { min-width:44px; text-align:center; font-size:20px; font-weight:700; }
.stepper b.heat { color:var(--heat); }
.stepper small { font-size:10.5px; letter-spacing:1.2px; text-transform:uppercase; color:var(--muted); font-weight:700; }
.hx .foot { display:flex; justify-content:center; gap:10px; flex-wrap:wrap; font-size:12px; color:var(--muted); padding-top:10px; border-top:1px solid var(--line2); }
.toggle { position:relative; width:52px; height:30px; border-radius:999px; border:0; background:var(--line); cursor:pointer; flex-shrink:0; transition:background .2s; }
.toggle::after { content:""; position:absolute; top:4px; left:4px; width:22px; height:22px; border-radius:50%; background:#fff; box-shadow:0 1px 3px rgba(0,0,0,.25); transition:left .2s; }
.toggle.on { background:var(--ok); }
.toggle.on::after { left:26px; }
.toggle.busy { opacity:.6; }
.pills { display:flex; gap:6px; flex-wrap:wrap; justify-content:center; }
.pills button { height:28px; padding:0 10px; border-radius:999px; border:1px solid var(--line); background:var(--surface2); font-size:12px; font-weight:650; color:var(--ink2); cursor:pointer; }
.pills button.on { background:var(--accent-soft); border-color:color-mix(in oklab,var(--accent) 45%,var(--line)); color:var(--ink); }

/* ---- shades embed ---- */
.shade-slot { flex:1; min-height:0; display:flex; }
.shade-slot > * { flex:1; min-width:0; min-height:0; }

/* ---- breakpoints (width classes set from a ResizeObserver) ---- */
.root:not(.w-phone) .view { padding:calc(22px + env(safe-area-inset-top,0px)) 24px 104px; }
.root:not(.w-phone) .routines { margin:0; padding:2px; }
.root:not(.w-phone) .sheet { left:50%; right:auto; bottom:auto; top:50%; width:440px; border-radius:22px; transform:translate(-50%,-46%) scale(.98); opacity:0; pointer-events:none; transition:all .2s; }
.root:not(.w-phone) .sheet.show { transform:translate(-50%,-50%); opacity:1; pointer-events:auto; }
.root:not(.w-phone) .sheet .grab { display:none; }
.root:not(.w-phone) .hdr h1 { font-size:25px; }
.root:not(.w-phone) .subhdr { padding-left:24px; padding-right:24px; }
.root:not(.v-home) .tabs { display:none; }
.root.w-wide .view { padding-bottom:40px; }
.root.w-wide .tabs, .root.w-wide .compact-only { display:none; }
.root.w-wide .toast, .root:not(.v-home) .toast { bottom:calc(24px + env(safe-area-inset-bottom,0px)); }
.pane { padding-bottom:calc(40px + env(safe-area-inset-bottom,0px)); }
.root:not(.w-phone) .pane:not(.fill) { padding-bottom:calc(40px + env(safe-area-inset-bottom,0px)); }
.pane.fill { padding-bottom:env(safe-area-inset-bottom,0px) !important; }
.seg button[disabled] { opacity:.5; cursor:default; }
.root.w-wide:not(.narrow) .hdr .menu { display:none; }
.root.w-wide.v-home .rail { display:flex; flex-direction:column; gap:14px; width:236px; flex-shrink:0; background:var(--rail); border-right:1px solid var(--line); padding:22px 16px; overflow-y:auto; }
.rail .brand { font-size:21px; font-weight:700; letter-spacing:-.2px; }
.rail .clock { font-size:12px; color:var(--muted); margin-top:2px; font-weight:600; }
.rail .nav { display:flex; flex-direction:column; gap:2px; }
.rail .nav button { display:flex; align-items:center; gap:11px; height:40px; padding:0 11px; border:0; border-radius:11px; background:transparent; font-weight:650; font-size:14px; color:var(--ink2); cursor:pointer; text-align:left; }
.rail .nav button ha-icon { color:var(--muted); }
.rail .nav button.on { background:var(--surface); color:var(--ink); box-shadow:var(--shadow); }
.rail .nav button.on ha-icon { color:var(--accent); }
.rail .nav .badge { margin-left:auto; font-size:11px; padding:1px 7px; border-radius:999px; background:var(--warn-soft); color:var(--warn); }
.rail .nav .badge.crit { background:var(--crit-soft); color:var(--crit); }
.rail .nav .chev { margin-left:auto; color:var(--faint); --mdc-icon-size:18px; }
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
.root.w-wide .hdr .people, .root.w-wide .phone-only { display:none; }
.root.w-wide .home-grid { display:grid; grid-template-columns:1.12fr 1fr 1fr; gap:16px; align-items:start; }
.root.w-wide .home-grid .col { display:flex; flex-direction:column; gap:14px; min-width:0; }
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

const LONG_PRESS_MS = 500;
const STEP_SEND_MS = 700;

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
    this._steps = new Map();
    this._view = "home";
    this._floor = null;
    this._scroll = {};
    this._lists = {};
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
  set route(route) {
    this._route = route;
    const view = viewFromPath(route && route.path, this._viewKeys());
    if (view !== this._view) this._setView(view);
  }
  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (first) this._subscribeForecast();
    this._feedEmbeds();
    // Coalesce bursts of state updates into one render per frame.
    if (this._raf) return;
    const run = () => { this._raf = null; this._maybeRender(false); };
    this._raf = typeof requestAnimationFrame !== "undefined" ? requestAnimationFrame(run) : (run(), null);
  }

  connectedCallback() {
    ensureFont();
    if (!this._built) this._build();
    this._timer = setInterval(() => this._maybeRender(true), 30000);
    if (this._hass && !this._unsubs.length) this._subscribeForecast();
    if (typeof ResizeObserver !== "undefined") {
      this._ro = new ResizeObserver(() => this._applyWidth());
      this._ro.observe(this);
    }
    this._applyWidth();
    // HA sets panel/hass/route before attaching the element: render now.
    this._applyViewClasses();
    this._feedEmbeds();
    this._maybeRender(true);
  }
  disconnectedCallback() {
    clearInterval(this._timer);
    clearTimeout(this._forecastRetry);
    if (this._ro) this._ro.disconnect();
    this._unsubs.forEach((p) => Promise.resolve(p).then((u) => typeof u === "function" && u()).catch(() => {}));
    this._unsubs = [];
  }

  /* ---- data ---- */
  _e(key) { return (this._cfg.entities || {})[key]; }
  _s(id) { return id && this._hass ? this._hass.states[id] : undefined; }
  _v(id) { const s = this._s(id); return s ? s.state : undefined; }
  _a(id, attr) { const s = this._s(id); return s ? s.attributes[attr] : undefined; }
  _viewKeys() { return ((this._cfg && this._cfg.views) || []).map((v) => v.key).concat(this._cfg && this._cfg.views ? [] : VIEW_KEYS); }
  _views() { return (this._cfg && this._cfg.views) || VIEW_KEYS.map((k) => ({ key: k, name: k[0].toUpperCase() + k.slice(1), icon: "mdi:circle-outline" })); }

  _watched() {
    const c = this._cfg;
    const ids = [this._e("context")];
    if (this._view === "home") {
      ids.push(...Object.values(c.entities || {}));
      (c.people || []).forEach((p) => ids.push(p.entity_id));
      const cl = c.climate || {};
      (cl.zones || []).forEach((z) => ids.push(z.entity_id));
      (cl.fireplaces || []).forEach((f) => ids.push(f.switch, f.entity_id));
      (cl.radiant || []).forEach((r) => ids.push(r.entity_id));
      (cl.bed || []).forEach((b) => ids.push(b.entity_id));
      ids.push(cl.outside, cl.away_schedule, cl.return_date);
      Object.values(c.weather || {}).forEach((v) => typeof v === "string" && v.includes(".") && ids.push(v));
      ids.push("input_boolean.movie_mode");
    } else if (this._view === "rooms") {
      ids.push(...(this._roomIds || []), "input_boolean.movie_mode");
      Object.values((c.rooms || {}).temperature || {}).forEach((t) => ids.push(t));
    } else if (this._view === "security") {
      const s = c.security || {};
      ids.push(this._e("security"), s.alarm, s.dog_door);
      (s.garages || []).forEach((g) => ids.push(g.entity_id));
      (s.openings || []).forEach((o) => ids.push(o.entity_id));
      (s.safety || []).forEach((o) => ids.push(o.entity_id));
      (s.cameras || []).forEach((o) => ids.push(o.snapshot));
    } else if (this._view === "climate") {
      const cl = c.climate || {};
      (cl.fireplaces || []).forEach((f) => ids.push(f.switch, f.entity_id, f.flame, f.fan));
      (cl.radiant || []).forEach((r) => ids.push(r.entity_id));
      (cl.bed || []).forEach((b) => ids.push(b.entity_id));
      (cl.air || []).forEach((a) => ids.push(a.entity_id, a.pm25));
    }
    return ids.filter(Boolean);
  }

  _subscribeForecast() {
    const entity = (this._cfg && this._cfg.weather && this._cfg.weather.forecast) || null;
    if (!entity || !this._hass || !this._hass.connection || this._unsubs.length) return;
    this._forecastError = false;
    for (const type of ["daily", "hourly"]) {
      const p = this._hass.connection.subscribeMessage(
        (msg) => { this._forecast[type] = msg.forecast || []; if (this._view === "home") this._maybeRender(true); },
        { type: "weather/subscribe_forecast", entity_id: entity, forecast_type: type },
      );
      p.catch(() => {
        // Release the other (possibly successful) subscription too, then retry both.
        const all = this._unsubs;
        this._unsubs = [];
        all.forEach((q) => Promise.resolve(q).then((u) => typeof u === "function" && u()).catch(() => {}));
        this._forecastError = true;
        this._maybeRender(true);
        clearTimeout(this._forecastRetry);
        this._forecastRetry = setTimeout(() => this.isConnected && this._subscribeForecast(), 60000);
      });
      this._unsubs.push(p);
    }
  }

  _maybeRender(force) {
    if (!this._built || !this._hass || !this._cfg) return;
    if (this._pointerDown && !force) { this._deferred = true; return; }
    let changed = force;
    if (this._view === "rooms" && this._hass.entities !== this._lastEntities) { this._lastEntities = this._hass.entities; changed = true; }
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
    this.shadowRoot.innerHTML = `<style>${CSS}</style><div class="root v-home"><div class="app">
      <aside class="rail"></aside>
      <main class="main">
        <div class="view home-view"></div>
        <div class="sub" hidden><header class="subhdr"></header><div class="subbody">
          <div class="pane" data-pane="rooms" hidden></div>
          <div class="pane" data-pane="security" hidden></div>
          <div class="pane" data-pane="climate" hidden><div class="az-slot"></div><div class="climate-extra"></div></div>
          <div class="pane fill" data-pane="shades" hidden><div class="shade-slot"></div></div>
        </div></div>
      </main>
      <nav class="tabs"></nav>
      <div class="backdrop"></div><div class="sheet"></div><div class="toast"></div></div></div>`;
    const q = (s) => this.shadowRoot.querySelector(s);
    this._root = q(".root");
    this._root.classList.toggle("narrow", !!this._narrow);
    this._main = q(".main");
    this._rail = q(".rail");
    this._homeEl = q(".home-view");
    this._subEl = q(".sub");
    this._subHdr = q(".subhdr");
    this._tabs = q(".tabs");
    this._panes = {};
    this.shadowRoot.querySelectorAll("[data-pane]").forEach((el) => { this._panes[el.dataset.pane] = el; });
    this.shadowRoot.addEventListener("click", (ev) => this._onClick(ev));
    this.shadowRoot.addEventListener("contextmenu", (ev) => this._onContext(ev));
    this.shadowRoot.addEventListener("pointerdown", (ev) => this._onPointerDown(ev));
    this.shadowRoot.addEventListener("pointermove", (ev) => this._onPointerMove(ev));
    // Leaving the chip cancels a hold (pointerleave does not bubble; pointerout does).
    this.shadowRoot.addEventListener("pointerout", (ev) => {
      const chip = ev.target.closest && ev.target.closest("[data-toggle]");
      if (chip && !chip.contains(ev.relatedTarget)) { clearTimeout(this._holdTimer); this._holdStart = null; }
    });
    ["pointerup", "pointercancel"].forEach((t) => this.shadowRoot.addEventListener(t, () => this._onPointerEnd()));
    const initial = viewFromPath(this._route && this._route.path, this._viewKeys());
    this._view = initial;
  }

  _applyWidth() {
    if (!this._root) return;
    const w = this.clientWidth || (typeof window !== "undefined" ? window.innerWidth : 1024);
    const cls = widthClass(w);
    if (cls === this._wcls) return;
    this._root.classList.remove("w-phone", "w-tablet", "w-wide");
    this._root.classList.add(cls);
    this._wcls = cls;
    this._maybeRender(true);
  }

  _applyViewClasses() {
    if (!this._root) return;
    for (const k of ["home", ...VIEW_KEYS]) this._root.classList.toggle(`v-${k}`, this._view === k);
    const home = this._view === "home";
    this._homeEl.hidden = !home;
    this._subEl.hidden = home;
    for (const [k, el] of Object.entries(this._panes)) el.hidden = k !== this._view;
  }

  _setView(view) {
    if (!this._built) { this._view = view; return; }
    if (this._main) this._scroll[this._view] = this._main.scrollTop;
    const entering = view !== this._view;
    this._view = view;
    this._applyViewClasses();
    this._feedEmbeds();
    if (entering && view === "climate" && this._az) this._airzoneToZones();
    this._render();
    if (this._main) this._main.scrollTop = this._scroll[view] || 0;
  }

  _go(view) {
    if (view === this._view) return;
    const prefix = (this._route && this._route.prefix) || "/home-dashboard";
    const st = typeof history !== "undefined" ? history.state : null;
    if (view === "home") {
      // Came here from Home inside the app: go back, so browser back/forward stay natural.
      if (st && st.hdFromHome) { history.back(); return; }
      this._navigate(prefix);
    } else if (this._view === "home") {
      this._navigate(`${prefix}/${view}`, { state: { hdFromHome: true } });
    } else {
      // Switching between sub-dashboards replaces the entry (keeps the "from Home" marker).
      this._navigate(`${prefix}/${view}`, { replace: true, state: st });
    }
    this._setView(view);
  }

  _render() {
    if (!this._built || !this._hass || !this._cfg) return;
    const target = this._view === "home" ? this._homeEl : this._panes[this._view];
    const keep = {};
    if (target) target.querySelectorAll(".strip,.routines").forEach((el, i) => { keep[i] = el.scrollLeft; });
    try {
      this._renderChrome();
      if (this._view === "home") this._renderHome();
      else {
        if (this._view === "rooms") this._renderRooms();
        else if (this._view === "security") this._renderSecurity();
        else if (this._view === "climate") this._renderClimate();
        else if (this._view === "shades") this._renderShades();
        this._renderSubHeader();
      }
    } catch (err) {
      console.error("home-dashboard-panel render failed", err);
      const html = `<div class="card"><h2>${I("mdi:alert-circle-outline")} Home dashboard</h2><div class="note">Something in the data could not be shown (${esc(err && err.message)}). The rest of Home Assistant is unaffected.</div></div>`;
      if (this._view === "home") this._homeEl.innerHTML = html;
      else if (this._view === "climate") this._panes.climate.querySelector(".climate-extra").innerHTML = html;
      else if (this._view !== "shades") this._panes[this._view].innerHTML = html;
      return;
    }
    if (target) target.querySelectorAll(".strip,.routines").forEach((el, i) => { if (keep[i]) el.scrollLeft = keep[i]; });
  }

  /* ---- chrome: rail (wide Home) and bottom tabs (phone/tablet Home) ---- */
  _renderChrome() {
    const sec = this._s(this._e("security"));
    const secIssues = (sec && sec.attributes.issues) || [];
    const level = sec ? sec.state : "unknown";
    const att = (this._s(this._e("attention")) || { attributes: {} }).attributes.items || [];
    const mode = this._v(this._e("context")) || "day";
    const now = new Date();
    const dateLine = `${this._fmt(now, { weekday: "long", month: "short", day: "numeric" })} · ${this._time(now)}`;
    const badge = (k) => {
      if (k === "home" && att.length) return `<span class="badge">${att.length}</span>`;
      if (k === "security" && secIssues.length) return `<span class="badge ${level === "warn" || level === "info" ? "" : "crit"}">${secIssues.length}</span>`;
      return k === "home" ? "" : I("mdi:chevron-right", "chev");
    };
    const nav = [{ key: "home", name: "Home", icon: "mdi:home-variant-outline" }, ...this._views()];
    if (this._view === "home") {
      this._rail.innerHTML = `<div><div class="brand">Home</div><div class="clock">${esc(dateLine)}</div></div>
        <div class="who">${this._people(false)}</div>
        <div class="nav">${nav.map((n) => `<button class="${n.key === "home" ? "on" : ""}" data-view="${n.key}">${I(n.icon)}${esc(n.name)}${badge(n.key)}</button>`).join("")}</div>
        <div class="sect">ROUTINES</div><div class="rlist">${this._routines(mode).slice(0, 6).map((r) => `<button class="${r.on ? "on" : ""}" data-routine="${r.key}" ${this._pending.has(`routine:${r.key}`) ? "disabled" : ""}>${I(r.icon)}${esc(r.name)}</button>`).join("")}</div>
        <div style="flex:1"></div>${(this._cfg.links || []).length ? `<div class="sect">OTHER DASHBOARDS</div>
        <div class="links">${(this._cfg.links || []).map((l) => `<button data-path="${esc(l.path)}">${esc(l.title)} ↗</button>`).join("")}</div>` : ""}`;
      this._tabs.innerHTML = nav.map((n) => `<button class="tab ${n.key === "home" ? "on" : ""}" data-view="${n.key}">${I(n.icon)}${esc(n.name)}${
        n.key === "security" && secIssues.length ? `<span class="dot ${level === "warn" || level === "info" ? "" : "crit"}"></span>` : n.key === "home" && att.length ? '<span class="dot"></span>' : ""}</button>`).join("");
    }
  }

  _renderSubHeader() {
    const v = this._views().find((x) => x.key === this._view) || { name: this._view };
    const sub = this._subtitle(this._view);
    const sec = this._s(this._e("security"));
    const secCount = ((sec && sec.attributes.issues) || []).length;
    this._subHdr.innerHTML = `<button class="back" data-view="home" aria-label="Back to Home">${I("mdi:chevron-left")}Home</button>
      <div class="sh-title"><h1>${esc(v.name)}</h1>${sub ? `<div class="sub2">${esc(sub)}</div>` : ""}</div>
      <div class="switch">${this._views().map((x) => `<button class="${x.key === this._view ? "on" : ""}" data-view="${x.key}">${I(x.icon)}${esc(x.name)}${x.key === "security" && secCount ? ` <span class="pill warn" style="padding:0 6px;font-size:11px">${secCount}</span>` : ""}</button>`).join("")}</div>`;
    const sw = this._subHdr.querySelector(".switch");
    const on = sw && sw.querySelector("button.on");
    if (sw && on && sw.scrollWidth > sw.clientWidth) sw.scrollLeft = Math.max(0, on.offsetLeft - (sw.clientWidth - on.offsetWidth) / 2);
  }

  _subtitle(view) {
    if (view === "rooms") {
      const n = this._roomsOn;
      return n == null ? "" : n ? `${n} light${n === 1 ? "" : "s"} or fan${n === 1 ? "" : "s"} on` : "Everything is off";
    }
    if (view === "security") {
      const sec = this._s(this._e("security"));
      return sec ? `${sec.attributes.title} · ${sec.attributes.subtitle}` : "";
    }
    if (view === "climate") return "Airzone zones & schedules · fireplaces, floors & bed";
    if (view === "shades") {
      const sa = this._v("input_boolean.shade_automation");
      return sa === "off" ? "Shade automation paused" : sa === "on" ? "Shade automation on" : "";
    }
    return "";
  }

  /* ---- Home (hub) ---- */
  _renderHome() {
    const mode = this._v(this._e("context")) || "day";
    const now = new Date();
    const lp = localParts(now, this._tz());
    const dateLine = `${this._fmt(now, { weekday: "long", month: "short", day: "numeric" })} · ${this._time(now)}`;
    const sec = this._s(this._e("security"));
    const secIssues = (sec && sec.attributes.issues) || [];
    const att = (this._s(this._e("attention")) || { attributes: {} }).attributes.items || [];
    const hdr = `<div class="hdr"><button class="menu" data-menu title="Menu">${I("mdi:menu")}</button><div class="grow"><h1>${greeting(lp.hour)}</h1><div class="sub">${esc(dateLine)}</div></div>
      <div class="people">${this._people(true)}</div></div>`;
    const routines = `<div class="compact-only"><div class="kicker">${I("mdi:play-circle-outline")} Routines</div><div class="routines" style="margin-top:8px">${this._routines(mode).map((r) => `<button class="routine ${r.on ? "on" : ""}" data-routine="${r.key}" ${this._pending.has(`routine:${r.key}`) ? "disabled" : ""}>${I(r.icon)}<b>${esc(r.name)}</b><span>${esc(r.desc)}</span></button>`).join("")}</div></div>`;
    const links = (this._cfg.links || []).length ? `<div class="compact-only"><div class="kicker">${I("mdi:view-dashboard-outline")} Other dashboards</div><div class="chips" style="margin-top:8px">${(this._cfg.links || []).map((l) => `<button class="pill" data-path="${esc(l.path)}">${l.icon ? I(l.icon) : ""}${esc(l.title)} ↗</button>`).join("")}</div></div>` : "";
    this._homeEl.innerHTML = `${hdr}${this._critical(secIssues)}${this._context(mode, secIssues, att)}${routines}
      <div class="home-grid"><div class="col">${this._security(sec)}${this._attention(att)}</div><div class="col">${this._climate()}</div><div class="col">${this._weather(now)}</div></div>${links}`;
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

  _securityStats(a) {
    const st = a.stats || {};
    const alarm = (st.alarm || {}).state;
    const doors = { locked: 0, total: 0, ...(st.doors || {}) }, gar = { closed: 0, total: 0, ...(st.garages || {}) }, op = { open: 0, total: 0, ...(st.openings || {}) };
    return [
      { icon: alarm && alarm.startsWith("armed") ? "mdi:shield-home" : "mdi:shield-off-outline", b: (st.alarm || {}).label || "—", s: "Alarm", cls: "" },
      { icon: doors.locked === doors.total ? "mdi:lock" : "mdi:lock-open-variant", b: doors.locked === doors.total ? `${doors.locked} locked` : `${(doors.total || 0) - (doors.locked || 0)} not locked`, s: "Doors", cls: doors.locked === doors.total ? "" : "bad" },
      { icon: gar.closed === gar.total ? "mdi:garage" : "mdi:garage-open-variant", b: gar.closed === gar.total ? `${gar.closed} closed` : `${(gar.total || 0) - (gar.closed || 0)} not closed`, s: "Garages", cls: gar.closed === gar.total ? "" : "bad" },
      { icon: op.open ? "mdi:door-open" : "mdi:door-closed", b: op.open ? `${op.open} open` : "All closed", s: "Doors & windows", cls: op.open ? "bad" : "" },
    ];
  }

  _security(sec, full = false) {
    if (!sec || isBad(sec.state)) {
      return `<div class="card"><div class="sec-head"><div class="sec-ico warn">${I("mdi:shield-alert-outline")}</div><div class="grow"><div class="sec-title">Security status unavailable</div><div class="sec-sub">The Home Dashboard integration is not reporting.</div></div></div></div>`;
    }
    const a = sec.attributes;
    const level = sec.state;
    const shown = (a.issues || []).filter((x) => x.severity !== "critical");
    this._lists.security = shown;
    const icon = level === "ok" ? "mdi:shield-check" : level === "warn" || level === "info" ? "mdi:shield-alert-outline" : "mdi:shield-alert";
    const dog = a.dog_door;
    const notes = [];
    if (dog && dog.state === "open") notes.push(`${I("mdi:dog-side")} Dog door open · ${esc(ageText(dog.since))}`);
    notes.push(`<span class="grow"></span>${a.safety_clear === true ? `${I("mdi:smoke-detector-variant")} Smoke & CO clear` : ""}`);
    return `<div class="card">
      <div class="sec-head"><div class="sec-ico ${esc(level)}">${I(icon)}</div>
        <div class="grow"><div class="sec-title">${esc(a.title)}</div><div class="sec-sub">${esc(a.subtitle)}</div></div>
        ${full ? "" : `<button class="link" data-view="security">Security ›</button>`}</div>
      ${shown.length ? `<div class="issues">${shown.map((x, i) => this._issueRow(x, i, "security")).join("")}</div>` : ""}
      <div class="sec-grid">${this._securityStats(a).map((t) => `<button class="stat ${t.cls}" data-view="security">${I(t.icon)}<b>${esc(t.b)}</b><span>${esc(t.s)}</span></button>`).join("")}</div>
      <div class="note">${notes.join(" ")}</div></div>`;
  }

  _attention(items) {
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
    return `<div class="zone" data-view="climate"><div class="temp">${cur == null ? "—" : `${Math.round(cur)}°`}</div><div class="grow"><div class="nm">${esc(z.name)}</div><div class="st">${stTxt}</div>${bar}</div>${I("mdi:chevron-right", "muted")}</div>`;
  }

  _climate() {
    const cl = this._cfg.climate || {};
    const zones = cl.zones || [];
    const inside = zones.map((z) => this._s(z.entity_id)).filter((s) => s && s.state !== "off" && !isBad(s.state)).map((s) => num(s.attributes.current_temperature)).filter((v) => v != null);
    const out = num(this._v(cl.outside));
    const away = this._v(cl.away_schedule) === "on";
    const minis = [];
    (cl.fireplaces || []).forEach((f) => {
      if (this._v(f.switch) === "on") minis.push(`<span class="mini heat" data-view="climate">${I("mdi:fireplace")} ${esc(f.short || f.name)} · ${esc(ageText(this._s(f.switch).last_changed))}</span>`);
    });
    (cl.radiant || []).forEach((r) => {
      const s = this._s(r.entity_id);
      if (s && s.state === "heat") minis.push(`<span class="mini ${s.attributes.hvac_action === "heating" ? "heat" : ""}" data-view="climate">${I("mdi:heating-coil")} ${esc(r.name)} ${num(s.attributes.current_temperature) == null ? "" : `${Math.round(s.attributes.current_temperature)}°`}</span>`);
    });
    (cl.bed || []).forEach((b) => {
      const s = this._s(b.entity_id);
      if (s && s.state !== "off" && !isBad(s.state)) minis.push(`<span class="mini heat" data-view="climate">${I("mdi:bed")} ${esc(b.name)} ${num(s.attributes.temperature) == null ? "" : `${Math.round(s.attributes.temperature)}°`}</span>`);
    });
    if (!minis.length) minis.push(`<span class="mini" data-view="climate">${I("mdi:fireplace-off")} Fireplaces off</span>`);
    return `<div class="card"><h2>${I("mdi:thermostat")} Climate <span class="grow"></span><button class="link" data-view="climate">Adjust ›</button></h2>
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
    const days = daily.filter((d) => safeDate(d.datetime) && forecastDay(d.datetime, tz) >= today).slice(0, 5);
    let td = days.length && forecastDay(days[0].datetime, tz) === today ? days[0] : null;
    hourly = hourly.filter((h) => safeDate(h.datetime));
    let hi = hourly.findIndex((h) => safeDate(h.datetime) > new Date(now.getTime() - 3600000));
    if (hi < 0) hi = 0;
    const hours = hourly.slice(hi, hi + 8);
    if (!td) {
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
    return `<div class="card"><h2>${I("mdi:weather-partly-cloudy")} Weather <span class="grow"></span>${w.full_path ? `<button class="link" data-path="${esc(w.full_path)}">Full forecast ↗</button>` : ""}</h2>
      <div class="row" style="margin-top:12px"><div class="wx-now grow" data-more="${esc(w.condition || "")}"><span class="big">${t == null ? "—" : `${Math.round(t)}°`}</span>${I(WEATHER_ICON[cond] || "mdi:weather-cloudy")}
        <div><div style="font-weight:650">${esc(WEATHER_NAME[cond] || cond || "")}</div><div class="muted" style="font-size:12.5px">Feels ${fl == null ? "—" : `${Math.round(fl)}°`}</div></div></div>
        ${td ? `<div class="wx-hilo">${td.partial ? '<span style="font-size:11px">Rest of today</span><br>' : ""}<b>${r0(num(td.temperature))}°</b> / ${r0(num(td.templow))}°<div>${esc(WEATHER_NAME[td.condition] || td.condition || "")}${num(td.precipitation) ? ` · ${Math.round(num(td.precipitation) * 100) / 100}"` : ""}</div></div>` : ""}</div>
      ${snowToday || (depth != null && depth > 0) ? `<div class="row" style="margin-top:10px;gap:6px;flex-wrap:wrap"><span class="pill accent">${I("mdi:snowflake")} Snow ${snowToday ? "expected today" : "on the ground"}</span>${depth == null ? "" : `<span class="pill" data-more="${esc(w.snow_depth)}">${I("mdi:ruler")} Snow depth ${depth}"</span>`}</div>` : ""}
      <div class="wx-metrics">${metric("Wind", w.wind, " mph")}${metric("Gust today", w.gust_max, " mph")}${metric("Humidity", w.humidity, "%")}${metric("Rain today", w.rain_today, '"', 2)}</div>
      ${hours.length ? `<div class="strip">${hours.map((h, i) => `<div class="${i === 0 ? "now" : ""}">${i === 0 ? "Now" : this._fmt(new Date(h.datetime), { hour: "numeric" }).replace(" ", "").toLowerCase()}${I(WEATHER_ICON[h.condition] || "mdi:weather-cloudy")}<b>${r0(num(h.temperature))}°</b></div>`).join("")}</div>` : ""}
      ${days.length ? `<div class="days">${days.map((d) => { const pc = (v) => ((v - lo) / (hiT - lo || 1)) * 100; return `<div class="day"><span>${forecastDay(d.datetime, tz) === today ? "Today" : weekdayOf(forecastDay(d.datetime, tz))}</span>${I(WEATHER_ICON[d.condition] || "mdi:weather-cloudy")}<div class="tbar"><i style="left:${pc(num(d.templow))}%;right:${100 - pc(num(d.temperature))}%"></i></div><span class="hl"><span class="muted">${r0(num(d.templow))}°</span> ${r0(num(d.temperature))}°</span></div>`; }).join("")}</div>` : `<div class="note">${this._forecastError ? "Forecast unavailable · retrying" : "Loading forecast…"}</div>`}
      <div class="wx-foot">${rise ? `<span>${I("mdi:weather-sunset-up")} ${this._time(rise)}</span>` : ""}${set ? `<span>${I("mdi:weather-sunset-down")} ${this._time(set)}</span>` : ""}<span>${I("mdi:access-point")} ${esc(w.source_label || "")}</span></div></div>`;
  }

  _context(mode, secIssues) {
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
        <div class="row" style="margin-top:12px;gap:8px;flex-wrap:wrap"><button class="btn" data-view="security">${I("mdi:cctv")} Cameras & security</button></div></div>`;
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
        <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn primary" data-routine="sleep">${I("mdi:power-sleep")} Sleep</button><button class="btn" data-view="rooms">${I("mdi:lightbulb-outline")} Lights</button><span class="grow"></span><span class="sub" style="font-size:12px">Closes garages · locks doors · arms Home · shades + lights off</span></div></div>`;
    }
    return "";
  }

  /* ---- Rooms ---- */
  _renderRooms() {
    const pane = this._panes.rooms;
    const rc = this._cfg.rooms || {};
    const areaNames = { ...(this._cfg.area_names || {}) };
    Object.entries(this._hass.areas || {}).forEach(([id, a]) => { if (a && a.name) areaNames[id] = a.name; });
    const model = buildRooms(this._hass.states, this._hass.entities || {}, this._hass.devices || {}, rc, areaNames);
    this._roomIds = model.entityIds;
    this._roomModel = model;
    this._roomsOn = model.floors.reduce((n, f) => n + f.on, 0);
    const floors = model.floors.filter((f) => f.rooms.length);
    if (!this._floor || !floors.some((f) => f.key === this._floor)) this._floor = (floors.find((f) => f.key === "main_floor") || floors[0] || {}).key;
    const mode = this._v(this._e("context")) || "day";
    const wide = this._wcls === "w-wide";
    const routines = `<div class="kicker">${I("mdi:play-circle-outline")} Routines</div><div class="routines">${this._routines(mode).map((r) => `<button class="routine ${r.on ? "on" : ""}" data-routine="${r.key}" ${this._pending.has(`routine:${r.key}`) ? "disabled" : ""}>${I(r.icon)}<b>${esc(r.name)}</b><span>${esc(r.desc)}</span></button>`).join("")}</div>`;
    const seg = `<div class="seg floor-seg">${floors.map((f) => `<button class="${f.key === this._floor ? "on" : ""}" data-floor="${esc(f.key)}">${esc(f.name)}${f.on ? `<span class="n">${f.on}</span>` : ""}</button>`).join("")}</div>`;
    const cols = floors.map((f) => {
      const show = wide || f.key === this._floor || this._wcls === "w-tablet";
      if (!show) return "";
      return `<div class="floorcol"><div class="floorhead">${esc(f.name)}<span class="grow"></span>${f.on ? `<span style="text-transform:none;letter-spacing:0">${f.on} on</span><button class="btn sm" data-alloff="floor:${esc(f.key)}">All off</button>` : ""}</div>
        ${f.rooms.map((r) => this._roomCard(r)).join("")}</div>`;
    }).join("");
    const tabletFloors = this._wcls === "w-tablet";
    pane.innerHTML = `${routines}<div class="kicker">${I("mdi:lightbulb-group-outline")} Rooms</div>${tabletFloors ? "" : seg}
      <div class="floors">${cols}</div>
      <div class="hint">Tap to switch · press and hold (or right-click) for brightness, colour and history</div>`;
  }

  _roomCard(r) {
    const tempId = ((this._cfg.rooms || {}).temperature || {})[r.area_id];
    const t = num(this._v(tempId));
    const pinned = ((this._cfg.rooms || {}).pinned || []).includes(r.area_id);
    const chip = (x, icon) => {
      const busy = this._pending.has(`toggle:${x.entity_id}`);
      return `<button class="light ${x.on ? "on" : ""} ${x.unavailable ? "na" : ""} ${busy ? "busy" : ""}" data-toggle="${esc(x.entity_id)}" title="${esc(x.name)}">${I(icon(x))}<span>${esc(x.name)}</span>${x.brightness ? `<small>${x.brightness}%</small>` : ""}</button>`;
    };
    const lights = r.lights.map((x) => chip(x, (y) => (y.on ? "mdi:lightbulb" : "mdi:lightbulb-outline")));
    const fans = r.fans.map((x) => chip(x, () => "mdi:fan"));
    const media = r.media.map((m) => {
      const s = this._s(m.entity_id);
      const a = (s && s.attributes) || {};
      const grp = (a.group_members || []).filter((g) => g !== m.entity_id).map((g) => this._s(g) && this._s(g).attributes.friendly_name).filter(Boolean);
      const what = a.app_name || a.media_title || a.source || "";
      return `<div class="mediarow" data-more="${esc(m.entity_id)}">${I(m.entity_id.includes("sonos") ? "mdi:speaker" : "mdi:television")}<div class="grow"><b>${esc(m.name)}</b>${what ? ` · ${esc(what)}` : ""}${grp.length ? ` · with ${esc(grp.join(", "))}` : ""}</div><button class="mp" data-mp="${esc(m.entity_id)}" title="Play/pause">${I(m.state === "playing" ? "mdi:pause" : "mdi:play")}</button></div>`;
    });
    return `<div class="room ${pinned ? "pinned" : ""}"><div class="rh"><b>${esc(r.name)}</b>${t != null ? `<span class="t">${Math.round(t)}°</span>` : ""}<span class="grow"></span>
      ${r.on ? `<span class="cnt">${r.on} on</span><button class="btn sm" data-alloff="room:${esc(r.area_id)}">All off</button>` : ""}</div>
      ${lights.length || fans.length ? `<div class="lights">${[...lights, ...fans].join("")}</div>` : ""}${media.join("")}</div>`;
  }

  /* ---- Security ---- */
  _renderSecurity() {
    const pane = this._panes.security;
    const sc = this._cfg.security || {};
    const sec = this._s(this._e("security"));
    const a = (sec && sec.attributes) || {};
    const alarm = this._v(sc.alarm);
    const alarmCard = `<div class="card"><h2>${I("mdi:shield-home-outline")} Alarm <span class="grow"></span><span style="text-transform:none;letter-spacing:0;font-weight:600">${esc(this._a(sc.alarm, "lastArmedBy") ? `Last armed by ${String(this._a(sc.alarm, "lastArmedBy")).split(" ")[0]}` : "")}</span></h2>
      <div class="seg" style="margin-top:12px">${[["disarmed", "Disarmed", "mdi:shield-off-outline", "alarm_disarm", true], ["armed_home", "Home", "mdi:shield-home", "alarm_arm_home", false], ["armed_away", "Away", "mdi:shield-lock", "alarm_arm_away", true]]
        .map(([v, n, i, svc, conf]) => `<button class="${alarm === v ? "on" : ""}" data-alarm="${svc}" data-label="${esc(n)}" ${conf ? 'data-needs-confirm="1"' : ""} ${this._pending.has("alarm") ? "disabled" : ""}>${I(i)} ${esc(n)}</button>`).join("")}</div>
      <div class="note">${isBad(alarm) ? "Alarm panel offline" : `Now: ${esc(alarmLabelJs(alarm))}`}${alarm && alarm.startsWith("arming") ? " · arming…" : ""}</div></div>`;
    const doors = (a.doors || []).map((d, idx) => {
      const ok = d.lock === "locked";
      const bad = d.lock === "unlocked" || d.lock === "jammed" || d.lock === "pending";
      const target = ((d.sources || []).find((s) => !isBad(s.state)) || (d.sources || [])[0] || {}).entity_id;
      const contact = d.open === true ? "open" : d.open === false ? "closed" : "";
      const stateTxt = { locked: "Locked", unlocked: "Unlocked", jammed: "Jammed", pending: "Not confirmed", unknown: "Lock offline" }[d.lock] || d.lock;
      const busy = this._pending.has(`lock:${target}`);
      return `<div class="li"><div class="ic ${bad ? "bad" : ok ? "ok" : "meh"}">${I(ok ? "mdi:lock" : d.lock === "unknown" ? "mdi:lock-question" : "mdi:lock-open-variant")}</div>
        <div class="grow"><div class="nm">${esc(d.name)}</div><div class="st">${esc(stateTxt)}${contact ? ` · ${contact}` : ""}${d.since && !ok ? ` · ${esc(ageText(d.since))}` : ""}
        <span class="src" title="${esc((d.sources || []).map((s) => `${s.label}: ${s.state}`).join(" · "))}">${(d.sources || []).map((s) => `<i class="${s.state === "locked" ? "" : s.state === "unlocked" ? "x" : "u"}"></i>`).join("")}</span></div></div>
        ${target ? `<button class="btn sm ${ok ? "" : "primary"}" data-lock="${ok ? "unlock" : "lock"}:${esc(target)}" data-label="${esc(`${ok ? "Unlock" : "Lock"} ${d.name.toLowerCase()}`)}" ${busy ? "disabled" : ""}>${busy ? "…" : ok ? "Unlock" : "Lock"}</button>` : ""}</div>`;
    }).join("");
    const garages = (sc.garages || []).map((g) => {
      const s = this._s(g.entity_id);
      const v = s ? s.state : "unavailable";
      const closed = v === "closed";
      const busy = this._pending.has(`cover:${g.entity_id}`);
      return `<div class="li"><div class="ic ${closed ? "ok" : isBad(v) ? "meh" : "bad"}">${I(closed ? "mdi:garage-variant" : "mdi:garage-open-variant")}</div>
        <div class="grow"><div class="nm">${esc(g.name)}</div><div class="st">${esc(isBad(v) ? "Opener offline" : v[0].toUpperCase() + v.slice(1))}${s ? ` · ${esc(ageText(s.last_changed))}` : ""}</div></div>
        ${isBad(v) ? "" : `<button class="btn sm ${closed ? "" : "primary"}" data-cover="${closed ? "open_cover" : "close_cover"}:${esc(g.entity_id)}" data-label="${esc(`${closed ? "Open" : "Close"} ${g.name.toLowerCase()}`)}" ${busy ? "disabled" : ""}>${busy ? "…" : closed ? "Open" : "Close"}</button>`}</div>`;
    }).join("");
    const openings = [...(sc.openings || []), ...(sc.dog_door ? [{ name: "Dog door", entity_id: sc.dog_door, soft: true }] : [])].map((o) => {
      const s = this._s(o.entity_id);
      const v = s ? s.state : undefined;
      const open = v === "on";
      return `<div class="li" data-more="${esc(o.entity_id)}" style="cursor:pointer"><div class="ic ${isBad(v) ? "meh" : open ? (o.soft ? "acc" : "bad") : "ok"}">${I(o.soft ? "mdi:dog-side" : open ? "mdi:door-open" : "mdi:door-closed")}</div>
        <div class="grow"><div class="nm">${esc(o.name)}</div><div class="st">${isBad(v) ? "Sensor offline (unknown)" : open ? "Open" : "Closed"}${s ? ` · ${esc(ageText(s.last_changed))}` : ""}</div></div></div>`;
    }).join("");
    const safety = (sc.safety || []).map((o) => {
      const v = this._v(o.entity_id);
      return `<div class="li" data-more="${esc(o.entity_id)}" style="cursor:pointer"><div class="ic ${v === "on" ? "bad" : isBad(v) ? "meh" : "ok"}">${I(v === "on" ? "mdi:alert" : isBad(v) ? "mdi:help" : "mdi:check")}</div>
        <div class="grow"><div class="nm">${esc(o.name)}</div><div class="st">${v === "on" ? "DETECTED" : isBad(v) ? "Offline" : "Clear"}</div></div></div>`;
    }).join("");
    const cams = (sc.cameras || []).filter((c) => this._s(c.snapshot) || this._s(c.live)).map((c) => {
      const s = this._s(c.snapshot) || this._s(c.live);
      const pic = s && s.attributes.entity_picture;
      const ts = s && s.attributes.timestamp ? new Date(s.attributes.timestamp * 1000) : null;
      return `<button class="cam ${c.featured ? "big" : ""}" data-more="${esc(c.live || c.snapshot)}">${pic ? `<img src="${esc(pic)}" alt="${esc(c.name)}" loading="lazy">` : `<span class="noimg">${I("mdi:cctv")}</span>`}
        ${c.indoor ? '<span class="tag">INDOOR</span>' : c.featured ? '<span class="tag">DOORBELL</span>' : ""}<span class="lbl"><span>${esc(c.name)}</span><span>${ts ? esc(ageText(ts)) : ""}</span></span></button>`;
    }).join("");
    pane.innerHTML = `${this._critical(a.issues || [])}
      <div class="grid3">${this._security(sec, true)}${alarmCard}<div class="card"><h2>${I("mdi:garage-variant")} Garage doors</h2><div class="list">${garages || '<div class="empty">No garage doors configured</div>'}</div></div></div>
      <div class="grid3"><div class="card"><h2>${I("mdi:door")} Doors</h2><div class="list">${doors || '<div class="empty">No lock data</div>'}</div><div class="note">${I("mdi:information-outline")} Dots show each lock source. Unlock and garage Open ask to confirm.</div></div>
        <div class="card"><h2>${I("mdi:door-sliding")} Doors & windows</h2><div class="list">${openings}</div></div>
        <div class="card"><h2>${I("mdi:smoke-detector-variant")} Safety</h2><div class="list">${safety}</div></div></div>
      <div class="card"><h2>${I("mdi:cctv")} Cameras <span class="grow"></span><span style="text-transform:none;letter-spacing:0;font-weight:600">Latest snapshots · tap for live view</span></h2><div class="cams">${cams || '<div class="empty">No cameras</div>'}</div></div>`;
    // A snapshot that fails to load shows a camera icon instead of a broken image.
    pane.querySelectorAll(".cam img").forEach((img) => img.addEventListener("error", () => {
      const ph = document.createElement("span");
      ph.className = "noimg";
      ph.innerHTML = I("mdi:cctv-off");
      img.replaceWith(ph);
    }, { once: true }));
  }

  /* ---- Climate: the Airzone card, embedded as-is, plus the other heat sources ---- */
  _ensureAirzone() {
    if (this._az) return this._az;
    const slot = this._panes.climate.querySelector(".az-slot");
    if (!customElements.get("airzone-schedules-card")) {
      slot.innerHTML = `<div class="card"><div class="empty">Loading the Airzone card… (the Airzone Cloud Schedules integration provides it)</div></div>`;
      this._whenDefined("airzone-schedules-card");
      return null;
    }
    const host = document.createElement("div");
    host.className = "az-host";
    // Recolour the Airzone card with this dashboard's palette through the theme
    // variables it reads; its own markup and behaviour are unchanged.
    host.style.cssText = [
      "--primary-color:var(--accent)", "--accent-color:var(--accent)", "--error-color:var(--crit)", "--success-color:var(--ok)",
      "--card-background-color:var(--surface)", "--primary-background-color:var(--surface2)", "--secondary-background-color:var(--surface2)",
      "--primary-text-color:var(--ink)", "--secondary-text-color:var(--muted)", "--divider-color:var(--line)", "--text-primary-color:var(--accent-ink)",
      "--ha-card-background:var(--surface)", "--ha-card-border-color:var(--line)", "--ha-card-border-radius:18px", "--ha-card-box-shadow:var(--shadow)",
      "--primary-font-family:'Instrument Sans',system-ui,sans-serif", "--paper-font-body1_-_font-family:'Instrument Sans',system-ui,sans-serif",
      "--mdc-theme-primary:var(--accent)", "--state-icon-color:var(--muted)",
      "font-family:'Instrument Sans',system-ui,sans-serif", "color:var(--ink)",
    ].join(";");
    const sr = host.attachShadow({ mode: "open" });
    sr.innerHTML = `<style>:host{display:block} airzone-schedules-card{display:block}</style>`;
    // Open on Zones (owner decision). The card reads its starting tab from the
    // localStorage key it shares with the standalone Airzone panel, so set it only
    // while constructing and restore the panel's own remembered tab afterwards.
    const card = withAirzoneTab("zones", () => document.createElement("airzone-schedules-card"));
    const entry = (this._hass.panels && this._hass.panels[(this._cfg.climate || {}).airzone_panel] && this._hass.panels[(this._cfg.climate || {}).airzone_panel].config && this._hass.panels[(this._cfg.climate || {}).airzone_panel].config.config_entry) || (this._cfg.climate || {}).airzone_config_entry;
    card.panel = { config: { config_entry: entry } };
    sr.appendChild(card);
    slot.innerHTML = "";
    slot.appendChild(host);
    this._az = { host, card };
    return this._az;
  }

  /** Show the Airzone card's Zones tab without changing the standalone panel's remembered tab. */
  _airzoneToZones() {
    const card = this._az && this._az.card;
    if (!card || typeof card._switchTab !== "function" || !card.querySelector("#az-tab-zones")) return;
    withAirzoneTab(null, () => card._switchTab("zones"));
  }

  _renderClimate() {
    const fresh = !this._az;
    const az = this._ensureAirzone();
    if (az && fresh) az.card.hass = this._hass;
    const extra = this._panes.climate.querySelector(".climate-extra");
    const cl = this._cfg.climate || {};
    const cards = [];
    (cl.fireplaces || []).forEach((f) => {
      const sw = this._s(f.switch);
      const on = sw && sw.state === "on";
      const c = this._s(f.entity_id);
      const cur = c ? num(c.attributes.current_temperature) : null;
      const steps = [["Flame", f.flame], ["Fan", f.fan]].filter(([, id]) => this._s(id)).map(([label, id]) => this._stepper(label, id, "number"));
      const preset = c && c.attributes.preset_mode;
      cards.push(this._hxCard({ name: f.name, icon: on ? "mdi:fireplace" : "mdi:fireplace-off", on, state: !sw ? "Unavailable" : on ? `On · ${ageText(sw.last_changed)}` : "Off",
        toggle: sw && !isBad(sw.state) ? `switch:${f.switch}` : null, cur, curLabel: "Room", steps, foot: preset && preset !== "Off" ? `Mode: ${preset}` : "", more: f.entity_id }));
    });
    (cl.radiant || []).forEach((r) => {
      const s = this._s(r.entity_id);
      if (!s) return;
      const on = s.state === "heat";
      cards.push(this._hxCard({ name: r.name, icon: "mdi:heating-coil", on: on && s.attributes.hvac_action === "heating", toggleOn: on, state: isBad(s.state) ? "Offline" : on ? (s.attributes.hvac_action === "heating" ? "Heating" : "On · idle") : "Off",
        toggle: isBad(s.state) ? null : `climate_hvac:${r.entity_id}`, cur: num(s.attributes.current_temperature), curLabel: "Floor",
        steps: on ? [this._stepper("Target", r.entity_id, "climate")] : [], foot: num(s.attributes.current_humidity) != null ? `Humidity ${Math.round(s.attributes.current_humidity)}%` : "", more: r.entity_id }));
    });
    (cl.bed || []).forEach((b) => {
      const s = this._s(b.entity_id);
      if (!s) return;
      const on = s.state !== "off" && !isBad(s.state);
      cards.push(this._hxCard({ name: b.name, icon: "mdi:bed", on, state: isBad(s.state) ? "Offline" : on ? "On" : "Off",
        toggle: isBad(s.state) ? null : `climate_onoff:${b.entity_id}`, cur: num(s.attributes.current_temperature), curLabel: "Bed",
        steps: [this._stepper("Target", b.entity_id, "climate")], foot: "", more: b.entity_id }));
    });
    (cl.air || []).forEach((p) => {
      const s = this._s(p.entity_id);
      if (!s) return;
      const on = s.state === "on";
      const pm = num(this._v(p.pm25));
      const presets = s.attributes.preset_modes || [];
      cards.push(this._hxCard({ name: p.name, icon: "mdi:air-purifier", on, state: isBad(s.state) ? "Offline" : on ? `On${s.attributes.preset_mode ? ` · ${s.attributes.preset_mode}` : ""}` : "Off",
        toggle: isBad(s.state) ? null : `fan:${p.entity_id}`, cur: pm, curLabel: "PM2.5 µg/m³", unit: "",
        pills: on && presets.length ? presets.map((m) => `<button class="${s.attributes.preset_mode === m ? "on" : ""}" data-preset="${esc(p.entity_id)}:${esc(m)}">${esc(m[0].toUpperCase() + m.slice(1))}</button>`).join("") : "",
        steps: [], foot: "", more: p.entity_id }));
    });
    extra.innerHTML = `<div class="kicker" style="margin-top:6px">${I("mdi:fireplace")} Fireplaces, floors & bed</div><div class="hx-grid" style="margin-top:10px">${cards.join("")}</div>`;
  }

  _hxCard(o) {
    const busy = o.toggle && this._pending.has(`toggle:${o.toggle}`);
    return `<div class="hx ${o.on ? "on" : ""}"><div class="top"><div class="tile">${I(o.icon)}</div><div class="grow" data-more="${esc(o.more)}" style="cursor:pointer"><div class="nm">${esc(o.name)}</div><div class="stl">${esc(o.state)}</div></div>
      ${o.toggle ? `<button class="toggle ${(o.toggleOn ?? o.on) ? "on" : ""} ${busy ? "busy" : ""}" data-hx="${esc(o.toggle)}" aria-label="${esc(o.name)} on/off"></button>` : ""}</div>
      <div class="cur"><b>${o.cur == null ? "—" : `${Math.round(o.cur)}${o.unit === "" ? "" : "°"}`}</b><small>${esc(o.curLabel)}</small></div>
      ${o.steps && o.steps.length ? `<div class="steps">${o.steps.join("")}</div>` : ""}${o.pills ? `<div class="pills">${o.pills}</div>` : ""}
      ${o.foot ? `<div class="foot">${esc(o.foot)}</div>` : ""}</div>`;
  }

  _stepper(label, entityId, kind) {
    const s = this._s(entityId);
    if (!s) return "";
    const a = s.attributes;
    let value, min, max, step;
    if (kind === "number") { value = num(s.state); min = num(a.min); max = num(a.max); step = num(a.step) || 1; }
    else { value = num(a.temperature); min = num(a.min_temp); max = num(a.max_temp); step = num(a.target_temp_step) || 1; }
    const pending = this._steps.get(entityId);
    const shown = pending ? pending.value : value;
    const dis = isBad(s.state) || shown == null;
    return `<div class="stepper"><div class="ctl"><button data-step="${esc(entityId)}:${kind}:-1" ${dis || (min != null && shown <= min) ? "disabled" : ""}>−</button>
      <b class="${kind === "climate" ? "heat" : ""}">${shown == null ? "—" : `${shown}${kind === "climate" ? "°" : ""}`}</b>
      <button data-step="${esc(entityId)}:${kind}:1" ${dis || (max != null && shown >= max) ? "disabled" : ""}>+</button></div><small>${esc(label)}</small></div>`;
  }

  /* ---- Shades: James's spatial shade dashboard, embedded as-is ---- */
  _renderShades() {
    const slot = this._panes.shades.querySelector(".shade-slot");
    if (!this._shade) {
      if (!customElements.get("shade-dashboard-card")) {
        slot.innerHTML = `<div class="empty">Loading the Shades card… (the Shade Dashboard integration provides it)</div>`;
        this._whenDefined("shade-dashboard-card");
        return;
      }
      const card = document.createElement("shade-dashboard-card");
      const pname = (this._cfg.shades || {}).panel || "shades";
      const panel = this._hass.panels && this._hass.panels[pname];
      if (panel) { card.panel = panel; this._shadeHasPanel = true; }
      slot.innerHTML = "";
      slot.appendChild(card);
      this._shade = card;
      this._shade.hass = this._hass;
    } else if (!this._shadeHasPanel) {
      const panel = this._hass.panels && this._hass.panels[(this._cfg.shades || {}).panel || "shades"];
      if (panel) { this._shade.panel = panel; this._shadeHasPanel = true; }
    }
  }

  _whenDefined(tag) {
    this._waiting = this._waiting || new Set();
    if (this._waiting.has(tag) || typeof customElements === "undefined") return;
    this._waiting.add(tag);
    customElements.whenDefined(tag).then(() => { this._waiting.delete(tag); this._render(); });
  }

  _feedEmbeds() {
    if (!this._hass) return;
    // An exception inside an embedded card must not stall this panel's own updates.
    try {
      if (this._view === "climate" && this._az) this._az.card.hass = this._hass;
      if (this._view === "shades" && this._shade) this._shade.hass = this._hass;
    } catch (err) {
      console.error("home-dashboard-panel: embedded card failed", err);
    }
  }

  /* ---- interaction ---- */
  _onPointerDown(ev) {
    this._pointerDown = true;
    // If the release happens outside this panel we never see it: stop deferring renders anyway.
    clearTimeout(this._pdSafety);
    this._pdSafety = setTimeout(() => this._onPointerEnd(), 2000);
    const t = ev.target.closest("[data-toggle]");
    clearTimeout(this._holdTimer);
    if (!t || (ev.button !== undefined && ev.button !== 0)) return;
    this._held = false;
    this._holdStart = { x: ev.clientX, y: ev.clientY };
    this._holdTimer = setTimeout(() => { this._held = true; this._moreInfo(t.dataset.toggle); }, LONG_PRESS_MS);
  }
  _onPointerMove(ev) {
    const s = this._holdStart;
    if (s && Math.hypot(ev.clientX - s.x, ev.clientY - s.y) > 10) { clearTimeout(this._holdTimer); this._holdStart = null; }
  }
  _onPointerEnd() {
    clearTimeout(this._pdSafety);
    clearTimeout(this._holdTimer);
    this._holdStart = null;
    this._pointerDown = false;
    if (this._deferred) { this._deferred = false; setTimeout(() => this._maybeRender(false), 0); }
  }
  _onContext(ev) {
    const t = ev.target.closest("[data-toggle]");
    if (!t) return;
    ev.preventDefault();
    clearTimeout(this._holdTimer);
    if (this._held) return; // the long-press timer already opened it
    this._held = true;
    this._moreInfo(t.dataset.toggle);
  }

  _onClick(ev) {
    const t = ev.target.closest("[data-act],[data-routine],[data-view],[data-path],[data-more],[data-menu],[data-confirm-yes],[data-close],.backdrop,[data-toggle],[data-alloff],[data-floor],[data-mp],[data-alarm],[data-lock],[data-cover],[data-hx],[data-step],[data-preset]");
    if (!t) return;
    if (t.classList.contains("backdrop") || t.hasAttribute("data-close")) return this._closeSheet();
    if (t.hasAttribute("data-menu")) return this.dispatchEvent(new Event("hass-toggle-menu", { bubbles: true, composed: true }));
    if (t.dataset.confirmYes !== undefined) { const run = this._confirmRun; this._closeSheet(); if (run) run(); return; }
    if (t.dataset.view) return this._go(t.dataset.view);
    if (t.dataset.path) return this._navigate(t.dataset.path);
    if (t.dataset.toggle) {
      if (this._held) { this._held = false; return; }
      const eid = t.dataset.toggle;
      return this._busyCall(`toggle:${eid}`, eid.split(".")[0], "toggle", { entity_id: eid }, null, 4000);
    }
    if (t.dataset.mp) { ev.stopPropagation(); return this._call("media_player", "media_play_pause", { entity_id: t.dataset.mp }, "Play/pause sent"); }
    if (t.dataset.more) return this._moreInfo(t.dataset.more);
    if (t.dataset.floor) { this._floor = t.dataset.floor; return this._render(); }
    if (t.dataset.alloff) return this._allOff(t.dataset.alloff);
    if (t.dataset.alarm) {
      if (this._pending.has("alarm")) return this._toast("Alarm command in progress");
      const run = () => this._busyCall(`alarm`, "alarm_control_panel", t.dataset.alarm, { entity_id: (this._cfg.security || {}).alarm }, `${t.dataset.label} sent`, 8000);
      return t.dataset.needsConfirm ? this._confirm(t.dataset.label === "Disarmed" ? "Disarm" : `Arm ${t.dataset.label.toLowerCase()}`, t.dataset.label === "Disarmed" ? "Turn the alarm off?" : "Arm the alarm in Away mode? Motion inside will trigger it.", run) : run();
    }
    if (t.dataset.lock) {
      const [svc, eid] = t.dataset.lock.split(":");
      const run = () => this._busyCall(`lock:${eid}`, "lock", svc, { entity_id: eid }, `${t.dataset.label} sent`, 15000);
      return svc === "unlock" ? this._confirm(t.dataset.label, "This unlocks the door.", run) : run();
    }
    if (t.dataset.cover) {
      const [svc, eid] = t.dataset.cover.split(":");
      const run = () => this._busyCall(`cover:${eid}`, "cover", svc, { entity_id: eid }, `${t.dataset.label} sent`, 30000);
      return svc === "open_cover" ? this._confirm(t.dataset.label, "This opens the garage door.", run) : run();
    }
    if (t.dataset.hx) return this._hxToggle(t.dataset.hx);
    if (t.dataset.step) return this._step(t.dataset.step);
    if (t.dataset.preset) { const [eid, mode] = t.dataset.preset.split(/:(.+)/); return this._call("fan", "set_preset_mode", { entity_id: eid, preset_mode: mode }, `${mode} mode`); }
    if (t.dataset.routine) {
      const key = t.dataset.routine;
      const r = ROUTINES[key];
      if (!r || this._pending.has(`routine:${key}`)) return;
      const run = () => this._busyCall(`routine:${key}`, r.call[0], r.call[1], r.call[2], r.toggle ? `${r.name} toggled` : `${r.name} started`, 5000);
      return r.confirm ? this._confirm(r.name, r.confirm, run) : run();
    }
    if (t.dataset.act) {
      const [list, idx] = t.dataset.act.split(":");
      const item = (this._lists[list] || [])[Number(idx)];
      if (!item || !item.action) return;
      const a = item.action;
      const data = { ...(a.data || {}) };
      if (a.target && a.target.length) data.entity_id = a.target.length === 1 ? a.target[0] : a.target;
      const run = () => this._busyCall(item.key, a.domain, a.service, data, `${a.label} sent`, 15000);
      return a.confirm ? this._confirm(a.label, item.title, run) : run();
    }
  }

  _allOff(spec) {
    const [kind, key] = spec.split(/:(.+)/);
    const model = this._roomModel || { floors: [] };
    const rooms = kind === "floor" ? ((model.floors.find((f) => f.key === key) || {}).rooms || []) : model.floors.flatMap((f) => f.rooms).filter((r) => r.area_id === key);
    const lights = rooms.flatMap((r) => r.lights.filter((l) => l.on).map((l) => l.entity_id));
    const fans = rooms.flatMap((r) => r.fans.filter((l) => l.on).map((l) => l.entity_id));
    if (lights.length) this._call("light", "turn_off", { entity_id: lights }, `${lights.length + fans.length} off`);
    if (fans.length) this._call("fan", "turn_off", { entity_id: fans }, `${lights.length + fans.length} off`);
  }

  _hxToggle(spec) {
    const [kind, eid] = spec.split(/:(.+)/);
    const v = this._v(eid);
    const key = `toggle:${spec}`;
    if (kind === "switch") return this._busyCall(key, "switch", v === "on" ? "turn_off" : "turn_on", { entity_id: eid }, null, 6000);
    if (kind === "fan") return this._busyCall(key, "fan", "toggle", { entity_id: eid }, null, 6000);
    if (kind === "climate_hvac") return this._busyCall(key, "climate", "set_hvac_mode", { entity_id: eid, hvac_mode: v === "heat" ? "off" : "heat" }, null, 6000);
    if (kind === "climate_onoff") return this._busyCall(key, "climate", v === "off" ? "turn_on" : "turn_off", { entity_id: eid }, null, 6000);
  }

  _step(spec) {
    const [eid, kind, dir] = spec.split(":");
    const s = this._s(eid);
    if (!s) return;
    const a = s.attributes;
    const cur = this._steps.has(eid) ? this._steps.get(eid).value : kind === "number" ? num(s.state) : num(a.temperature);
    const value = kind === "number"
      ? stepValue(cur, Number(dir) * (num(a.step) || 1), num(a.min), num(a.max), num(a.step) || 1)
      : stepValue(cur, Number(dir) * (num(a.target_temp_step) || 1), num(a.min_temp), num(a.max_temp), num(a.target_temp_step) || 1);
    const prev = this._steps.get(eid);
    if (prev) clearTimeout(prev.timer);
    // Coalesce rapid taps into one service call.
    const timer = setTimeout(() => {
      const data = kind === "number" ? { entity_id: eid, value } : { entity_id: eid, temperature: value };
      this._call(kind === "number" ? "number" : "climate", kind === "number" ? "set_value" : "set_temperature", data, null)
        .finally(() => setTimeout(() => { const p = this._steps.get(eid); if (p && p.value === value) { this._steps.delete(eid); this._maybeRender(true); } }, 2500));
    }, STEP_SEND_MS);
    this._steps.set(eid, { value, timer });
    this._render();
  }

  _busyCall(key, domain, service, data, okMsg, ms) {
    if (this._pending.has(key)) return;
    this._pending.set(key, true);
    this._render();
    const done = () => { this._pending.delete(key); this._maybeRender(true); };
    const timer = setTimeout(done, ms || 5000);
    // Clear early once Home Assistant reports a new state for the target.
    const ids = [].concat(data.entity_id || []);
    const before = ids.map((id) => this._s(id));
    const watch = setInterval(() => {
      if (!this._pending.has(key)) return clearInterval(watch);
      if (ids.length && ids.some((id, i) => this._s(id) !== before[i])) { clearInterval(watch); clearTimeout(timer); done(); }
    }, 300);
    return this._call(domain, service, data, okMsg, () => { clearInterval(watch); clearTimeout(timer); done(); });
  }

  async _call(domain, service, data, okMsg, onError) {
    try {
      await this._hass.callService(domain, service, data, undefined, false);
      if (okMsg) this._toast(okMsg);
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
  _navigate(path, { replace = false, state = null } = {}) {
    if (replace) history.replaceState(state, "", path);
    else history.pushState(state, "", path);
    window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace } }));
  }
  _moreInfo(entityId) {
    if (!entityId) return;
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }
}

/** Run fn with the Airzone card's shared "az-active-tab" key set to `tab` (or left as is when null), then restore it. */
export function withAirzoneTab(tab, fn, storage = typeof localStorage !== "undefined" ? localStorage : null) {
  const KEY = "az-active-tab";
  let prev = null;
  try { prev = storage ? storage.getItem(KEY) : null; if (storage && tab) storage.setItem(KEY, tab); } catch (_e) { /* storage unavailable */ }
  try {
    return fn();
  } finally {
    try { if (storage) { if (prev === null) storage.removeItem(KEY); else storage.setItem(KEY, prev); } } catch (_e) { /* ignore */ }
  }
}

const ALARM_LABELS = { disarmed: "Disarmed", armed_home: "Armed home", armed_away: "Armed away", armed_night: "Armed night", arming: "Arming", pending: "Pending", triggered: "TRIGGERED" };
function alarmLabelJs(state) { return ALARM_LABELS[state] || String(state || "").replace(/_/g, " "); }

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
