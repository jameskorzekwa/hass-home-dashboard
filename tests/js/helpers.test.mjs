import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ageText, greeting, localParts, rangePct, routineOrder, esc, num, isBad, WEATHER_ICON, forecastDay, weekdayOf, safeDate, dateOnly,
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
