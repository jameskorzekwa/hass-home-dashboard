import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ageText, greeting, localParts, rangePct, routineOrder, esc, num, isBad, WEATHER_ICON, forecastDay, weekdayOf, safeDate, dateOnly, viewFromPath, widthClass, stripArea, stepValue, buildRooms, withAirzoneTab,
} from "../../custom_components/home_dashboard/frontend/home-dashboard-panel.js";

test("ageText formats relative ages", () => {
  const now = new Date("2026-11-29T20:00:00Z");
  assert.equal(ageText("2026-11-29T20:00:20Z", now), "just now");
  assert.equal(ageText("2026-11-29T19:46:00Z", now), "14 min");
  assert.equal(ageText("2026-11-29T18:25:00Z", now), "1 h 35 min");
  assert.equal(ageText("2026-11-29T14:00:00Z", now), "6 h");
  assert.equal(ageText("2026-11-27T19:45:00Z", now), "2 d");
  assert.equal(ageText(null, now), "");
});

test("greeting follows local hour", () => {
  assert.equal(greeting(7), "Good morning");
  assert.equal(greeting(13), "Good afternoon");
  assert.equal(greeting(22), "Good evening");
});

test("localParts uses the HA time zone", () => {
  const p = localParts(new Date("2026-11-30T05:42:00Z"), "America/Denver");
  assert.deepEqual(p, { hour: 22, minute: 42, ymd: "2026-11-29" });
});

test("rangePct clamps", () => {
  assert.equal(rangePct(55), 0);
  assert.equal(rangePct(100), 100);
  assert.ok(rangePct(68) > 40 && rangePct(68) < 60);
});

test("routines are ordered by context", () => {
  assert.equal(routineOrder("morning")[0], "wake_up");
  assert.equal(routineOrder("bedtime")[0], "sleep");
  assert.equal(routineOrder("away")[0], "return_home");
  assert.equal(routineOrder("day")[0], "leave");
});

test("escaping and parsing", () => {
  assert.equal(esc(`<b a="x">'&`), "&lt;b a=&quot;x&quot;&gt;&#39;&amp;");
  assert.equal(num("36.7"), 36.7);
  assert.equal(num("unavailable"), null);
  assert.equal(num("nan"), null);
  assert.ok(isBad("unavailable") && isBad(undefined) && !isBad("off"));
  assert.equal(WEATHER_ICON.snowy, "mdi:weather-snowy");
});

test("forecast days: UTC-midnight dates are calendar dates, others use the HA zone", () => {
  assert.equal(forecastDay("2026-11-30T00:00:00+00:00", "America/Denver"), "2026-11-30");
  assert.equal(forecastDay("2026-11-30T00:00:00Z", "America/Denver"), "2026-11-30");
  assert.equal(forecastDay("2026-11-29T07:00:00+00:00", "America/Denver"), "2026-11-29");
  assert.equal(forecastDay("2026-11-29T23:00:00+00:00", "Europe/Berlin"), "2026-11-30");
  assert.equal(weekdayOf("2026-11-30"), "Mon");
});

test("invalid dates never throw", () => {
  assert.equal(safeDate("unavailable"), null);
  assert.equal(safeDate("not a date"), null);
  assert.equal(safeDate(undefined), null);
  assert.ok(safeDate("2026-11-30T00:00:00+00:00") instanceof Date);
  assert.equal(ageText("garbage"), "");
  assert.equal(dateOnly("2026-12-05 08:00:00"), "2026-12-05");
  assert.equal(dateOnly("2026-12-05"), "2026-12-05");
  assert.equal(dateOnly("unknown"), null);
});

test("routes map to views", () => {
  assert.equal(viewFromPath("/climate"), "climate");
  assert.equal(viewFromPath("climate/zones"), "climate");
  assert.equal(viewFromPath(""), "home");
  assert.equal(viewFromPath("/nope"), "home");
  assert.equal(viewFromPath(undefined), "home");
});

