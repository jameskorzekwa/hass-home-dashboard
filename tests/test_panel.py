"""Panel registration and panel config."""

from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

from homeassistant.core import HomeAssistant
from homeassistant.helpers import floor_registry as fr
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.home_dashboard import panel
from custom_components.home_dashboard.const import (
    CONF_PEOPLE,
    DOMAIN,
    PANEL_URL_PATH,
    PANEL_WEBCOMPONENT,
    STATIC_REGISTERED_KEY,
    STATIC_URL,
)


async def _setup(hass: HomeAssistant) -> MockConfigEntry:
    hass.states.async_set("person.alex", "home", {"friendly_name": "Alex Example"})
    entry = MockConfigEntry(domain=DOMAIN, data={}, options={CONF_PEOPLE: ["person.alex"]}, unique_id=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def test_setup_registers_static_files_and_panel(hass: HomeAssistant) -> None:
    fr.async_get(hass).async_create("Upstairs")
    hass.http = MagicMock()
    hass.http.async_register_static_paths = AsyncMock()
    with (
        patch("homeassistant.components.panel_custom.async_register_panel", autospec=True) as reg,
        patch("homeassistant.components.frontend.async_remove_panel") as remove,
    ):
        entry = await _setup(hass)

    hass.http.async_register_static_paths.assert_awaited_once()
    static = hass.http.async_register_static_paths.await_args.args[0][0]
    assert static.url_path == STATIC_URL
    assert static.path.endswith("frontend")
    assert hass.data[STATIC_REGISTERED_KEY] is True
    remove.assert_called()  # stale registration from a reload is cleared first

    kwargs = reg.await_args.kwargs
    assert kwargs["handle_safe_area"] is True  # supported by this Home Assistant version
    assert kwargs["frontend_url_path"] == PANEL_URL_PATH
    assert kwargs["webcomponent_name"] == PANEL_WEBCOMPONENT
    assert kwargs["sidebar_title"] == "Home"
    assert kwargs["require_admin"] is False
    assert kwargs["module_url"].startswith(f"{STATIC_URL}/home-dashboard-panel.js?v=")
    config = kwargs["config"]
    assert config["entities"] == {
        "security": "sensor.home_dashboard_security",
        "attention": "sensor.home_dashboard_attention",
        "bedtime": "sensor.home_dashboard_bedtime",
        "context": "sensor.home_dashboard_context",
        "security_problem": "binary_sensor.home_dashboard_security_problem",
    }
    assert config["people"] == [{"entity_id": "person.alex", "name": "Alex"}]
    assert config["floor_names"] == {"upstairs": "Upstairs"}
    assert config["weather"]["forecast"] == "weather.home"
    assert config["config_entry"] == entry.entry_id
    # every sub-dashboard is a custom view inside the panel (no built-in dashboards)
    assert [v["key"] for v in config["views"]] == ["rooms", "climate", "security", "shades"]
    assert all("path" not in v for v in config["views"])
    assert "tabs" not in config and "rooms_path" not in config
    assert not any(link["path"] in ("/testing-areas", "/security", "/climate", "/shades") for link in config["links"])
    assert config["climate"]["airzone_panel"] == "airzone-schedules"
    assert config["climate"]["airzone_config_entry"] is None  # no airzone_cloud entry in the test instance
    assert config["shades"] == {"panel": "shades"}
    assert isinstance(config["area_names"], dict)
    assert config["security"]["garages"][0]["entity_id"] == "cover.garage_main_garage_door"
    assert all(cam["snapshot"].startswith("camera.") for cam in config["security"]["cameras"])

    with patch("homeassistant.components.frontend.async_remove_panel") as remove:
        assert await hass.config_entries.async_unload(entry.entry_id)
        await hass.async_block_till_done()
    remove.assert_called_once_with(hass, PANEL_URL_PATH, warn_if_unknown=False)


async def test_panel_failure_does_not_break_setup(hass: HomeAssistant) -> None:
    hass.http = None  # e.g. http not loaded
    await _setup(hass)
    assert hass.states.get("sensor.home_dashboard_security") is not None


async def test_panel_config_tracks_renamed_entities(hass: HomeAssistant) -> None:
    from homeassistant.helpers import entity_registry as er

    with patch.object(panel, "async_register", new=AsyncMock(return_value=True)):
        entry = await _setup(hass)
    reg = er.async_get(hass)
    reg.async_update_entity("sensor.home_dashboard_security", new_entity_id="sensor.house_security")
    assert panel.resolve_entities(hass, entry.entry_id)["security"] == "sensor.house_security"


async def test_reload_registers_static_once_and_replaces_panel(hass: HomeAssistant) -> None:
    hass.http = MagicMock()
    hass.http.async_register_static_paths = AsyncMock()
    with (
        patch("homeassistant.components.panel_custom.async_register_panel", new=AsyncMock()) as reg,
        patch("homeassistant.components.frontend.async_remove_panel") as remove,
    ):
        entry = await _setup(hass)
        assert await hass.config_entries.async_reload(entry.entry_id)
        await hass.async_block_till_done()
    hass.http.async_register_static_paths.assert_awaited_once()
    assert reg.await_count == 2
    # removed before each registration (and once on unload during the reload)
    assert remove.call_count >= 3


async def test_handle_safe_area_omitted_on_older_home_assistant(hass: HomeAssistant) -> None:
    hass.http = MagicMock()
    hass.http.async_register_static_paths = AsyncMock()
    calls = []

    async def old_register_panel(
        hass,
        frontend_url_path,
        webcomponent_name,
        sidebar_title=None,
        sidebar_icon=None,
        js_url=None,
        module_url=None,
        embed_iframe=False,
        trust_external=False,
        config=None,
        require_admin=False,
        config_panel_domain=None,
    ):
        calls.append(module_url)

    with (
        patch("homeassistant.components.panel_custom.async_register_panel", new=old_register_panel),
        patch("homeassistant.components.frontend.async_remove_panel"),
    ):
        await _setup(hass)
    assert len(calls) == 1


async def test_panel_config_finds_the_airzone_entry(hass: HomeAssistant) -> None:
    airzone = MockConfigEntry(domain="airzone_cloud", data={}, title="Airzone")
    airzone.add_to_hass(hass)
    with patch.object(panel, "async_register", new=AsyncMock(return_value=True)):
        entry = await _setup(hass)
    config = panel.build_panel_config(hass, entry.entry_id, entry.runtime_data.house)
    assert config["climate"]["airzone_config_entry"] == airzone.entry_id
