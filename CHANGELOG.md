# Changelog

## [v0.3.0]

- switch-group-card: make on-row highlighting opt-in (highlight_active)

## [v0.2.0]

- switch-group-card: strip device name from member row names

## [v0.1.0]

- **BREAKING: group-entity membership.** The card now renders the members of a group-like entity (`group: switch.my_group`) — any entity exposing an `entity_id` list attribute (smart groups, native group helpers, old-style groups). The `label:` option is removed; update card configs by pointing them at a group (e.g. a [Smart Group](https://github.com/evaneaston/ha-smart-group) with the same label criteria).
- **Master toggle delegates to the group.** Clicking the master calls `homeassistant.turn_on/off` on the group entity, so radio-mode smart groups keep their semantics.
- The editor warns when a radio-mode smart group is combined with the master toggle (read from the group's `mode` attribute — the old radio-switch-group config-entry sniffing is gone).

## [v0.0.2]

- **UI install via config flow.** Adding Switch Group Card no longer requires a `switch_group_card:` entry in `configuration.yaml`. Click **Settings → Devices & services → Add Integration → Switch Group Card** and confirm — the card type then becomes available in the dashboard card picker. Existing users with the YAML line are migrated transparently on first boot; the line can stay (it becomes a no-op) or be removed.

## [v0.0.1]

Initial version.
