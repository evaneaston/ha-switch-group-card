// Switch Group Card
// Renders a group-like entity's members (its entity_id attribute) as a
// vertical list of toggle rows.

// eslint-disable-next-line no-unused-vars
const PLATFORM = "switch_group_card";

// --- Pure helpers (unit-tested in dev/tests/unit/switch_group_card) ---

// Extract a group-like entity's member list. Returns null when the state
// object is missing or carries no entity_id list attribute — the caller
// renders a "not a group entity" status for that case.
export function membersFromState(stateObj) {
  const list = stateObj?.attributes?.entity_id;
  if (!Array.isArray(list)) return null;
  return list.filter((e) => typeof e === "string");
}

// Derive the master toggle state from member entity states.
// Returns "on" | "off" | "indeterminate" | "empty".
//   - All members on → "on".
//   - All members off / unavailable / unknown → "off" (treat non-on as off).
//   - Any mix of on with anything else → "indeterminate".
//   - Empty input → "empty" (caller hides the master).
export function deriveMasterState(memberStates) {
  if (!Array.isArray(memberStates) || memberStates.length === 0) return "empty";
  let anyOn = false;
  let anyNotOn = false;
  for (const s of memberStates) {
    if (s === "on") anyOn = true;
    else anyNotOn = true;
  }
  if (anyOn && anyNotOn) return "indeterminate";
  if (anyOn) return "on";
  return "off";
}

// friendly_name for a has_entity_name entity is "<device> <entity>". HA's
// own cards strip the device prefix when showing such entities; mirror
// that (same separators and capitalisation as the frontend's
// stripPrefixFromEntityName) so rows don't repeat the device name.
export function stripDeviceName(friendlyName, deviceName) {
  if (!friendlyName || !deviceName) return friendlyName;
  const lower = friendlyName.toLowerCase();
  for (const sep of [" - ", ": ", " "]) {
    const prefix = `${deviceName}${sep}`.toLowerCase();
    if (lower.startsWith(prefix)) {
      const rest = friendlyName.substring(prefix.length).trim();
      if (rest) return rest[0].toUpperCase() + rest.slice(1);
    }
  }
  return friendlyName;
}

export function memberDisplayName(hass, entityId) {
  const friendly = hass.states[entityId]?.attributes?.friendly_name || entityId;
  const deviceId = hass.entities?.[entityId]?.device_id;
  const device = deviceId ? hass.devices?.[deviceId] : undefined;
  return stripDeviceName(friendly, device?.name_by_user || device?.name);
}

// --- Card class ---

class SwitchGroupCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._hass = null;
    this._config = null;
    this._renderedShell = false;
  }

  static getConfigElement() {
    return document.createElement("switch-group-card-editor");
  }

  static getStubConfig() {
    return { type: "custom:switch-group-card", group: "" };
  }

  setConfig(config) {
    // Don't throw — HA passes partial configs during page reloads. Validate
    // softly and render an error-shaped card if the config is unusable.
    const cfg = config || {};
    this._config = {
      group: typeof cfg.group === "string" ? cfg.group : "",
      title: typeof cfg.title === "string" ? cfg.title : null,
      name_template: typeof cfg.name_template === "string" ? cfg.name_template : null,
      exclude: Array.isArray(cfg.exclude) ? cfg.exclude.slice() : [],
      sort: ["friendly_name", "entity_id", "none"].includes(cfg.sort) ? cfg.sort : "friendly_name",
      show_master_toggle: cfg.show_master_toggle === true,
      highlight_active: cfg.highlight_active === true,
    };
    this._renderedShell = false;
    this.shadowRoot.innerHTML = "";
    // New config — drop any existing subs; they'll re-establish on next _render.
    this._memberIdsKey = null;
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  getCardSize() {
    return 2;
  }

  _render() {
    if (!this._config) return;
    if (!this._renderedShell) {
      this._renderShell();
    }
    const rowsContainer = this.shadowRoot.querySelector(".rows");
    if (!this._hass || !this._hass.states) {
      rowsContainer.innerHTML = `<div class="status">Loading...</div>`;
      return;
    }

    this._updateTitle();

    const resolved = this._resolveMembers();
    if (resolved.status !== "ok") {
      rowsContainer.innerHTML = `<div class="status">${resolved.message}</div>`;
      this._updateMasterVisibility(false);
      return;
    }
    const members = resolved.members;

    // Refresh template subscriptions if the member set changed.
    const memberIdsKey = members.join(",");
    if (memberIdsKey !== this._memberIdsKey) {
      this._memberIdsKey = memberIdsKey;
      this._refreshNameSubscriptions(members);
    }

    this._updateMasterVisibility(true);
    this._updateMasterToggle(members);

    rowsContainer.innerHTML = this._renderRows(members);
  }

  _updateTitle() {
    const header = this.shadowRoot.querySelector(".card-header .name");
    if (!header) return;
    const friendly = this._hass.states[this._config.group]?.attributes?.friendly_name;
    header.textContent = this._config.title || friendly || this._config.group || "Switch Group";
  }

  _updateMasterVisibility(visible) {
    if (!this._config.show_master_toggle) return;
    const master = this.shadowRoot.querySelector(".master-toggle");
    if (!master) return;
    master.style.display = visible ? "" : "none";
  }

  _updateMasterToggle(members) {
    if (!this._config.show_master_toggle) return;
    const master = this.shadowRoot.querySelector(".master-toggle");
    if (!master) return;
    const states = members.map((id) => this._hass.states[id]?.state ?? "unknown");
    const derived = deriveMasterState(states);
    // "empty" only happens when members.length === 0, handled upstream.
    const aria = derived === "on" ? "true" : derived === "indeterminate" ? "mixed" : "false";
    master.setAttribute("aria-checked", aria);
  }

  _renderRows(members) {
    const hass = this._hass;
    return members
      .map((id) => {
        const state = hass.states[id];
        // Each row reflects ITS OWN entity's on/off state. The card is a
        // plain switch group; "at most one on" enforcement (if any) comes
        // from the group entity's own semantics (e.g. a radio-mode smart
        // group), not from the card itself.
        const isOn = state.state === "on";
        const name = this._renderedNames?.[id] || memberDisplayName(hass, id);
        const icon = state.attributes.icon || "mdi:toggle-switch-outline";
        return `
          <div class="row${isOn ? " active" : ""}" data-entity="${id}"
               role="switch" tabindex="0" aria-checked="${isOn}">
            <ha-icon class="entity-icon" icon="${icon}"></ha-icon>
            <div class="name">${name}</div>
            <ha-switch class="row-switch" ${isOn ? "checked" : ""}></ha-switch>
          </div>
        `;
      })
      .join("");
  }

  _resolveMembers() {
    const hass = this._hass;
    const cfg = this._config;
    if (!cfg.group) {
      return { status: "error", message: "No group configured" };
    }
    const groupState = hass.states[cfg.group];
    if (!groupState) {
      return {
        status: "error",
        message: `Entity <code>${cfg.group}</code> not found`,
      };
    }
    const listed = membersFromState(groupState);
    if (listed === null) {
      return {
        status: "error",
        message: `<code>${cfg.group}</code> is not a group entity`,
      };
    }
    const excluded = new Set(cfg.exclude);
    // Skip members without a state object — group attributes can briefly
    // reference stale ids around registry changes.
    const matched = listed.filter((id) => !excluded.has(id) && hass.states[id]);
    if (matched.length === 0) {
      return { status: "error", message: "Group has no members" };
    }

    let sorted = matched;
    if (cfg.sort === "entity_id") sorted = [...matched].sort();
    else if (cfg.sort !== "none") {
      sorted = [...matched].sort((a, b) => {
        const an = memberDisplayName(hass, a);
        const bn = memberDisplayName(hass, b);
        return an.localeCompare(bn);
      });
    }
    return { status: "ok", members: sorted };
  }

  _renderShell() {
    const title = this._config.title || this._config.group || "Switch Group";
    const masterMarkup = this._config.show_master_toggle
      ? `<span class="master-toggle" role="switch" tabindex="0" aria-checked="false">
           <span class="master-track"><span class="master-thumb"></span></span>
         </span>`
      : "";
    this.shadowRoot.innerHTML = `
      <ha-card class="${this._config.highlight_active ? "highlight-active" : ""}">
        <h1 class="card-header">
          <div class="name">${title}</div>
          ${masterMarkup}
        </h1>
        <div class="rows" aria-label="${title}"></div>
        <style>
          ha-card { overflow: hidden; }
          .card-header { display: flex; align-items: center; gap: 12px; }
          .card-header .name { flex: 1; }
          .rows { display: flex; flex-direction: column; }
          .row {
            display: flex; align-items: center; gap: 12px;
            padding: 12px 16px; cursor: pointer; outline: none;
            border-bottom: 1px solid var(--divider-color);
          }
          .row:last-child { border-bottom: none; }
          .row:hover, .row:focus-visible { background: var(--secondary-background-color); }
          .highlight-active .row.active { background: rgb(from var(--state-active-color) r g b / 0.12); }
          .entity-icon { --mdc-icon-size: 22px; color: var(--secondary-text-color); }
          .highlight-active .row.active .entity-icon { color: var(--state-active-color); }
          .name { flex: 1; font-size: 14px; color: var(--primary-text-color); }
          .highlight-active .row.active .name { font-weight: 500; }
          .row-switch { pointer-events: none; }
          .status {
            padding: 16px; color: var(--secondary-text-color); font-style: italic;
          }
          .status code {
            font-style: normal;
            background: var(--code-editor-background-color, rgba(0,0,0,0.05));
            padding: 1px 4px; border-radius: 3px;
          }
          /* --- Master toggle (tri-state custom control) --- */
          .master-toggle {
            display: inline-flex; align-items: center; cursor: pointer;
            outline: none; padding: 4px; border-radius: 999px;
          }
          .master-toggle:focus-visible { background: var(--secondary-background-color); }
          .master-track {
            display: inline-block; width: 32px; height: 18px; border-radius: 999px;
            background: var(--switch-unchecked-track-color, #757575);
            position: relative; transition: background 0.15s;
          }
          .master-thumb {
            position: absolute; top: 2px; left: 2px;
            width: 14px; height: 14px; border-radius: 50%;
            background: var(--switch-unchecked-button-color, #fff);
            transition: left 0.15s, background 0.15s;
          }
          .master-toggle[aria-checked="true"] .master-track {
            background: var(--switch-checked-track-color, var(--state-active-color, #03a9f4));
          }
          .master-toggle[aria-checked="true"] .master-thumb {
            left: 16px;
            background: var(--switch-checked-button-color, #fff);
          }
          .master-toggle[aria-checked="mixed"] .master-track {
            background: var(--switch-unchecked-track-color, #757575);
          }
          /* Indeterminate dash: 14×4px centered in the 32×18px track.
             left = (32-14)/2 = 9px; top = (18-4)/2 = 7px. */
          .master-toggle[aria-checked="mixed"] .master-thumb {
            left: 9px; top: 7px;
            width: 14px; height: 4px; border-radius: 2px;
            background: var(--warning-color, #ffa726);
          }
        </style>
      </ha-card>
    `;
    const rowsContainer = this.shadowRoot.querySelector(".rows");
    rowsContainer.addEventListener("click", (e) => this._onRowClick(e));
    rowsContainer.addEventListener("keydown", (e) => this._onRowKeydown(e));
    const masterToggle = this.shadowRoot.querySelector(".master-toggle");
    if (masterToggle) {
      masterToggle.addEventListener("click", (e) => this._onMasterClick(e));
      masterToggle.addEventListener("keydown", (e) => this._onMasterKeydown(e));
    }
    this._renderedShell = true;
  }

  _onRowClick(e) {
    const row = e.target.closest(".row");
    if (!row) return;
    this._toggle(row.dataset.entity);
  }

  _onRowKeydown(e) {
    const row = e.target.closest(".row");
    if (!row) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      this._toggle(row.dataset.entity);
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const rows = Array.from(this.shadowRoot.querySelectorAll(".row"));
      const idx = rows.indexOf(row);
      const next =
        e.key === "ArrowDown"
          ? rows[(idx + 1) % rows.length]
          : rows[(idx - 1 + rows.length) % rows.length];
      next.focus();
    }
  }

  _onMasterClick(e) {
    e.preventDefault();
    this._toggleAll();
  }

  _onMasterKeydown(e) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      this._toggleAll();
    }
  }

  _toggleAll() {
    if (!this._hass || !this._config?.group) return;
    const master = this.shadowRoot.querySelector(".master-toggle");
    if (!master) return;
    const aria = master.getAttribute("aria-checked");
    // mixed or on → turn the group off; off → turn it on.
    const action = aria === "false" ? "turn_on" : "turn_off";
    this._hass.callService("homeassistant", action, {
      entity_id: this._config.group,
    });
  }

  // Toggle the entity's state. If the group entity enforces radio semantics
  // (e.g. a radio-mode smart group), it observes the resulting state change
  // and reconciles the rest. The card just calls turn_on / turn_off.
  _toggle(entityId) {
    if (!this._hass || !entityId) return;
    const state = this._hass.states[entityId]?.state;
    const action = state === "on" ? "turn_off" : "turn_on";
    this._hass.callService("homeassistant", action, { entity_id: entityId });
  }

  // Template rendering — opens one render_template subscription per
  // member entity if name_template is set. The subscriptions are
  // re-built whenever setConfig changes the template or the member
  // set changes. Results land in this._renderedNames keyed by entity_id.

  async _refreshNameSubscriptions(memberIds) {
    const cfg = this._config;
    if (!this._hass || !cfg) return;

    // Tear down existing subs.
    if (this._nameUnsubs) {
      for (const unsub of this._nameUnsubs) {
        try {
          await unsub();
        } catch {
          // Already disconnected — ignore.
        }
      }
    }
    this._nameUnsubs = [];
    this._renderedNames = {};

    if (!cfg.name_template) return;

    for (const entityId of memberIds) {
      try {
        const unsub = await this._hass.connection.subscribeMessage(
          (msg) => {
            this._renderedNames[entityId] = msg.result;
            this._render();
          },
          {
            type: "render_template",
            template: cfg.name_template,
            variables: { config: { entity: entityId } },
          }
        );
        this._nameUnsubs.push(unsub);
      } catch (err) {
        console.warn("render_template subscribe failed for", entityId, err);
      }
    }
  }

  disconnectedCallback() {
    if (this._nameUnsubs) {
      for (const unsub of this._nameUnsubs) {
        try {
          unsub();
        } catch {
          // ignore
        }
      }
      this._nameUnsubs = [];
    }
  }
}

