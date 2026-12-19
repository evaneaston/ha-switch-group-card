# Switch Group Card

A Lovelace card that renders a **group entity's members** — any entity
exposing an `entity_id` list attribute ([Smart Group](https://github.com/evaneaston/ha-smart-group)
entities, native Home Assistant group helpers, old-style `group:`
entities) — as a vertical list of toggle rows, with an optional
**tri-state master toggle** in the header.

Membership follows the group: add or remove a member there and the card
picks it up on the next state update. No dashboard edit required when the
group changes.

## Why not the built-in entities card?

The built-in entities card has a `show_header_toggle`, but with three
meaningful differences from this card:

- **Tri-state master.** HA's header toggle is binary; it can't show
  "some on, some off." This card's master shows an indeterminate state
  (dashed indicator) when members are mixed.
- **Membership follows the group.** The card doesn't hold its own entity
  list — it reads whatever's in the `entity_id` attribute of the entity
  you point it at. Change the group's criteria (or edit a native group
  helper), not the dashboard.
- **Per-member name templating.** A single Jinja template is applied to
  every member (e.g. stripping a common prefix from friendly names).

## Install

### HACS (recommended)

1. In HACS, open the menu in the top-right and choose **Custom repositories**.
2. Add `https://github.com/evaneaston/ha-switch-group-card`, category
   **Integration**.
3. Install **Switch Group Card** and restart Home Assistant.
4. Go to **Settings → Devices & services → Add Integration** and pick
   **Switch Group Card**. Confirm — there is nothing to configure here;
   the card itself is configured per-instance when you add it to a
   dashboard. After this, the card registers itself as a Lovelace
   resource and `type: custom:switch-group-card` becomes available in
   the dashboard card picker.

### Manual

1. Copy `custom_components/switch_group_card/` into your Home Assistant
   `config/custom_components/` directory.
2. Restart Home Assistant.
3. Add the integration from the UI per step 4 above.

## Use it in a dashboard

Pick **Switch Group Card** in the **Add card** picker, or write the YAML
directly:

```yaml
type: custom:switch-group-card
group: switch.christmas_outlets
show_master_toggle: true
```

`group` takes the entity ID of any group-like entity — a
[Smart Group](https://github.com/evaneaston/ha-smart-group) switch, a
native `group.*` helper, or an old-style `group:` entity. Whatever's in
its `entity_id` attribute becomes the card's rows.

### A couple of use cases

- **A criteria-driven set** — point the card at a Smart Group and the row
  list tracks whatever the group's labels/areas/filter currently resolve
  to, with zero dashboard maintenance.
- **A fixed, hand-picked set** — point it at a native `group:` helper for
  a small list that genuinely never changes.
- **Holiday lights, a scene's worth of switches, anything you'd otherwise
  hand-maintain as a YAML list** — put a group entity between the card
  and the entities instead.

## Configuration

| Field | Type | Default | What it does |
| --- | --- | --- | --- |
| `group` | string | (required) | Entity ID of a group-like entity; members come from its `entity_id` attribute. |
| `title` | string | the group's friendly name | Card title. Falls back to the group's entity ID, then to "Switch Group", if no friendly name is available. |
| `show_master_toggle` | bool | `false` | When true, render a tri-state master toggle in the card header. |
| `highlight_active` | bool | `false` | When true, rows that are on get a tinted background, an active-colored icon and a heavier name. Off, only the switch shows the state. |
| `name_template` | string | none | Jinja template rendered per member; the result replaces the default row name. Receives `config.entity`. |
| `exclude` | list of entity IDs | `[]` | Members to hide even if the group includes them. |
| `sort` | `friendly_name` \| `entity_id` \| `none` | `friendly_name` | Member sort order. |

By default each row shows the member's friendly name with its device's name
stripped from the front (`kasa-outlet-2 Transformers Lights` → `Transformers
Lights`), matching how Home Assistant's own cards name device entities.
`sort: friendly_name` sorts by that displayed name.

If `group` is missing, points at an entity that doesn't exist, points at
an entity with no `entity_id` list attribute, or resolves to zero members
(after `exclude`), the card renders a plain-language status message in
place of the row list instead of an error.

### Master toggle behavior

| Members | Master shows | Click action |
| --- | --- | --- |
| All off | off | `turn_on` the group entity |
| All on | on | `turn_off` the group entity |
| Mixed (or empty) | indeterminate (dashed) | `turn_off` the group entity |
| Zero matched members | hidden | n/a |

`unavailable` and `unknown` members count as "not on", so a
partial-availability group reads as indeterminate, not all-on. The master
state is purely derived from member states — there's no optimistic
locking. Clicking from all-off to all-on causes a brief indeterminate
flicker as members report `on` one by one before the master settles.

The master no longer toggles members directly — clicking it calls
`homeassistant.turn_on` / `turn_off` **on the group entity itself**. For a
plain group this turns every member on or off, same as before. For a
[Smart Group](https://github.com/evaneaston/ha-smart-group) in a radio
mode (`at_most_one_on` / `exactly_one_on`), the group's own `turn_on` is
mode-aware: it activates the **preferred member** instead of turning
everything on. The card's visual editor warns when it detects this
combination (a radio-mode group with the master toggle enabled) by
reading the group's `mode` attribute.

## Pairs well with

The [Smart Group](https://github.com/evaneaston/ha-smart-group) integration
builds group-like entities from criteria — labels, areas, an optional
entity-filter template — instead of a fixed list, and can optionally
enforce radio semantics (at most one member on, or exactly one member
always on). Point this card at a smart group's switch entity and the
dashboard view and the group's own enforcement scope stay in lockstep,
because they read the same membership.

## Issues and source

Development happens in the upstream monorepo:
<https://github.com/evaneaston/ha-apps>. Please file issues and PRs there.
