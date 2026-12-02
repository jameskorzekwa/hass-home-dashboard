"""Registers the "Home" sidebar panel and serves its static files."""

from __future__ import annotations

import copy
import inspect
import logging
import os
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers import floor_registry as fr

from .const import (
    DOMAIN,
    PANEL_ENTITY_KEYS,
    PANEL_ICON,
    PANEL_JS,
    PANEL_LAYOUT,
    PANEL_TITLE,
    PANEL_URL_PATH,
    PANEL_WEBCOMPONENT,
    STATIC_REGISTERED_KEY,
    STATIC_URL,
)
from .rules import HouseConfig

_LOGGER = logging.getLogger(__name__)

FRONTEND_DIR = os.path.join(os.path.dirname(__file__), "frontend")


def resolve_entities(hass: HomeAssistant, entry_id: str) -> dict[str, str]:
    """Map each panel key to this entry's actual entity id."""
    registry = er.async_get(hass)
    out: dict[str, str] = {}
    for key, platform in PANEL_ENTITY_KEYS.items():
        entity_id = registry.async_get_entity_id(platform, DOMAIN, f"{entry_id}_{key}")
        out[key] = entity_id or f"{platform}.home_dashboard_{key}"
    return out


def build_panel_config(hass: HomeAssistant, entry_id: str, house: HouseConfig) -> dict[str, Any]:
    """Everything the panel needs, resolved for this installation."""
    config = copy.deepcopy(PANEL_LAYOUT)
    config["entities"] = resolve_entities(hass, entry_id)
    config["people"] = [{"entity_id": p.entity_id, "name": p.name} for p in house.people]
    config["floor_names"] = {floor.floor_id: floor.name for floor in fr.async_get(hass).async_list_floors()}
    config["area_names"] = {area.id: area.name for area in ar.async_get(hass).async_list_areas()}
    # Fallback for the embedded Airzone card if its own panel is not registered.
    airzone = hass.config_entries.async_entries("airzone_cloud")
    config["climate"]["airzone_config_entry"] = airzone[0].entry_id if airzone else None
    config["config_entry"] = entry_id
    return config


async def async_register(hass: HomeAssistant, entry_id: str, house: HouseConfig) -> bool:
    """Serve the frontend files (once per process) and (re)register the panel."""
    try:
        from homeassistant.components import frontend
        from homeassistant.components.http import StaticPathConfig
        from homeassistant.components.panel_custom import async_register_panel

        if not hass.data.get(STATIC_REGISTERED_KEY):
            await hass.http.async_register_static_paths([StaticPathConfig(STATIC_URL, FRONTEND_DIR, False)])
            hass.data[STATIC_REGISTERED_KEY] = True

        version = str(int(os.path.getmtime(os.path.join(FRONTEND_DIR, PANEL_JS))))
        frontend.async_remove_panel(hass, PANEL_URL_PATH, warn_if_unknown=False)
        kwargs: dict[str, Any] = {}
        # The panel pads its own safe areas (its tab bar sits on the home indicator);
        # only pass the option on Home Assistant versions that have it.
        if "handle_safe_area" in inspect.signature(async_register_panel).parameters:
            kwargs["handle_safe_area"] = True
        await async_register_panel(
            hass,
            frontend_url_path=PANEL_URL_PATH,
            webcomponent_name=PANEL_WEBCOMPONENT,
            sidebar_title=PANEL_TITLE,
            sidebar_icon=PANEL_ICON,
            module_url=f"{STATIC_URL}/{PANEL_JS}?v={version}",
            config=build_panel_config(hass, entry_id, house),
            require_admin=False,
            **kwargs,
        )
    except Exception:  # noqa: BLE001 - the panel must never break the rules engine
        _LOGGER.exception("Failed to register the Home panel")
        return False
    return True


def async_unregister(hass: HomeAssistant) -> None:
    """Remove the panel (static files stay registered for the process lifetime)."""
    try:
        from homeassistant.components import frontend

        frontend.async_remove_panel(hass, PANEL_URL_PATH, warn_if_unknown=False)
    except Exception:  # noqa: BLE001
        _LOGGER.debug("Home panel removal failed", exc_info=True)
