# Switch Group Card

A Lovelace card that shows every `switch` and `input_boolean` carrying a
particular Home Assistant label as a vertical list of toggle rows — with
an optional **tri-state master toggle** in the header.

Membership is label-driven: add the label to an entity and it shows up in
the card. No dashboard edits required when the group changes.

## Why not the built-in entities card?

The built-in entities card has a `show_header_toggle`, but with three
meaningful differences from this card:

- **Tri-state master.** HA's header toggle is binary; it can't show
  "some on, some off." This card's master shows an indeterminate state
  (dashed indicator) when members are mixed.
- **Label-driven membership.** Entities cards take a static list. This
  card watches a label, so adding a new switch to the group is a single
  label change in HA — no dashboard edit.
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
label: holiday_lights
show_master_toggle: true
```

Add the `holiday_lights` label to any switch or input_boolean you want in
the card and it appears.

### A couple of use cases

- **Holiday lights** ganged together by a `holiday_lights` label — the
  master toggle turns the whole set on or off as one.
- **Sets of input booleans** (schedules, modes) administered by tag.
- Anywhere "add a label, it shows up" beats maintaining a list.

## Configuration

| Field | Type | Default | What it does |
| --- | --- | --- | --- |
| `label` | string | (required) | Members are entities carrying this HA label. |
| `title` | string | humanized label | Card title. Defaults to a Title-Cased rendering of the label. |
| `show_master_toggle` | bool | `false` | When true, render a tri-state master toggle in the card header. |
| `name_template` | string | none | Jinja template rendered per member; the result replaces the entity's friendly name. Receives `config.entity`. |
| `exclude` | list of entity IDs | `[]` | Members to hide even if labeled. |
| `sort` | `friendly_name` \| `entity_id` \| `none` | `friendly_name` | Member sort order. |

### Master toggle behavior

| Members | Master shows | Click action |
| --- | --- | --- |
| All off | off | turn_on all members |
| All on | on | turn_off all members |
| Mixed (or empty) | indeterminate (dashed) | turn_off all members |
| Zero matched members | hidden | n/a |

`unavailable` and `unknown` members count as "not on", so a
partial-availability group reads as indeterminate, not all-on. The master
state is purely derived from member states — there's no optimistic
locking. Clicking from all-off to all-on causes a brief indeterminate
flicker as members report `on` one by one before the master settles.

## When NOT to enable the master

If the same label is also managed by the
[Radio Switch Group](https://github.com/evaneaston/ha-radio-switch-group)
integration in `force_one_always_on` mode, the master toggle is
semantically out of place — turning all members on would be immediately
corrected by the integration back to a single member.

The card is a presentation layer only and does not detect this case
automatically. Pick the toggle behavior that fits your label's purpose.

## Pairs well with

The [Radio Switch Group](https://github.com/evaneaston/ha-radio-switch-group)
integration enforces uniqueness on the same label (at-most-one-on or
exactly-one-on). A typical setup: `show_master_toggle: false` for radio
groups, `show_master_toggle: true` for ganged groups like holiday lights.
A single label change updates both the card view and the integration's
enforcement scope at once.

## Issues and source

Development happens in the upstream monorepo:
<https://github.com/evaneaston/ha-apps>. Please file issues and PRs there.
