"""Switch Group Card — registers the bundled JS as a Lovelace resource.

This integration has no entities and no config flow. Its sole job is making
the bundled card JS available to the frontend. The registration is idempotent
across reloads, so multiple instances of the integration domain (which can't
happen here, but mirrors the extendable-timer pattern for safety) won't race.

The Lovelace resource URL carries a ?v=<version> query string sourced from
manifest.json. Bumping the manifest version on a card change forces every
HA frontend to refetch the JS — without this, browsers cache the old module
indefinitely and users see stale behavior even after hard-refresh. The static
path itself ignores the query string.
"""

import logging

from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.const import EVENT_HOMEASSISTANT_STARTED
from homeassistant.core import Event, HomeAssistant
from homeassistant.helpers.typing import ConfigType
from homeassistant.loader import async_get_integration

from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)

CARD_PATH = "/switch_group_card_static/switch-group-card.js"
CARD_FILE = "custom_components/switch_group_card/www/switch-group-card.js"
LOVELACE_DOMAIN = "lovelace"


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Register the bundled card on first integration load."""
    hass.data.setdefault(DOMAIN, {})

    # Cache-bust the Lovelace resource on every version bump.
    integration = await async_get_integration(hass, DOMAIN)
    card_url = f"{CARD_PATH}?v={integration.version}"
    hass.data[DOMAIN]["_card_url"] = card_url

    await _async_register_static_path_once(hass)
    await _async_ensure_card_loadable(hass, card_url)
    return True


async def _async_register_static_path_once(hass: HomeAssistant) -> None:
    """Register the card's static path so HA serves the JS file.

    Set the flag *before* the await so concurrent setup paths can't both
    pass the guard. Path registration is on the unversioned URL — HA's
    static handler ignores query strings, so the same path serves every
    versioned request.
    """
    if hass.data[DOMAIN].get("_card_static_path_registered"):
        return
    hass.data[DOMAIN]["_card_static_path_registered"] = True
    await hass.http.async_register_static_paths(
        [
            StaticPathConfig(
                CARD_PATH,
                hass.config.path(CARD_FILE),
                cache_headers=False,
            )
        ]
    )


async def _async_register_lovelace_resource(hass: HomeAssistant, card_url: str) -> bool:
    """Register the card as a Lovelace resource so lovelace awaits its load.

    On version bumps, an existing resource entry is updated in place rather
    than creating a duplicate. The match is by URL path (ignoring the
    ?v=... query string), so old versioned and unversioned entries both
    migrate cleanly to the new versioned URL.

    Returns True on success or already-registered. Returns False when not
    applicable (YAML-mode lovelace, lovelace not loaded yet) — caller falls
    back to add_extra_js_url.
    """
    if hass.data[DOMAIN].get("_card_resource_registered"):
        return True

    lovelace = hass.data.get(LOVELACE_DOMAIN)
    resources = getattr(lovelace, "resources", None)
    if resources is None or not hasattr(resources, "async_create_item"):
        return False

    if not getattr(resources, "loaded", True):
        try:
            await resources.async_load()
        except Exception as err:
            _LOGGER.debug("lovelace resources async_load failed: %s", err)
            return False

    try:
        existing = None
        legacy_path_prefix = "/radio_switch_group_card_static/"
        for item in resources.async_items():
            url = item.get("url", "")
            path = url.split("?", 1)[0]
            # Match the new path, the unversioned new path, or the pre-rename
            # path (so an existing radio_switch_group_card entry gets
            # rewritten in place instead of leaving an orphan).
            if (
                url == card_url
                or path == CARD_PATH
                or path.startswith(legacy_path_prefix)
            ):
                existing = item
                break

        if existing is None:
            await resources.async_create_item({"url": card_url, "res_type": "module"})
            _LOGGER.info("Registered Lovelace resource %s", card_url)
        elif existing.get("url") != card_url:
            await resources.async_update_item(
                existing["id"], {"url": card_url, "res_type": "module"}
            )
            _LOGGER.info(
                "Updated Lovelace resource: %s -> %s", existing.get("url"), card_url
            )
    except Exception as err:
        _LOGGER.debug("lovelace resource registration failed: %s", err)
        return False

    hass.data[DOMAIN]["_card_resource_registered"] = True
    return True


async def _async_ensure_card_loadable(hass: HomeAssistant, card_url: str) -> None:
    """Best-effort: prefer Lovelace resources (loading order awaited).

    Fall back to add_extra_js_url for YAML-mode users.
    """
    if await _async_register_lovelace_resource(hass, card_url):
        return

    if not hass.data[DOMAIN].get("_card_extra_js_registered"):
        add_extra_js_url(hass, card_url)
        hass.data[DOMAIN]["_card_extra_js_registered"] = True

    if hass.data[DOMAIN].get("_card_resource_registered"):
        return

    if hass.is_running:
        return

    async def _retry_after_started(_event: Event) -> None:
        await _async_register_lovelace_resource(hass, card_url)

    hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STARTED, _retry_after_started)
