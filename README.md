# Home Dashboard

A Home Assistant custom integration that powers a house's primary **Home**
dashboard. It answers "is everything OK?" first and keeps controls one tap away.

It ships in phases:

1. **Rules engine.** Turns raw entities into a few meaningful ones:
   a security verdict, actionable attention items, a bedtime checklist and a
   time-of-day context. Automations, notifications and voice can use them too.
2. **Home panel (0.2).** A responsive, dependency-free web panel (phone: bottom
   tabs; laptop: left rail) at `/home-dashboard`, shown in the sidebar as
   **Home**. It renders the status view: security verdict, needs-attention items,
   climate, weather (Ambient station now + Open-Meteo forecast), presence, and a
   context card (morning Wake Up, bedtime checklist, away summary). It is styled
   to match the Shade Dashboard and switches to a warm dark variant after dusk or
   when Home Assistant is in dark mode. It does not change the default dashboard.
   Until phase 3, the Rooms/Climate/Security/Shades tabs open the existing dashboards.
3. Rooms, Security and Climate control views; then More/Health and a house-sitter mode.

## Entities

| Entity | State | Attributes |
|---|---|---|
| `sensor.home_dashboard_security` | `ok`, `info`, `warn`, `alert`, `critical` | `title`, `subtitle`, `issues[]`, `doors[]` (merged lock sources), `stats`, `dog_door`, `safety_clear` |
| `binary_sensor.home_dashboard_security_problem` | on while anything needs attention | — |
| `sensor.home_dashboard_attention` | number of items | `items[]` |
| `sensor.home_dashboard_bedtime` | number of things that need a person | `active`, `needs_you[]`, `sleep_handles[]`, `lights_on`, `lights_on_by_floor` |
| `sensor.home_dashboard_context` | `day`, `evening`, `night`, `bedtime`, `morning`, `away` | `night`, `away`, `late`, `morning`, `awake`, `people_home`, `alarm`, `armed` |

Each issue/item carries `key`, `severity`, `icon`, `title`, `detail`, `since`
(ISO time; the UI renders "14 min"), an optional `action` (`domain`, `service`,
`target`, `data`, `confirm`) and `sleep_handles` (whether the Sleep routine
resolves it). The list attributes are excluded from the recorder.

## Rules

- **Exceptions only**: nothing is reported while the house is normal.
- **Unknown is not closed**: an unavailable sensor, opener or lock is reported
  as unknown, never as closed or locked.
- **Severity rises after dusk and when nobody is home.** A garage open more than
  15 minutes, or a door/window open more than 10, is an alert even in daytime.
- **Doors merge their lock sources** (e.g. Yale BLE, August cloud, HomeKit). Any
  unlocked source makes the door unlocked; a split is flagged as
  "lock sources disagree"; all sources offline is "lock offline".
- **Attention** covers household fixes that are not security: car unlocked at
  home for 10+ minutes, lock/door/keypad/smoke batteries at 20% or less (5% or
  less is a warning), laundry finished (`run_status` end of cycle), a stuck
  vacuum, paused shade automation, movie mode, shades on manual hold, bed priming.
- **Bedtime** splits tonight's items into "Needs you" (open doors and windows,
  jammed locks, finished laundry) and "Sleep will take care of" (open garages,
  unlocked doors, lights on).
- The dog door is informational only.
- Known limitation: ages come from each entity's `last_changed`, which Home
  Assistant resets on restart, so "open for 15 minutes" restarts its count after
  an HA restart.

The house map (which entities are doors, garages, openings and so on) lives in
`custom_components/home_dashboard/const.py`.

## Panel

- Served from `custom_components/home_dashboard/frontend/` at `/home_dashboard/static/`
  (Instrument Sans is bundled under the SIL Open Font License, see `OFL.txt`).
- The panel config (entity ids resolved from the registry, people, floors, the
  climate/weather/routine map in `const.PANEL_LAYOUT`) is passed by the integration.
- Actions call services directly; locks, garages, Leave and Return Home ask for
  confirmation. Tapping an entity opens Home Assistant's own more-info dialog.

## Install

Marketplace/HACS → custom repository → this repo (category *Integration*) →
download → restart → **Settings → Devices & Services → Add Integration →
Home Dashboard**.

## Development

```sh
pip install -r requirements_test.txt
ruff check custom_components tests && ruff format --check custom_components tests
pytest
node --check custom_components/home_dashboard/frontend/home-dashboard-panel.js
node --test tests/js/*.test.mjs
```

CI runs lint, tests, Hassfest and HACS validation on every push and PR. Every
merge to `main` that passes CI cuts a `vX.Y.Z` release automatically (the
manifest version is released as-is if its tag is new, otherwise the patch is bumped).