test("width classes", () => {
  assert.equal(widthClass(390), "w-phone");
  assert.equal(widthClass(820), "w-tablet");
  assert.equal(widthClass(1100), "w-wide");
});

test("area prefix is stripped from names", () => {
  assert.equal(stripArea("Kitchen Island Lights", "Kitchen"), "Island Lights");
  assert.equal(stripArea("Island Lights", "Kitchen"), "Island Lights");
  assert.equal(stripArea("Kitchen", "Kitchen"), "Kitchen");
});

test("stepper values clamp and round", () => {
  assert.equal(stepValue(3, 1, 0, 6, 1), 4);
  assert.equal(stepValue(6, 1, 0, 6, 1), 6);
  assert.equal(stepValue(0, -1, 0, 6, 1), 0);
  assert.equal(stepValue(68, 0.5, 41, 95, 0.5), 68.5);
});

test("rooms group lights, fans and playing media by floor", () => {
  const st = (state, attrs = {}) => ({ state, attributes: { friendly_name: attrs.name, ...attrs } });
  const states = {
    "light.kitchen_island_lights": st("on", { name: "Kitchen Island Lights", brightness: 128 }),
    "light.kitchen_overhead_lights": st("off", { name: "Overhead Lights" }),
    "light.garage_camera_light": st("off", { name: "Camera Light" }),
    "light.kitchen_hidden": st("on", { name: "Hidden" }),
    "fan.bedroom_fan": st("on", { name: "Fan" }),
    "media_player.kitchen_sonos": st("playing", { name: "Sonos" }),
    "media_player.kitchen_tv": st("off", { name: "TV" }),
    "light.unassigned": st("on", { name: "Nowhere" }),
  };
  const entities = {
    "light.kitchen_island_lights": { area_id: "kitchen" },
    "light.kitchen_overhead_lights": { device_id: "d1" },
    "light.garage_camera_light": { area_id: "garage" },
    "light.kitchen_hidden": { area_id: "kitchen", hidden: true },
    "fan.bedroom_fan": { area_id: "bedroom" },
    "media_player.kitchen_sonos": { area_id: "kitchen" },
    "media_player.kitchen_tv": { area_id: "kitchen" },
  };
  const devices = { d1: { area_id: "kitchen" } };
  const cfg = {
    floors: [{ key: "main", name: "Main", areas: ["kitchen", "garage"] }, { key: "up", name: "Up", areas: ["bedroom", "empty"] }],
    exclude: "camera_(cloud_)?light",
  };
  const { floors, entityIds } = buildRooms(states, entities, devices, cfg, { kitchen: "Kitchen", bedroom: "Bedroom" });
  assert.equal(floors[0].rooms.length, 1); // garage only had an excluded light
  const kitchen = floors[0].rooms[0];
  assert.deepEqual(kitchen.lights.map((l) => l.name), ["Island Lights", "Overhead Lights"]);
  assert.equal(kitchen.lights[0].brightness, 50);
  assert.equal(kitchen.media.length, 1);
  assert.equal(kitchen.on, 1);
  assert.equal(floors[0].on, 1);
  assert.equal(floors[1].rooms[0].name, "Bedroom");
  assert.equal(floors[1].on, 1);
  assert.ok(entityIds.includes("media_player.kitchen_tv")); // watched even while idle
  assert.ok(!entityIds.includes("light.kitchen_hidden"));
});

test("Airzone tab override is temporary and restores the standalone panel's tab", () => {
  const store = new Map([["az-active-tab", "schedules"]]);
  const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const seen = withAirzoneTab("zones", () => storage.getItem("az-active-tab"), storage);
  assert.equal(seen, "zones");
  assert.equal(store.get("az-active-tab"), "schedules");
  // a tab switch inside (which writes the key) is undone too
  withAirzoneTab(null, () => storage.setItem("az-active-tab", "zones"), storage);
  assert.equal(store.get("az-active-tab"), "schedules");
  store.delete("az-active-tab");
  withAirzoneTab("zones", () => {}, storage);
  assert.equal(store.has("az-active-tab"), false);
});
