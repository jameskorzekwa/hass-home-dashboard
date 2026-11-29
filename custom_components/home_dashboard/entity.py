"""Shared entity base for the Home dashboard."""

from __future__ import annotations

from homeassistant.core import callback
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity import Entity

from .const import DOMAIN, NAME, SIGNAL_UPDATED
from .engine import HouseEngine


class HomeDashboardEntity(Entity):
    """Base entity: pushed by the engine, never polled."""

    _attr_has_entity_name = True
    _attr_should_poll = False

    def __init__(self, engine: HouseEngine, entry_id: str, key: str) -> None:
        self._engine = engine
        self._attr_unique_id = f"{entry_id}_{key}"
        self._attr_translation_key = key
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry_id)},
            name=NAME,
            manufacturer="jameskorzekwa",
            model="House rules engine",
            entry_type=DeviceEntryType.SERVICE,
        )

    @property
    def available(self) -> bool:
        """Available once the engine has produced a report."""
        return self._engine.report is not None

    async def async_added_to_hass(self) -> None:
        """Follow engine updates."""
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_UPDATED, self._handle_update))

    @callback
    def _handle_update(self) -> None:
        self.async_write_ha_state()
