"""Unit tests for the pure-Python rules engine (no Home Assistant harness)."""

from __future__ import annotations

import dataclasses
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from custom_components.home_dashboard.const import HOUSE as _HOUSE
from custom_components.home_dashboard.rules import (
    LEVEL_OK,
    EntityState,
    NamedEntity,
    Severity,
    build_context,
    critical_battery_entities,
    evaluate,
)

HOUSE = dataclasses.replace(_HOUSE, people=(NamedEntity("person.alex", "Alex"), NamedEntity("person.sam", "Sam")))
TZ = ZoneInfo("America/Denver")
# Sunday 2026-11-29 12:15 local (19:15 UTC); dawn 06:30, dusk 16:54 local.
NOON = datetime(2026, 11, 29, 19, 15, tzinfo=UTC)
LATE = datetime(2026, 11, 30, 5, 42, tzinfo=UTC)  # 22:42 local
MORNING = datetime(2026, 11, 29, 14, 30, tzinfo=UTC)  # 07:30 local


def st(state: str, minutes_ago: float = 600, now: datetime = NOON, **attrs) -> EntityState:
    return EntityState(state, attrs, now - timedelta(minutes=minutes_ago))


def base(now: datetime = NOON) -> dict[str, EntityState]:
    """A calm, everyone-home, all-secure house."""
    s: dict[str, EntityState] = {
        "person.alex": st("home", now=now),
        "person.sam": st("home", now=now),
        "alarm_control_panel.home_alarm": st("disarmed", now=now),
        "sensor.home2_sun_dawn": st("2026-11-29T13:30:01+00:00", now=now),
        "sensor.home2_sun_dusk": st("2026-11-29T23:54:11+00:00", now=now),
        "sun.sun": st("above_horizon", now=now),
        "input_boolean.main_bedroom_awake": st("on", now=now),
        "binary_sensor.mud_room_dog_door_sensor": st("off", now=now),
        "lock.garage_rav4": st("locked", now=now, friendly_name="RAV4"),
        "device_tracker.garage_rav4_current_location": st("home", now=now),
        "input_boolean.rav4_auto_lock_enabled": st("off", now=now),
        "input_boolean.shade_automation": st("on", now=now),
        "input_boolean.movie_mode": st("off", now=now),
        "binary_sensor.main_bedroom_eight_sleep_hub_need_priming": st("off", now=now),
        "sensor.laundry_room_washer_run_status": st("IDLE", now=now),
        "sensor.laundry_room_dryer_run_status": st("IDLE", now=now),
    }
    for door in HOUSE.doors:
        for eid, _ in door.locks:
            s[eid] = st("locked", now=now)
        for c in door.contacts:
            s[c] = st("off", now=now)
    for g in HOUSE.garages:
        s[g.entity_id] = st("closed", now=now)
    for o in HOUSE.openings:
        s[o.entity_id] = st("off", now=now)
    for x in HOUSE.safety:
        s[x.entity_id] = st("off", now=now)
    for v in HOUSE.vacuums:
        s[v.entity_id] = st("docked", now=now)
    return s


def run(snapshot, now=NOON, **kw):
    return evaluate(snapshot, HOUSE, now, TZ, **kw)


# --------------------------------------------------------------------------- context


def test_calm_house_is_all_secure_with_no_attention() -> None:
    report = run(base())
    assert report.security.level == LEVEL_OK
    assert report.security.title == "All secure"
    assert report.security.subtitle == "Disarmed · everyone home"
    assert report.security.issues == ()
    assert report.attention == ()
    assert report.context.mode == "day"
    stats = report.security.stats
    assert stats["doors"] == {"locked": 4, "total": 4}
    assert stats["garages"] == {"closed": 2, "total": 2}
    assert stats["openings"]["open"] == 0


