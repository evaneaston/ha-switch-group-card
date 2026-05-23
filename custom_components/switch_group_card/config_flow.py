"""Config flow for Switch Group Card.

Single-instance, zero-input flow. The integration has no per-entry
configuration — its only job is registering the card JS as a Lovelace
resource — so the flow exists solely to give the user a UI install path
instead of editing configuration.yaml. Users with the legacy YAML entry
get migrated transparently via async_step_import.
"""

from typing import Any

from homeassistant.config_entries import ConfigFlow, ConfigFlowResult

from .const import DOMAIN


class SwitchGroupCardConfigFlow(ConfigFlow, domain=DOMAIN):  # type: ignore[call-arg, misc]  # HA ConfigFlow uses metaclass magic mypy can't see without stubs
    """Single-instance setup — confirms the user wants the card available."""

    VERSION = 1

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Show a confirm form, then create the one and only entry."""
        await self.async_set_unique_id(DOMAIN)
        self._abort_if_unique_id_configured()
        if user_input is not None:
            return self.async_create_entry(title="Switch Group Card", data={})
        return self.async_show_form(step_id="user")

    async def async_step_import(self, import_data: dict[str, Any]) -> ConfigFlowResult:
        """Migrate the legacy `switch_group_card:` configuration.yaml entry.

        HA calls this when async_setup sees the domain in YAML config and
        kicks off an import flow. Treated identically to async_step_user.
        """
        return await self.async_step_user(user_input={})
