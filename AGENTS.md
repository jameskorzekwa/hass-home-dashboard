# hass-home-dashboard — agent notes

OVERVIEW: HA custom integration `home_dashboard`. Pure-Python house rules engine
(`rules.py`) → entities (security verdict, attention, bedtime, context). Phase 2
adds the "Home" `panel_custom` web component (same pattern as hass-shade-dashboard).

STRUCTURE
- `custom_components/home_dashboard/rules.py` — NO Home Assistant imports. Input:
  `Snapshot` (entity_id → `EntityState`), `HouseConfig`, now, tz. Output: `HouseReport`.
- `const.py` — `HOUSE` (the house-specific entity map), label for Sleep lights, intervals.
- `engine.py` — HA glue: tracked-entity set (config + battery sensors by pattern +
  `cover.shade_*` + lights labelled `routine_whole_house_off`), state_changed
  listener with event_filter, 1 s debounce, 60 s tick (age-based severities), dispatcher signal.
- `sensor.py` / `binary_sensor.py` / `entity.py` — push entities; list attributes are
  `_unrecorded_attributes`.

CONVENTIONS
- Rules emit `since` timestamps, never "N min" strings (UI formats ages).
- Every item: `key`, `severity`, `icon`, `title`, `detail`, `since`, `action`, `sleep_handles`, `kind`.
- Unknown/unavailable is never treated as closed/locked.
- Garage "Close" action is `cover.close_cover` (idempotent), NOT `script.open_close_garage_door` (that toggles).
- Laundry: trust `run_status` (`ENDOFCYCLE`); `time_remaining` goes stale.

COMMANDS
- `pytest` (asyncio auto; harness `pytest-homeassistant-custom-component`; use `freezer` to advance time).
- `ruff check custom_components tests && ruff format --check custom_components tests`.

NOTES
- Release: merge to main → CI → auto release (manifest version as-is if tag new, else patch bump).
- Brand images in `custom_components/home_dashboard/brand/` (icon.png 256, icon@2x.png 512).