@pytest.mark.parametrize(
    ("now", "awake", "alarm", "people", "mode"),
    [
        (NOON, "on", "disarmed", ("home", "home"), "day"),
        (MORNING, "off", "disarmed", ("home", "home"), "morning"),
        (MORNING, "on", "disarmed", ("home", "home"), "day"),
        (LATE, "on", "disarmed", ("home", "home"), "bedtime"),
        (LATE, "on", "armed_home", ("home", "home"), "night"),
        (NOON, "on", "armed_away", ("not_home", "not_home"), "away"),
        (datetime(2026, 11, 30, 1, 0, tzinfo=UTC), "on", "disarmed", ("home", "home"), "evening"),  # 18:00
    ],
)
def test_context_modes(now, awake, alarm, people, mode) -> None:
    s = base(now)
    s["input_boolean.main_bedroom_awake"] = st(awake, now=now)
    s["alarm_control_panel.home_alarm"] = st(alarm, now=now)
    s["person.alex"] = st(people[0], now=now)
    s["person.sam"] = st(people[1], now=now)
    # sun2 publishes today's dawn/dusk; move them to the local date being tested
    local_date = now.astimezone(TZ).date()
    dawn = datetime.combine(local_date, datetime.min.time(), TZ).replace(hour=6, minute=30)
    dusk = dawn.replace(hour=16, minute=54)
    s["sensor.home2_sun_dawn"] = st(dawn.isoformat(), now=now)
    s["sensor.home2_sun_dusk"] = st(dusk.isoformat(), now=now)
    assert build_context(s, HOUSE, now, TZ).mode == mode


def test_mode_labels_before_dawn_and_after_waking_in_the_dark() -> None:
    early = datetime(2026, 11, 29, 10, 30, tzinfo=UTC)  # 03:30 local, disarmed
    s = base(early)
    assert build_context(s, HOUSE, early, TZ).mode == "night"
    six = datetime(2026, 11, 29, 13, 0, tzinfo=UTC)  # 06:00 local, dark, already awake
    s = base(six)
    assert build_context(s, HOUSE, six, TZ).mode == "day"


def test_naive_sun_times_are_ignored() -> None:
    s = base(LATE)
    s["sensor.home2_sun_dawn"] = st("2026-11-29T06:30:01", now=LATE)
    s["sensor.home2_sun_dusk"] = st("2026-11-29T16:54:11", now=LATE)
    s["sun.sun"] = st("below_horizon", now=LATE)
    assert build_context(s, HOUSE, LATE, TZ).night is True


def test_context_falls_back_to_sun_when_sun2_is_stale() -> None:
    s = base(LATE)
    s["sensor.home2_sun_dawn"] = st("2026-11-20T13:30:01+00:00", now=LATE)
    s["sun.sun"] = st("below_horizon", now=LATE)
    assert build_context(s, HOUSE, LATE, TZ).night is True


def test_presence_unknown_is_not_away() -> None:
    s = base()
    s["person.alex"] = st("unknown")
    s["person.sam"] = st("unavailable")
    assert build_context(s, HOUSE, NOON, TZ).away is False


# --------------------------------------------------------------------------- garages


def test_garage_open_daytime_is_warn_then_alert_after_15_min() -> None:
    s = base()
    s["cover.garage_main_garage_door"] = st("open", minutes_ago=5)
    issue = run(s).security.issues[0]
    assert issue.severity is Severity.WARN
    assert issue.title == "Main garage open"
    assert issue.sleep_handles is True
    assert issue.action and issue.action.service == "close_cover"
    assert issue.action.target == ("cover.garage_main_garage_door",)

    s["cover.garage_main_garage_door"] = st("open", minutes_ago=16)
    assert run(s).security.issues[0].severity is Severity.ALERT


def test_garage_open_at_night_is_alert_immediately() -> None:
    s = base(LATE)
    s["cover.workshop_garage_door"] = st("opening", minutes_ago=1, now=LATE)
    issue = run(s, now=LATE).security.issues[0]
    assert issue.severity is Severity.ALERT
    assert issue.detail == "after dark"


