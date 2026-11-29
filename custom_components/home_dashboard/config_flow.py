"""Config flow for the Home dashboard.

Single instance. The house map lives in ``const.py``; the only user choice is
which people's presence counts (home/away), so no personal names are stored in
the repository.
"""

from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.config_entries import ConfigEntry, ConfigFlow, ConfigFlowResult, OptionsFlow
from homeassistant.core import callback
from homeassistant.helpers import selector

from .const import CONF_PEOPLE, DOMAIN, NAME


def _people_schema(default: list[str]) -> vol.Schema:
    return vol.Schema(
        {
            vol.Required(CONF_PEOPLE, default=default): selector.EntitySelector(
                selector.EntitySelectorConfig(domain="person", multiple=True)
            )
        }
    )


class HomeDashboardConfigFlow(ConfigFlow, domain=DOMAIN):
    """One-step setup: pick the household members."""

    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Handle the only step."""
        await self.async_set_unique_id(DOMAIN)
        self._abort_if_unique_id_configured()
        if user_input is not None:
            return self.async_create_entry(title=NAME, data={}, options={CONF_PEOPLE: user_input[CONF_PEOPLE]})
        default = sorted(self.hass.states.async_entity_ids("person"))
        return self.async_show_form(step_id="user", data_schema=_people_schema(default))

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        """Allow changing the household members later."""
        return HomeDashboardOptionsFlow()


class HomeDashboardOptionsFlow(OptionsFlow):
    """Change which people count for presence."""

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Show the people picker."""
        if user_input is not None:
            return self.async_create_entry(data={CONF_PEOPLE: user_input[CONF_PEOPLE]})
        current = list(self.config_entry.options.get(CONF_PEOPLE, []))
        return self.async_show_form(step_id="init", data_schema=_people_schema(current))
