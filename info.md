# Switch Group Card

A Lovelace card that renders a group-like entity's members — any entity
exposing an `entity_id` list attribute — as a vertical list of toggle
rows, with an optional tri-state master toggle.

Membership follows the group: point the card at a
[Smart Group](https://github.com/evaneaston/ha-smart-group), a native
group helper, or an old-style `group:` entity, and the card renders
whatever it currently contains — no dashboard edit when membership
changes.

See the README for installation and configuration.
