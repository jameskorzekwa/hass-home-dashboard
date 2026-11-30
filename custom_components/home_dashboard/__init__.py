"""The Home Dashboard integration.

A rules engine that turns the house's raw entities into a security verdict,
actionable attention items, a bedtime checklist and a time-of-day context
(exposed as entities), plus the "Home" sidebar panel that renders them.
"""

from __future__ import annotations

import dataclasses
import logging

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant

from . import panel
from .const import CONF_PEOPLE, ENGINE_KEY, HOUSE, SIGNAL_UPDATED
from .engine import HouseEngine
from .rules import HouseConfig, NamedEntity

_LOGGER = logging.getLogger(__name__)

PLATFORMS: list[Platform] = [Platform.BINARY_SENSOR, Platform.SENSOR]

type HomeDashboardConfigEntry = ConfigEntry[HouseEngine]


def house_for_entry(hass: HomeAssistant, entry: ConfigEntry) -> HouseConfig:
    """The house map with the household members chosen for this entry."""
    if CONF_PEOPLE in entry.options:
        people_ids = list(entry.options[CONF_PEOPLE])
    else:  # entries created before people were configurable
        people_ids = sorted(hass.states.async_entity_ids("person"))
    people = []
    for entity_id in people_ids:
        state = hass.states.get(entity_id)
        full = str(state.attributes.get("friendly_name") or "") if state else ""
        first = full.split()[0] if full.strip() else entity_id.split(".", 1)[1].split("_")[0].capitalize()
        people.append(NamedEntity(entity_id, first))
    return dataclasses.replace(HOUSE, people=tuple(people))


async def async_setup_entry(hass: HomeAssistant, entry: HomeDashboardConfigEntry) -> bool:
    """Set up the Home dashboard from a config entry."""
    engine = HouseEngine(hass, house_for_entry(hass, entry), f"{SIGNAL_UPDATED}_{entry.entry_id}")
    await engine.async_start()
    entry.async_on_unload(engine.async_stop)
    entry.runtime_data = engine
    hass.data[ENGINE_KEY] = engine
    entry.async_on_unload(entry.add_update_listener(_async_options_updated))
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    await panel.async_register(hass, entry.entry_id, engine.house)
    return True


async def _async_options_updated(hass: HomeAssistant, entry: HomeDashboardConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: HomeDashboardConfigEntry) -> bool:
    """Unload a config entry."""
    unloaded = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if unloaded:
        hass.data.pop(ENGINE_KEY, None)
        panel.async_unregister(hass)
    return unloaded