if (!customElements.get("switch-group-card")) {
  customElements.define("switch-group-card", SwitchGroupCard);
}

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "switch-group-card")) {
  window.customCards.push({
    type: "switch-group-card",
    name: "Switch Group",
    description: "Vertical list of a group entity's members with a tri-state master toggle.",
  });
}

// --- Visual editor ---

const EDITOR_SCHEMA = [
  {
    name: "group",
    required: true,
    selector: { entity: { domain: ["switch", "group", "light", "fan"] } },
  },
  { name: "title", selector: { text: {} } },
  { name: "name_template", selector: { template: {} } },
  { name: "exclude", selector: { entity: { multiple: true } } },
  { name: "show_master_toggle", default: false, selector: { boolean: {} } },
  { name: "highlight_active", default: false, selector: { boolean: {} } },
  {
    name: "sort",
    default: "friendly_name",
    selector: {
      select: {
        options: [
          { value: "friendly_name", label: "By friendly name" },
          { value: "entity_id", label: "By entity ID" },
          { value: "none", label: "No sort (insertion order)" },
        ],
      },
    },
  },
];

class SwitchGroupCardEditor extends HTMLElement {
  constructor() {
    super();
    this._hass = null;
    this._config = null;
  }

  setConfig(config) {
    this._config = config || {};
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  _render() {
    if (!this._hass || !this._config) return;

    if (!this._form) {
      this._form = document.createElement("ha-form");
      this._form.addEventListener("value-changed", (e) => this._onValueChanged(e));
      this.appendChild(this._form);
    }
    this._form.hass = this._hass;
    this._form.schema = EDITOR_SCHEMA;
    this._form.data = this._config;
    this._form.computeLabel = (s) =>
      ({
        group: "Group entity",
        title: "Card title (optional)",
        name_template: "Name template (optional)",
        exclude: "Exclude entities (optional)",
        show_master_toggle: "Show master toggle in header",
        highlight_active: "Highlight rows that are on",
        sort: "Sort order",
      })[s.name] || s.name;

    const mode = this._hass.states[this._config.group]?.attributes?.mode;
    const radioMode = mode === "at_most_one_on" || mode === "exactly_one_on";
    if (radioMode && this._config.show_master_toggle) {
      if (!this._warning) {
        this._warning = document.createElement("div");
        Object.assign(this._warning.style, {
          borderLeft: "3px solid var(--warning-color, #ffa500)",
          padding: "8px 12px",
          marginBottom: "12px",
          background: "var(--secondary-background-color)",
          borderRadius: "4px",
          fontSize: "0.9em",
        });
        this.insertBefore(this._warning, this._form);
      }
      // textContent building — group id and mode are dynamic strings.
      this._warning.textContent = "";
      const strong = document.createElement("strong");
      strong.textContent = this._config.group;
      this._warning.append(
        "“",
        strong,
        `” is a radio-mode group (${mode}) — the master toggle delegates to ` +
          "the group, so “on” activates the preferred member instead of " +
          "turning everything on."
      );
      this._warning.style.display = "";
    } else if (this._warning) {
      this._warning.style.display = "none";
    }
  }

  _onValueChanged(ev) {
    const newConfig = { ...this._config, ...ev.detail.value };
    this.dispatchEvent(
      new CustomEvent("config-changed", {
        detail: { config: newConfig },
        bubbles: true,
        composed: true,
      })
    );
  }
}

if (!customElements.get("switch-group-card-editor")) {
  customElements.define("switch-group-card-editor", SwitchGroupCardEditor);
}
