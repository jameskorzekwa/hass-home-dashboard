"""Home Assistant glue for the rules engine.

Watches the entities the rules read, rebuilds a snapshot on change (debounced)
and every minute, runs ``rules.evaluate`` and notifies the entities.
"""

from __future__ import annotations

import logging
import re
from collections.abc import Callable
from datetime import timedelta
from typing import Any

from homeassistant.const import EVENT_STATE_CHANGED
from homeassistant.core import Event, HomeAssistant, callback
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.debounce import Debouncer
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.util import dt as dt_util

from .const import DEBOUNCE_SECONDS, REFRESH_INTERVAL_SECONDS, SLEEP_LIGHTS_LABEL
from .rules import EntityState, HouseConfig, HouseReport, evaluate

_LOGGER = logging.getLogger(__name__)

_RESOLVE_EVERY = 10  # re-resolve dynamic entity sets every N refresh ticks


class HouseEngine:
    """Runs the house rules and holds the latest report."""

    def __init__(self, hass: HomeAssistant, house: HouseConfig, signal: str) -> None:
        self.hass = hass
        self.house = house
        self.signal = signal
        self.report: HouseReport | None = None
        self._tracked: set[str] = set()
        self._sleep_lights: list[str] = []
        self._light_floors: dict[str, str] = {}
        self._battery_re = re.compile(house.critical_battery_pattern)
        self._battery_exclude_re = re.compile(house.critical_battery_exclude)
        self._unsubs: list[Callable[[], None]] = []
        self._ticks = 0
        self._debouncer = Debouncer(
            hass,
            _LOGGER,
            cooldown=DEBOUNCE_SECONDS,
            immediate=False,
            function=self._async_refresh_now,
        )

    # ----------------------------------------------------------------- lifecycle

    async def async_start(self) -> None:
        """Resolve entity sets, compute once and start listening."""
        self._resolve_dynamic()
        await self._async_refresh_now()
        self._unsubs.append(
            self.hass.bus.async_listen(EVENT_STATE_CHANGED, self._on_state_changed, event_filter=self._is_tracked)
        )
        self._unsubs.append(
            async_track_time_interval(self.hass, self._on_tick, timedelta(seconds=REFRESH_INTERVAL_SECONDS))
        )

    @callback
    def async_stop(self) -> None:
        """Stop listening (idempotent)."""
        for unsub in self._unsubs:
            unsub()
        self._unsubs.clear()
        shutdown = getattr(self._debouncer, "async_shutdown", None)
        if shutdown is not None:
            shutdown()
        else:  # pragma: no cover - older Home Assistant
            self._debouncer.async_cancel()

    # ----------------------------------------------------------------- tracking

    def _resolve_dynamic(self) -> None:
        """Work out the label-, registry- and pattern-based entity sets."""
        ent_reg = er.async_get(self.hass)
        dev_reg = dr.async_get(self.hass)
        area_reg = ar.async_get(self.hass)

        sleep_lights = sorted(
            entry.entity_id
            for entry in er.async_entries_for_label(ent_reg, SLEEP_LIGHTS_LABEL)
            if entry.entity_id.startswith("light.")
        )
        floors: dict[str, str] = {}
        for entity_id in sleep_lights:
            entry = ent_reg.async_get(entity_id)
            area_id = entry.area_id if entry else None
            if not area_id and entry and entry.device_id:
                device = dev_reg.async_get(entry.device_id)
                area_id = device.area_id if device else None
            area = area_reg.async_get_area(area_id) if area_id else None
            floors[entity_id] = (area.floor_id if area and area.floor_id else "other") or "other"
        self._sleep_lights = sleep_lights
        self._light_floors = floors

        tracked = set(self.house.tracked_entities()) | set(sleep_lights)
        for state in self.hass.states.async_all("sensor"):
            if (
                state.attributes.get("device_class") == "battery"
                and self._battery_re.search(state.entity_id)
                and not self._battery_exclude_re.search(state.entity_id)
            ):
                tracked.add(state.entity_id)
        for state in self.hass.states.async_all("cover"):
            if state.entity_id.startswith(self.house.shade_wrapper_prefix):
                tracked.add(state.entity_id)
        self._tracked = tracked

    @callback
    def _is_tracked(self, event_data: Any) -> bool:
        return event_data.get("entity_id") in self._tracked

    @callback
    def _on_state_changed(self, event: Event) -> None:
        self._debouncer.async_schedule_call()

    @callback
    def _on_tick(self, _now: Any) -> None:
        if not self._unsubs:
            return
        self._ticks += 1
        if self._ticks % _RESOLVE_EVERY == 0:
            self._resolve_dynamic()
        self.hass.async_create_task(self._async_refresh_now(), eager_start=True)

    # ----------------------------------------------------------------- compute

    def snapshot(self) -> dict[str, EntityState]:
        """Current states of every tracked entity."""
        snap: dict[str, EntityState] = {}
        for entity_id in self._tracked:
            state = self.hass.states.get(entity_id)
            if state is None:
                continue
            snap[entity_id] = EntityState(state.state, dict(state.attributes), state.last_changed)
        return snap

    async def _async_refresh_now(self) -> None:
        try:
            self.report = evaluate(
                self.snapshot(),
                self.house,
                dt_util.utcnow(),
                dt_util.get_default_time_zone(),
                sleep_lights=self._sleep_lights,
                light_floors=self._light_floors,
            )
        except Exception:  # noqa: BLE001 - a rules bug must not take the integration down
            # Never keep showing a stale verdict: go unavailable until the rules run again.
            _LOGGER.exception("Home dashboard rules failed; entities are unavailable until the next good run")
            self.report = None
        async_dispatcher_send(self.hass, self.signal)

    @property
    def tracked(self) -> frozenset[str]:
        """Entities currently watched (for diagnostics/tests)."""
        return frozenset(self._tracked)
