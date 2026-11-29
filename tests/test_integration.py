"""Integration tests with the Home Assistant harness."""

from __future__ import annotations

from datetime import timedelta

from homeassistant import config_entries
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers import label_registry as lr
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_fire_time_changed

from custom_components.home_dashboard.const import CONF_PEOPLE, DOMAIN, HOUSE, SLEEP_LIGHTS_LABEL


def _calm_house(hass: HomeAssistant) -> None:
    hass.states.async_set("person.alex", "home", {"friendly_name": "Alex Example"})
    hass.states.async_set("person.sam", "home", {"friendly_name": "Sam Example"})
    hass.states.async_set("person.wall_tablet", "unknown", {"friendly_name": "Wall Tablet"})
    hass.states.async_set("alarm_control_panel.home_alarm", "disarmed")
    for door in HOUSE.doors:
        for eid, _ in door.locks:
            hass.states.async_set(eid, "locked")
        for contact in door.contacts:
            hass.states.async_set(contact, "off")
    for garage in HOUSE.garages:
        hass.states.async_set(garage.entity_id, "closed")
    for opening in HOUSE.openings:
        hass.states.async_set(opening.entity_id, "off")
    for sensor in HOUSE.safety:
        hass.states.async_set(sensor.entity_id, "off")


async def _setup(hass: HomeAssistant) -> MockConfigEntry:
    entry = MockConfigEntry(
        domain=DOMAIN,
        data={},
        options={CONF_PEOPLE: ["person.alex", "person.sam"]},
        title="Home Dashboard",
        unique_id=DOMAIN,
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def test_config_flow_creates_single_entry(hass: HomeAssistant) -> None:
    _calm_house(hass)
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    assert result["type"] is FlowResultType.FORM
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {CONF_PEOPLE: ["person.alex"]})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["title"] == "Home Dashboard"
    assert result["options"] == {CONF_PEOPLE: ["person.alex"]}
    await hass.async_block_till_done()

    again = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    assert again["type"] is FlowResultType.ABORT


async def test_entities_created_and_follow_state_changes(hass: HomeAssistant) -> None:
    _calm_house(hass)
    entry = await _setup(hass)

    security = hass.states.get("sensor.home_dashboard_security")
    assert security is not None
    assert security.state == "ok"
    assert security.attributes["title"] == "All secure"
    assert hass.states.get("binary_sensor.home_dashboard_security_problem").state == "off"
    assert hass.states.get("sensor.home_dashboard_attention").state == "0"
    assert hass.states.get("sensor.home_dashboard_bedtime").state == "0"
    assert hass.states.get("sensor.home_dashboard_context").state in {"day", "evening", "night", "bedtime", "morning"}

    hass.states.async_set("cover.garage_main_garage_door", "open")
    # the engine debounces bursts of changes for one second
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=2))
    await hass.async_block_till_done()

    security = hass.states.get("sensor.home_dashboard_security")
    assert security.state in {"warn", "alert"}
    assert security.attributes["issues"][0]["title"] == "Main garage open"
    assert security.attributes["issues"][0]["action"]["service"] == "close_cover"
    assert hass.states.get("binary_sensor.home_dashboard_security_problem").state == "on"

    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()


async def test_rav4_attention_after_ten_minutes(hass: HomeAssistant, freezer) -> None:
    _calm_house(hass)
    hass.states.async_set("lock.garage_rav4", "unlocked", {"friendly_name": "RAV4"})
    hass.states.async_set("device_tracker.garage_rav4_current_location", "home")
    await _setup(hass)
    # unlocked "just now" -> not yet an attention item
    assert hass.states.get("sensor.home_dashboard_attention").state == "0"

    freezer.tick(timedelta(minutes=11))
    async_fire_time_changed(hass, dt_util.utcnow())
    await hass.async_block_till_done()
    attention = hass.states.get("sensor.home_dashboard_attention")
    assert attention.state == "1"
    assert attention.attributes["items"][0]["title"] == "RAV4 is unlocked"


async def test_sleep_lights_resolved_from_label(hass: HomeAssistant) -> None:
    _calm_house(hass)
    label = lr.async_get(hass).async_create("Routine: Whole House Off")
    assert label.label_id == SLEEP_LIGHTS_LABEL
    reg = er.async_get(hass)
    entry = reg.async_get_or_create("light", "test", "kitchen", suggested_object_id="kitchen_island_lights")
    reg.async_update_entity(entry.entity_id, labels={label.label_id})
    hass.states.async_set(entry.entity_id, "on")

    engine_entry = await _setup(hass)
    engine = engine_entry.runtime_data
    assert entry.entity_id in engine.tracked
    bedtime = hass.states.get("sensor.home_dashboard_bedtime")
    assert bedtime.attributes["lights_on"] == 1


async def test_people_come_from_options_and_options_flow_reloads(hass: HomeAssistant) -> None:
    _calm_house(hass)
    entry = await _setup(hass)
    house = entry.runtime_data.house
    assert [(p.entity_id, p.name) for p in house.people] == [("person.alex", "Alex"), ("person.sam", "Sam")]
    assert hass.states.get("sensor.home_dashboard_security").attributes["subtitle"] == "Disarmed · everyone home"

    result = await hass.config_entries.options.async_init(entry.entry_id)
    assert result["type"] is FlowResultType.FORM
    result = await hass.config_entries.options.async_configure(result["flow_id"], {CONF_PEOPLE: ["person.alex"]})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    assert [p.entity_id for p in entry.runtime_data.house.people] == ["person.alex"]


async def test_rules_error_makes_entities_unavailable_not_stale(hass: HomeAssistant, freezer) -> None:
    from unittest.mock import patch

    _calm_house(hass)
    await _setup(hass)
    assert hass.states.get("sensor.home_dashboard_security").state == "ok"
    with patch("custom_components.home_dashboard.engine.evaluate", side_effect=ValueError("boom")):
        hass.states.async_set("cover.garage_main_garage_door", "open")
        freezer.tick(timedelta(seconds=2))
        async_fire_time_changed(hass, dt_util.utcnow())
        await hass.async_block_till_done()
        assert hass.states.get("sensor.home_dashboard_security").state == "unavailable"
        assert hass.states.get("binary_sensor.home_dashboard_security_problem").state == "unavailable"
    freezer.tick(timedelta(seconds=61))
    async_fire_time_changed(hass, dt_util.utcnow())
    await hass.async_block_till_done()
    assert hass.states.get("sensor.home_dashboard_security").state in {"warn", "alert"}


async def test_unload_stops_listening(hass: HomeAssistant, freezer) -> None:
    _calm_house(hass)
    entry = await _setup(hass)
    engine = entry.runtime_data
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    report = engine.report
    hass.states.async_set("cover.garage_main_garage_door", "open")
    freezer.tick(timedelta(seconds=120))
    async_fire_time_changed(hass, dt_util.utcnow())
    await hass.async_block_till_done()
    assert engine.report is report


async def test_empty_people_option_is_respected(hass: HomeAssistant) -> None:
    _calm_house(hass)
    entry = MockConfigEntry(domain=DOMAIN, data={}, options={CONF_PEOPLE: []}, title="Home Dashboard", unique_id=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.runtime_data.house.people == ()
    assert hass.states.get("sensor.home_dashboard_security").attributes["subtitle"] == "Disarmed · presence not set"
