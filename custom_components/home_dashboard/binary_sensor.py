"""Binary sensor: is there any security issue right now?"""

from __future__ import annotations

from homeassistant.components.binary_sensor import BinarySensorDeviceClass, BinarySensorEntity
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from . import HomeDashboardConfigEntry
from .entity import HomeDashboardEntity
from .rules import LEVEL_OK


async def async_setup_entry(
    hass: HomeAssistant,
    entry: HomeDashboardConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Create the binary sensor."""
    async_add_entities([SecurityProblemSensor(entry.runtime_data, entry.entry_id, "security_problem")])


class SecurityProblemSensor(HomeDashboardEntity, BinarySensorEntity):
    """On while the security verdict is anything other than "All secure"."""

    _attr_device_class = BinarySensorDeviceClass.PROBLEM

    @property
    def is_on(self) -> bool | None:
        report = self._engine.report
        return None if report is None else report.security.level != LEVEL_OK
