# hass-home-dashboard — agent notes

OVERVIEW: HA custom integration `home_dashboard`. Pure-Python house rules engine
(`rules.py`) → entities (security verdict, attention, bedtime, context), rendered by
the "Home" `panel_custom` web component (`frontend/home-dashboard-panel.js`, same
pattern as hass-shade-dashboard, no build step).

STRUCTURE
- `custom_components/home_dashboard/rules.py` — NO Home Assistant imports. Input:
  `Snapshot` (entity_id → `EntityState`), `HouseConfig`, now, tz. Output: `HouseReport`.
- `const.py` — `HOUSE` (the house-specific entity map), label for Sleep lights, intervals.
- `engine.py` — HA glue: tracked-entity set (config + battery sensors by pattern +
  `cover.shade_*` + lights labelled `routine_whole_house_off`), state_changed
  listener with event_filter, 1 s debounce, 60 s tick (age-based severities), dispatcher signal.
- `sensor.py` / `binary_sensor.py` / `entity.py` — push entities; list attributes are
  `_unrecorded_attributes`.
- `panel.py` — serves `frontend/` at `/home_dashboard/static`, (re)registers panel
  `home-dashboard` with config from `const.PANEL_LAYOUT` + registry-resolved entity ids,
  people, floor names. Failures are caught (never break the engine). Removed on unload.
- `frontend/home-dashboard-panel.js` — web component (one app): Home hub + drill-in views
  rooms/climate/security/shades routed from the panel `route` (`viewFromPath`). Pure helpers
  exported for `tests/js/*.test.mjs` (node --test). Re-renders the current view only when its
  watched state objects change, on forecast pushes, after actions and a 30 s tick.
  Width classes `w-phone|w-tablet|w-wide` come from a ResizeObserver — do NOT use CSS
  container queries/containment on ancestors of embedded cards (breaks their fixed menus).
- Climate embeds `airzone-schedules-card` inside its own shadow host (`.az-host`), recoloured
  via theme variables; it opens on Zones via `withAirzoneTab` (temporarily sets the shared
  localStorage key `az-active-tab`, then restores it). Shades embeds `shade-dashboard-card`
  with `hass.panels.shades` (its layout). Both elements persist across view switches.

CONVENTIONS
- Rules emit `since` timestamps, never "N min" strings (UI formats ages).
- Every item: `key`, `severity`, `icon`, `title`, `detail`, `since`, `action`, `sleep_handles`, `kind`.
- Unknown/unavailable is never treated as closed/locked.
- Garage "Close" action is `cover.close_cover` (idempotent), NOT `script.open_close_garage_door` (that toggles).
- Laundry: trust `run_status` (`ENDOFCYCLE`); `time_remaining` goes stale.
- Forecast daily `datetime` from Open-Meteo is a calendar date at UTC midnight; use
  `forecastDay()` (do not shift into local time). After 00:00 UTC "today" is gone → use hourly.
- Panel must not set the default dashboard (owner decision 2026-11-29).
- Visual changes: dev-install on HA + owner browser review BEFORE commit/PR.

COMMANDS
- `pytest` (asyncio auto; harness `pytest-homeassistant-custom-component`; use `freezer` to advance time).
- `node --check custom_components/home_dashboard/frontend/home-dashboard-panel.js && node --test tests/js/*.test.mjs`.
- `ruff check custom_components tests && ruff format --check custom_components tests`.

NOTES
- Release: merge to main → CI → auto release (manifest version as-is if tag new, else patch bump).
- Brand images in `custom_components/home_dashboard/brand/` (icon.png 256, icon@2x.png 512).