def test_garage_closing_grace_then_stuck() -> None:
    s = base()
    s["cover.garage_main_garage_door"] = st("closing", minutes_ago=0.5)
    assert run(s).security.level == LEVEL_OK
    s["cover.garage_main_garage_door"] = st("closing", minutes_ago=5)
    issue = run(s).security.issues[0]
    assert issue.title == "Main garage not closed"
    assert issue.detail == "stuck closing"
    assert issue.severity is Severity.WARN
    s["cover.garage_main_garage_door"] = st("closing", minutes_ago=120)
    assert run(s).security.issues[0].severity is Severity.ALERT
    assert run(s).security.stats["garages"]["closed"] == 1


def test_garage_unavailable_is_unknown_not_closed() -> None:
    s = base()
    s["cover.workshop_garage_door"] = st("unavailable")
    report = run(s)
    assert report.security.stats["garages"]["closed"] == 1
    assert report.security.issues[0].title == "Shop garage: status unknown"
    assert report.security.issues[0].severity is Severity.WARN


# --------------------------------------------------------------------------- doors


def test_unlocked_door_merges_sources_and_flags_disagreement() -> None:
    s = base()
    s["lock.mud_room_back_door_ble"] = st("unlocked", minutes_ago=38)
    report = run(s)
    back = next(d for d in report.security.doors if d.key == "back")
    assert back.lock == "unlocked"
    assert back.disagree is True
    issue = report.security.issues[0]
    assert issue.title == "Back door unlocked"
    assert issue.detail == "lock sources disagree"
    assert issue.severity is Severity.WARN
    # one physical lock -> command one (the first available, local) source
    assert issue.action and issue.action.target == ("lock.mud_room_back_door_ble",)
    assert report.security.stats["doors"]["locked"] == 3


def test_unlocked_door_is_alert_when_armed_or_away_or_night() -> None:
    for alarm, now in (("armed_home", NOON), ("disarmed", LATE)):
        s = base(now)
        s["alarm_control_panel.home_alarm"] = st(alarm, now=now)
        s["lock.basement_door"] = st("unlocked", now=now)
        s["lock.basement_door_ble"] = st("unlocked", now=now)
        door_issue = next(i for i in run(s, now=now).security.issues if i.key == "door_unlocked:basement")
        assert door_issue.severity is Severity.ALERT


def test_locking_grace_then_not_confirmed_and_unlocking_is_unlocked() -> None:
    s = base()
    s["lock.garage_garage_door_lock"] = st("locking", minutes_ago=0.5)
    assert run(s).security.level == LEVEL_OK
    s["lock.garage_garage_door_lock"] = st("locking", minutes_ago=300)
    issue = run(s).security.issues[0]
    assert issue.title == "Garage entry lock not confirmed"
    assert issue.detail == "stuck locking"
    assert issue.sleep_handles is True
    assert run(s).security.stats["doors"]["locked"] == 3
    s["lock.garage_garage_door_lock"] = st("unlocking")
    assert run(s).security.issues[0].title == "Garage entry unlocked"


def test_door_since_is_the_oldest_unlocked_source() -> None:
    s = base()
    s["lock.mud_room_back_door_ble"] = st("unlocked", minutes_ago=120)
    s["lock.mud_room_back_door"] = st("unlocked", minutes_ago=1)
    back = next(d for d in run(s).security.doors if d.key == "back")
    assert back.since == NOON - timedelta(minutes=120)


def test_lock_action_skips_unavailable_sources() -> None:
    s = base()
    s["lock.mud_room_back_door_ble"] = st("unavailable")
    s["lock.mud_room_back_door"] = st("unlocked")
    issue = run(s).security.issues[0]
    assert issue.action and issue.action.target == ("lock.mud_room_back_door",)


def test_jammed_lock_is_alert_and_not_fixed_by_sleep() -> None:
    s = base()
    s["lock.front_hallway_front_door_lock"] = st("jammed")
    issue = run(s).security.issues[0]
    assert issue.title == "Front door lock jammed"
    assert issue.severity is Severity.ALERT
    assert issue.sleep_handles is False


