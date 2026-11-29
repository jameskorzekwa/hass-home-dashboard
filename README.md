# Home Dashboard

A Home Assistant custom integration that powers a house's primary **Home**
dashboard. It answers "is everything OK?" first and keeps controls one tap away.

It ships in phases:

1. **Rules engine (this release).** Turns raw entities into a few meaningful ones:
   a security verdict, actionable attention items, a bedtime checklist and a
   time-of-day context. Automations, notifications and voice can use them too.
2. **Home panel.** A responsive, dependency-free web panel (phone: bottom tabs;
   laptop: left rail) that renders the status view. It is styled to match the
   Shade Dashboard, with an automatic dark variant after dusk.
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

## Install

Marketplace/HACS → custom repository → this repo (category *Integration*) →
download → restart → **Settings → Devices & Services → Add Integration →
Home Dashboard**.

## Development

```sh
pip install -r requirements_test.txt
ruff check custom_components tests && ruff format --check custom_components tests
pytest
```

CI runs lint, tests, Hassfest and HACS validation on every push and PR. Every
merge to `main` that passes CI cuts a `vX.Y.Z` release automatically (the
manifest version is released as-is if its tag is new, otherwise the patch is bumped).
