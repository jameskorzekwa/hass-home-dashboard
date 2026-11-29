"""Sensors published by the Home dashboard rules engine."""

from __future__ import annotations

from typing import Any

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from . import HomeDashboardConfigEntry
from .entity import HomeDashboardEntity
from .rules import LEVELS

CONTEXT_MODES = ["day", "evening", "night", "bedtime", "morning", "away"]


async def async_setup_entry(
    hass: HomeAssistant,
    entry: HomeDashboardConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Create the sensors."""
    engine = entry.runtime_data
    async_add_entities(
        [
            SecuritySensor(engine, entry.entry_id, "security"),
            AttentionSensor(engine, entry.entry_id, "attention"),
            BedtimeSensor(engine, entry.entry_id, "bedtime"),
            ContextSensor(engine, entry.entry_id, "context"),
        ]
    )


class SecuritySensor(HomeDashboardEntity, SensorEntity):
    """Overall security level: ok, info, warn, alert or critical."""

    _attr_device_class = SensorDeviceClass.ENUM
    _attr_options = list(LEVELS)
    _unrecorded_attributes = frozenset({"issues", "doors", "stats", "dog_door"})

    @property
    def native_value(self) -> str | None:
        report = self._engine.report
        return report.security.level if report else None

    @property
    def extra_state_attributes(self) -> dict[str, Any] | None:
        report = self._engine.report
        return report.security.as_attributes() if report else None


class AttentionSensor(HomeDashboardEntity, SensorEntity):
    """Number of household-actionable attention items."""

    _attr_native_unit_of_measurement = "items"
    _unrecorded_attributes = frozenset({"items"})

    @property
    def native_value(self) -> int | None:
        report = self._engine.report
        return len(report.attention) if report else None

    @property
    def extra_state_attributes(self) -> dict[str, Any] | None:
        report = self._engine.report
        return {"items": [item.as_dict() for item in report.attention]} if report else None


class BedtimeSensor(HomeDashboardEntity, SensorEntity):
    """Number of things that need a person before bed (Sleep can't fix them)."""

    _attr_native_unit_of_measurement = "items"
    _unrecorded_attributes = frozenset({"needs_you", "sleep_handles", "lights_on_by_floor"})

    @property
    def native_value(self) -> int | None:
        report = self._engine.report
        return len(report.bedtime.needs_you) if report else None

    @property
    def extra_state_attributes(self) -> dict[str, Any] | None:
        report = self._engine.report
        return report.bedtime.as_attributes() if report else None


class ContextSensor(HomeDashboardEntity, SensorEntity):
    """Time-of-day/presence mode that drives the dashboard's context card."""

    _attr_device_class = SensorDeviceClass.ENUM
    _attr_options = CONTEXT_MODES

    @property
    def native_value(self) -> str | None:
        report = self._engine.report
        return report.context.mode if report else None

    @property
    def extra_state_attributes(self) -> dict[str, Any] | None:
        report = self._engine.report
        return report.context.as_dict() if report else None