def test_all_lock_sources_offline_is_unknown_not_locked() -> None:
    s = base()
    s["lock.basement_door"] = st("unavailable")
    s["lock.basement_door_ble"] = st("unknown")
    report = run(s)
    assert next(d for d in report.security.doors if d.key == "basement").lock == "unknown"
    assert report.security.stats["doors"]["locked"] == 3
    assert report.security.issues[0].title == "Basement door: lock offline"


def test_one_offline_source_does_not_raise_an_issue() -> None:
    s = base()
    s["lock.mud_room_back_door"] = st("unavailable")
    assert run(s).security.level == LEVEL_OK


def test_door_contact_open_is_reported_and_unknown_contact_is_not_closed() -> None:
    s = base()
    s["binary_sensor.mud_room_back_door_sensor"] = st("on", minutes_ago=3)
    issue = next(i for i in run(s).security.issues if i.key == "door_open:back")
    assert issue.title == "Back door is open"
    assert issue.sleep_handles is False

    s = base()
    s["binary_sensor.basement_door_sensor"] = st("unavailable")
    report = run(s)
    basement = next(d for d in report.security.doors if d.key == "basement")
    assert basement.open is None
    issue = report.security.issues[0]
    assert issue.title == "Basement door: door sensor offline"
    assert issue.severity is Severity.WARN


def test_door_contact_escalates_after_10_minutes() -> None:
    s = base()
    s["binary_sensor.mud_room_back_door_sensor"] = st("on", minutes_ago=3)
    assert next(i for i in run(s).security.issues if i.key == "door_open:back").severity is Severity.WARN
    s["binary_sensor.mud_room_back_door_sensor"] = st("on", minutes_ago=120)
    assert next(i for i in run(s).security.issues if i.key == "door_open:back").severity is Severity.ALERT


# --------------------------------------------------------------------------- openings, dog door, safety, alarm


def test_opening_warn_then_alert_after_10_min_and_offline_is_unknown() -> None:
    s = base()
    s["binary_sensor.kitchen_patio_door_sensor"] = st("on", minutes_ago=6)
    assert run(s).security.issues[0].severity is Severity.WARN
    s["binary_sensor.kitchen_patio_door_sensor"] = st("on", minutes_ago=11)
    assert run(s).security.issues[0].severity is Severity.ALERT

    s = base()
    s["binary_sensor.living_room_main_floor_deck_door_sensor"] = st("unavailable")
    issue = run(s).security.issues[0]
    assert issue.title == "Deck door: sensor offline"
    assert issue.detail == "Shown as unknown, not closed"


def test_dog_door_is_informational_only() -> None:
    s = base(LATE)
    s["binary_sensor.mud_room_dog_door_sensor"] = st("on", minutes_ago=3000, now=LATE)
    report = run(s, now=LATE)
    assert report.security.level == LEVEL_OK
    assert report.security.dog_door and report.security.dog_door["state"] == "open"


def test_safety_sensor_is_critical_and_first() -> None:
    s = base()
    s["cover.garage_main_garage_door"] = st("open", minutes_ago=30)
    s["binary_sensor.living_room_smoke_and_co_alarm_smoke"] = st("on", minutes_ago=1)
    report = run(s)
    assert report.security.level == "critical"
    assert report.security.issues[0].title == "Smoke detected"
    assert report.security.safety_clear is False


def test_offline_safety_sensor_is_not_clear() -> None:
    s = base()
    for x in HOUSE.safety:
        s[x.entity_id] = st("unavailable")
    report = run(s)
    assert report.security.level == "warn"
    assert report.security.safety_clear is None
    assert report.security.issues[0].title.endswith(": sensor offline")


def test_one_presence_unknown_is_not_away() -> None:
    s = base()
    s["person.alex"] = st("unavailable")
    s["person.sam"] = st("not_home")
    report = run(s)
    assert report.context.away is False
    assert report.context.presence_known is False
    assert report.security.subtitle == "Disarmed · presence unknown"
    assert report.security.level == LEVEL_OK


