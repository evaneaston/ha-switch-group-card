// Switch Group Card
// Renders entities carrying a configured label as a vertical list of toggle
// rows.

// eslint-disable-next-line no-unused-vars
const PLATFORM = "switch_group_card";

// Domains that homeassistant.turn_on / turn_off can dispatch to. The card
// filters labeled entities to this set — labelling, e.g., a sensor or person
// won't surface it here because the row's toggle would have nothing to do.
const SUPPORTED_DOMAINS = new Set(["switch", "input_boolean"]);

// --- Pure helpers (unit-tested in dev/tests/unit/switch_group_card) ---

// Default title from a label. snake_case → "Title Case".
// v1 is intentionally simple — no all-caps recognition (so qos_schedule
// becomes "Qos Schedule"). Users override `title` in config if they care.
export function humanizeLabel(label) {
  if (!label || typeof label !== "string") return "";
  return label
    .split("_")
    .filter((s) => s.length > 0)
    .map((s) => s[0].toUpperCase() + s.slice(1).toLowerCase())
    .join(" ");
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

// Extract the label strings from a radio_switch_group config_entries/get response.
// Each matching entry has title "Radio Switch Group: <label>". Returns a Set of
// label strings. Safe to call with null / undefined (returns empty Set).
export function extractRadioGroupLabels(entries) {
  const labels = new Set();
  const PREFIX = "Radio Switch Group: ";
  for (const entry of entries ?? []) {
    if (typeof entry.title === "string" && entry.title.startsWith(PREFIX)) {
      labels.add(entry.title.slice(PREFIX.length));
    }
  }
  return labels;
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
    return { type: "custom:switch-group-card", label: "" };
  }

  setConfig(config) {
    // Don't throw — HA passes partial configs during page reloads. Validate
    // softly and render an error-shaped card if the config is unusable.
    const cfg = config || {};
    this._config = {
      label: typeof cfg.label === "string" ? cfg.label : "",
      title: typeof cfg.title === "string" ? cfg.title : null,
      name_template: typeof cfg.name_template === "string" ? cfg.name_template : null,
      exclude: Array.isArray(cfg.exclude) ? cfg.exclude.slice() : [],
      sort: ["friendly_name", "entity_id", "none"].includes(cfg.sort) ? cfg.sort : "friendly_name",
      show_master_toggle: cfg.show_master_toggle === true,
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

    const members = this._resolveMembers();
    const rowsContainer = this.shadowRoot.querySelector(".rows");

    if (!members) {
      // hass not yet ready — leave the placeholder.
      rowsContainer.innerHTML = `<div class="status">Loading...</div>`;
      return;
    }

    if (members.length === 0) {
      rowsContainer.innerHTML = `<div class="status">No entities labeled <code>${this._config.label}</code></div>`;
      this._updateMasterVisibility(false);
      return;
    }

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
        // from the radio_switch_group integration, not from the card itself.
        const isOn = state.state === "on";
        const name = this._renderedNames?.[id] || state.attributes.friendly_name || id;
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
    if (!hass || !hass.entities || !hass.states) return null;
    if (!cfg.label) return [];

    const excluded = new Set(cfg.exclude);
    const matched = [];
    for (const [entityId, reg] of Object.entries(hass.entities)) {
      if (excluded.has(entityId)) continue;
      const labels = reg.labels || [];
      if (!labels.includes(cfg.label)) continue;
      if (!hass.states[entityId]) continue;
      // Match the supported domains. Label can be applied to anything (a
      // sensor, automation, person, etc.) but the row's toggle only makes
      // sense for entities that respond to turn_on / turn_off.
      const domain = entityId.split(".", 1)[0];
      if (!SUPPORTED_DOMAINS.has(domain)) continue;
      matched.push(entityId);
    }

    if (cfg.sort === "none") return matched;
    if (cfg.sort === "entity_id") return matched.sort();
    // default: friendly_name
    return matched.sort((a, b) => {
      const an = hass.states[a].attributes.friendly_name || a;
      const bn = hass.states[b].attributes.friendly_name || b;
      return an.localeCompare(bn);
    });
  }

  _renderShell() {
    const title = this._config.title || humanizeLabel(this._config.label) || "Switch Group";
    const masterMarkup = this._config.show_master_toggle
      ? `<span class="master-toggle" role="switch" tabindex="0" aria-checked="false">
           <span class="master-track"><span class="master-thumb"></span></span>
         </span>`
      : "";
    this.shadowRoot.innerHTML = `
      <ha-card>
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
          .row.active { background: rgb(from var(--state-active-color) r g b / 0.12); }
          .entity-icon { --mdc-icon-size: 22px; color: var(--secondary-text-color); }
          .row.active .entity-icon { color: var(--state-active-color); }
          .name { flex: 1; font-size: 14px; color: var(--primary-text-color); }
          .row.active .name { font-weight: 500; }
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
    if (!this._hass || !this._config) return;
    const master = this.shadowRoot.querySelector(".master-toggle");
    if (!master) return;
    const aria = master.getAttribute("aria-checked");
    // mixed or on → turn all off; off → turn all on.
    const action = aria === "false" ? "turn_on" : "turn_off";
    const members = this._resolveMembers() || [];
    for (const entityId of members) {
      this._hass.callService("homeassistant", action, { entity_id: entityId });
    }
  }

  // Toggle the entity's state. If the radio_switch_group integration enforces
  // radio semantics, it observes the resulting state change and reconciles the
  // rest. The card just calls turn_on / turn_off.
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
    description: "Vertical list of switches filtered by label.",
  });
}

// --- Visual editor ---

const EDITOR_SCHEMA = [
  { name: "label", required: true, selector: { label: {} } },
  { name: "title", selector: { text: {} } },
  { name: "name_template", selector: { template: {} } },
  { name: "exclude", selector: { entity: { multiple: true } } },
  { name: "show_master_toggle", default: false, selector: { boolean: {} } },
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
    this._radioConflict = false;
    this._lastQueriedLabel = null;
  }

  setConfig(config) {
    this._config = config || {};
    this._render();
  }

  set hass(hass) {
    const isFirst = this._hass === null;
    this._hass = hass;
    // Re-query on first hass set; label changes are caught in _render via
    // _lastQueriedLabel tracking.
    if (isFirst) {
      this._checkRadioConflict();
    }
    this._render();
  }

  async _checkRadioConflict() {
    if (!this._hass || !this._config?.label) {
      this._radioConflict = false;
      return;
    }
    const label = this._config.label;
    this._lastQueriedLabel = label;
    try {
      // HA 2026.4.x rejects `domain_list`; the param name is the singular
      // `domain` here. Empirically verified against this dev container.
      const entries = await this._hass.connection.sendMessagePromise({
        type: "config_entries/get",
        domain: "radio_switch_group",
      });
      // Re-check label hasn't changed while we awaited.
      if (this._config.label !== label) return;
      const radioLabels = extractRadioGroupLabels(entries);
      this._radioConflict = radioLabels.has(label);
    } catch {
      // If the WS query fails (e.g. integration not installed), assume no conflict.
      this._radioConflict = false;
    }
    this._render();
  }

  _render() {
    if (!this._hass || !this._config) return;

    // Re-query when the label changes.
    const currentLabel = this._config.label;
    if (currentLabel && currentLabel !== this._lastQueriedLabel) {
      this._checkRadioConflict();
      // _checkRadioConflict will call _render again once complete; continue
      // rendering now with the stale (safe) _radioConflict value.
    } else if (!currentLabel) {
      // Label cleared — reset conflict state without re-querying.
      this._radioConflict = false;
      this._lastQueriedLabel = null;
    }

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
        label: "Group label",
        title: "Card title (optional)",
        name_template: "Name template (optional)",
        exclude: "Exclude entities (optional)",
        show_master_toggle: "Show master toggle in header",
        sort: "Sort order",
      })[s.name] || s.name;

    // Warning: only shown when both conflict detected AND master toggle enabled.
    if (this._radioConflict && this._config.show_master_toggle) {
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
      // Use textContent to avoid injection — label is a user-controlled string.
      this._warning.textContent = "";
      const strong = document.createElement("strong");
      strong.textContent = currentLabel;
      this._warning.append(
        "A radio_switch_group integration manages the “",
        strong,
        "” label — enabling the master toggle here will fight its mutex."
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
