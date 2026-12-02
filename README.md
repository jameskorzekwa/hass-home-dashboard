# Home Dashboard

A Home Assistant custom integration that powers a house's primary **Home**
dashboard. It answers "is everything OK?" first and keeps controls one tap away.

It ships in phases:

1. **Rules engine.** Turns raw entities into a few meaningful ones:
   a security verdict, actionable attention items, a bedtime checklist and a
   time-of-day context. Automations, notifications and voice can use them too.
2. **Home panel (0.2).** A responsive, dependency-free web panel at `/home-dashboard`,
   shown in the sidebar as **Home** (the default dashboard is not changed).
3. **Custom sub-dashboards (0.3).** Home is the hub (rail on a laptop, bottom tabs
   on a phone); **Rooms**, **Climate**, **Security** and **Shades** are drill-in
   views inside the same panel (`/home-dashboard/<view>`), each with a "‹ Home"
   back control and quick switches. No view opens a built-in HA dashboard.
   - **Rooms**: lights, fans and playing media by floor and room (from the area
     registry), tap to toggle, press-and-hold for HA's more-info, All off per
     room and floor, routines.
   - **Climate**: the Airzone schedules/zones card (from
     `hass-airzone-cloud-schedules`) embedded as-is and recoloured, opening on
     Zones; below it fireplaces, radiant floors, bed sides and the air purifier.
   - **Security**: verdict, alarm, doors with their lock sources, garage doors,
     doors & windows, safety sensors and camera snapshots (tap for live).
     Unlocking, opening a garage, disarming and arming away ask to confirm.
   - **Shades**: the spatial Shades card (from `hass-shade-dashboard`) embedded as-is.
   The look follows the Shade Dashboard (cream/ink/copper, Instrument Sans) with a
   warm dark variant after dusk or when Home Assistant is in dark mode.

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
- **Doors merge their lock sources** (e.g. Yale BLE and the August cloud). Any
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
- The panel config (entity ids resolved from the registry, people, floor and area
  names, the Airzone config entry, and the rooms/security/climate/weather map in
  `const.PANEL_LAYOUT`) is passed by the integration. The embedded Airzone and
  Shades cards are the custom elements their own integrations load globally;
  the Shades layout comes from that integration's panel config.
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