def test_no_people_configured() -> None:
    house = dataclasses.replace(HOUSE, people=())
    report = evaluate(base(), house, NOON, TZ)
    assert report.context.away is False
    assert report.security.subtitle == "Disarmed · presence not set"


def test_away_with_alarm_off_offers_arm_away() -> None:
    s = base()
    s["person.alex"] = st("not_home")
    s["person.sam"] = st("Kyle Work")
    issue = run(s).security.issues[0]
    assert issue.key == "alarm:away_disarmed"
    assert issue.action and issue.action.service == "alarm_arm_away"
    assert run(s).security.subtitle == "Disarmed · nobody home"


def test_one_person_home_subtitle() -> None:
    s = base()
    s["person.sam"] = st("not_home")
    assert run(s).security.subtitle == "Disarmed · Alex home"


def test_issue_counts_in_title() -> None:
    s = base()
    s["cover.garage_main_garage_door"] = st("open", minutes_ago=1)
    assert run(s).security.title == "1 thing needs attention"
    s["binary_sensor.kitchen_patio_door_sensor"] = st("on", minutes_ago=1)
    assert run(s).security.title == "2 things need attention"


# --------------------------------------------------------------------------- attention


def test_car_unlocked_at_home_after_10_min() -> None:
    s = base()
    s["lock.garage_rav4"] = st("unlocked", minutes_ago=5, friendly_name="RAV4")
    assert run(s).attention == ()
    s["lock.garage_rav4"] = st("unlocked", minutes_ago=60, friendly_name="RAV4")
    item = run(s).attention[0]
    assert item.title == "RAV4 is unlocked"
    assert item.detail == "Parked at home · auto-lock is off"
    assert item.action and item.action.target == ("lock.garage_rav4",)
    s["device_tracker.garage_rav4_current_location"] = st("not_home")
    assert run(s).attention == ()


def test_lock_batteries() -> None:
    s = base()
    s["sensor.mud_room_back_door_ble_battery"] = st("0", device_class="battery", friendly_name="Back Door BLE Battery")
    s["sensor.mud_room_back_door_security_keypad_battery"] = st(
        "25", device_class="battery", friendly_name="Back Door Security Keypad Battery"
    )
    s["sensor.front_hallway_front_door_lock_battery"] = st(
        "18", device_class="battery", friendly_name="Front Door Lock Battery"
    )
    s["sensor.mud_room_vacuum_battery_level"] = st("3", device_class="battery")
    s["sensor.garage_rav4_ev_battery_level"] = st("2", device_class="battery")
    s["sensor.kitchen_door_battery_bad"] = st("unavailable", device_class="battery")
    items = run(s).attention
    assert [i.title for i in items] == ["Back Door BLE battery 0%", "Front Door Lock battery 18%"]
    assert items[0].severity is Severity.WARN
    assert items[1].severity is Severity.INFO
    assert "sensor.mud_room_vacuum_battery_level" not in critical_battery_entities(s, HOUSE)


def test_battery_edge_cases() -> None:
    s = base()
    s["sensor.front_hallway_front_door_lock_battery"] = st(
        "nan", device_class="battery", friendly_name="Front Door Lock Battery"
    )
    s["sensor.backyard_outdoor_thermometer_battery"] = st("3", device_class="battery")
    s["sensor.kitchen_clock_battery"] = st("3", device_class="battery")
    assert run(s).attention == ()
    assert critical_battery_entities(s, HOUSE) == ["sensor.front_hallway_front_door_lock_battery"]


def test_laundry_finished_uses_run_status() -> None:
    s = base()
    s["sensor.laundry_room_dryer_run_status"] = st("ENDOFCYCLE", minutes_ago=25)
    s["sensor.laundry_room_washer_run_status"] = st("ACTIVE")
    items = run(s).attention
    assert [i.title for i in items] == ["Dryer finished"]


def test_vacuum_error_offers_send_home() -> None:
    s = base()
    s["vacuum.mud_room_vacuum"] = st("error", status="Wheel stuck")
    item = run(s).attention[0]
    assert item.title == "Main floor vacuum is stuck"
    assert item.detail == "Wheel stuck"
    assert item.action and item.action.service == "return_to_base"


def test_shade_items() -> None:
    s = base()
    s["input_boolean.shade_automation"] = st("off")
    s["input_boolean.movie_mode"] = st("on")
    s["cover.shade_l3"] = st("open", automation_override=True)
    s["cover.shade_u1"] = st("closed", automation_override=False)
    s["cover.shade_mbr1"] = st("open", automation_override=True)
    titles = {i.title: i for i in run(s).attention}
    assert "Shade automation is paused" in titles
    assert "Movie mode is on" in titles
    hold = titles["2 shades on manual hold"]
    assert hold.action and hold.action.domain == "shade_dashboard"
    assert hold.action.target == ("cover.shade_l3", "cover.shade_mbr1")


def test_attention_sorted_by_severity() -> None:
    s = base()
    s["sensor.laundry_room_dryer_run_status"] = st("ENDOFCYCLE", minutes_ago=5)
    s["lock.garage_rav4"] = st("unlocked", minutes_ago=60, friendly_name="RAV4")
    assert [i.severity for i in run(s).attention] == [Severity.WARN, Severity.INFO]


# --------------------------------------------------------------------------- bedtime


def test_bedtime_splits_needs_you_from_sleep_handles() -> None:
    s = base(LATE)
    s["cover.garage_main_garage_door"] = st("open", minutes_ago=14, now=LATE)
    s["lock.mud_room_back_door"] = st("unlocked", minutes_ago=38, now=LATE)
    s["lock.mud_room_back_door_ble"] = st("unlocked", minutes_ago=38, now=LATE)
    s["binary_sensor.kitchen_patio_door_sensor"] = st("on", minutes_ago=6, now=LATE)
    s["sensor.laundry_room_dryer_run_status"] = st("ENDOFCYCLE", minutes_ago=25, now=LATE)
    s["light.kitchen_island_lights"] = st("on", now=LATE)
    s["light.living_room_overhead_lights"] = st("on", now=LATE)
    s["light.main_bedroom_james_bedside_lamp"] = st("on", now=LATE)
    s["light.pantry_overhead_lights"] = st("off", now=LATE)
    report = run(
        s,
        now=LATE,
        sleep_lights=[
            "light.kitchen_island_lights",
            "light.living_room_overhead_lights",
            "light.main_bedroom_james_bedside_lamp",
            "light.pantry_overhead_lights",
            "switch.not_a_light",
        ],
        light_floors={
            "light.kitchen_island_lights": "main_floor",
            "light.living_room_overhead_lights": "main_floor",
            "light.main_bedroom_james_bedside_lamp": "upstairs",
        },
    )
    bed = report.bedtime
    assert bed.active is True
    assert [i.title for i in bed.needs_you] == ["Patio door open", "Dryer finished"]
    assert {i.title for i in bed.sleep_handles} == {"Main garage open", "Back door unlocked"}
    assert bed.lights_on == 3
    assert bed.lights_on_by_floor == {"main_floor": 2, "upstairs": 1}


def test_bedtime_inactive_during_day() -> None:
    assert run(base()).bedtime.active is False


# --------------------------------------------------------------------------- serialization


def test_attributes_are_json_serializable() -> None:
    import json

    s = base(LATE)
    s["cover.garage_main_garage_door"] = st("open", minutes_ago=14, now=LATE)
    report = run(s, now=LATE)
    json.dumps(report.security.as_attributes())
    json.dumps([i.as_dict() for i in report.attention])
    json.dumps(report.bedtime.as_attributes())
    json.dumps(report.context.as_dict())
    door = report.security.as_attributes()["doors"][0]
    assert door["sources"][0] == {
        "label": "Aqara",
        "entity_id": "lock.front_hallway_front_door_lock",
        "state": "locked",
    }
