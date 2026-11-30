/**
 * ru-lights-card — lights view card: summary header, global on/off chips,
 * per-room tiles with a drag-to-dim brightness slider, a scenes panel, and a
 * drilldown overlay (bottom sheet on phones, centered dialog on wide screens)
 * with per-bulb dimmer bars, toggles, and light-strip effect chips — or, for
 * lights and preset groups configured with presets, Hue white recipe and
 * scene grids.
 *
 * YAML-only configuration; see README for the full schema.
 */

import { LitElement, html, nothing } from "lit";
import type { TemplateResult } from "lit";
import { styleMap } from "lit/directives/style-map.js";

import { navigate } from "../../navigate";
import type {
  HomeAssistant,
  LightConfig,
  LightRoomConfig,
  LightsCardConfig,
  PresetGroupConfig,
  SceneConfig,
} from "../../types";
import {
  activeScene,
  buildRoomEffects,
  buildRoomView,
  sceneName,
  summaryText,
  type LightView,
  type RoomView,
} from "./light-state";
import {
  buildGroupPresets,
  buildLightPresets,
  GRADIENT_SCENES,
  hasPresets,
  hexToRgb,
  paletteColorFor,
  WHITE_RECIPES,
  type LightPresetsView,
  type PresetTile,
} from "./presets";

/** One rendered preset set — a single light's or a preset group's. */
interface PresetSet {
  key: string;
  /** "Strip" / "Centris"; null when the room's only light needs no name. */
  title: string | null;
  /** Data attribute for the panels: the light entity or the group name. */
  attr: { light?: string; group?: string };
  view: LightPresetsView;
  /** The lights a tap targets — one light, or the group's members in order. */
  members: LightView[];
}
import { cardStyles } from "./styles";

const CARD_TYPE = "ru-lights-card";

export class RuLightsCard extends LitElement {
  static styles = cardStyles;

  static properties = {
    hass: { attribute: false },
    _config: { state: true },
    _detailRoom: { state: true },
    _paneRoom: { state: true },
    _drag: { state: true },
  };

  hass?: HomeAssistant;

  private _config?: LightsCardConfig;

  /** Index into config.rooms of the open drilldown, or null when closed. */
  private _detailRoom: number | null = null;

  /** Index into config.rooms shown in the wide layout's detail pane. Unlike
   * _detailRoom it never closes — the pane always shows a room. */
  private _paneRoom = 0;

  /** Live values (drag key → 0..100) of dims in progress. */
  private _drag: Record<string, number> = {};

  setConfig(config: LightsCardConfig): void {
    if (!config || !Array.isArray(config.rooms) || config.rooms.length === 0) {
      throw new Error(
        `${CARD_TYPE}: "rooms" is required and must be a non-empty list`
      );
    }
    for (const room of config.rooms) {
      if (!room.name) {
        throw new Error(`${CARD_TYPE}: every room needs a "name"`);
      }
      if (!Array.isArray(room.lights) || room.lights.length === 0) {
        throw new Error(
          `${CARD_TYPE}: room "${room.name}" needs a non-empty "lights" list`
        );
      }
      for (const light of room.lights) {
        if (
          !light.entity ||
          !(light.entity.startsWith("light.") || light.entity.startsWith("switch."))
        ) {
          throw new Error(
            `${CARD_TYPE}: room "${room.name}" has an invalid light entity ` +
              `"${light.entity ?? ""}" — expected a light.* or switch.* entity id`
          );
        }
        if (light.presets !== undefined) {
          if (!light.entity.startsWith("light.")) {
            throw new Error(
              `${CARD_TYPE}: "${light.entity}" is a switch — presets need a light.* entity`
            );
          }
          this._validatePresets(light);
        }
      }
      if (room.preset_groups !== undefined) this._validateGroups(room);
    }
    if (config.layout && !["full", "compact"].includes(config.layout)) {
      throw new Error(`${CARD_TYPE}: "layout" must be "full" or "compact"`);
    }
    if (
      config.navigation_path !== undefined &&
      !config.navigation_path.startsWith("/")
    ) {
      throw new Error(
        `${CARD_TYPE}: "navigation_path" must start with "/", e.g. /home-dashboard/lights`
      );
    }
    for (const scene of config.scenes ?? []) {
      if (!scene.entity || !scene.entity.startsWith("scene.")) {
        throw new Error(
          `${CARD_TYPE}: invalid scene entity "${scene.entity ?? ""}" — ` +
            `expected a scene.* entity id`
        );
      }
    }
    this._config = config;
    this._detailRoom = null;
    this._paneRoom = 0;
    this._drag = {};
  }

  private _validatePresets(light: LightConfig): void {
    const presets = light.presets;
    const where = `light "${light.entity}"`;
    if (!presets || typeof presets !== "object" || Array.isArray(presets)) {
      throw new Error(`${CARD_TYPE}: ${where} "presets" must be a mapping`);
    }
    const { white, gradient_scene_entity, gradient_scenes } = presets;
    this._validateWhite(where, white);
    if (
      gradient_scene_entity !== undefined &&
      !gradient_scene_entity.startsWith("select.")
    ) {
      throw new Error(
        `${CARD_TYPE}: ${where} presets.gradient_scene_entity must be a select.* entity id`
      );
    }
    if (
      gradient_scenes !== undefined &&
      (!Array.isArray(gradient_scenes) ||
        gradient_scenes.some((id) => typeof id !== "string" || !id))
    ) {
      throw new Error(
        `${CARD_TYPE}: ${where} presets.gradient_scenes must be a list of scene ids`
      );
    }
  }

  private _validateWhite(where: string, white: unknown): void {
    if (white === undefined || typeof white === "boolean") return;
    if (!Array.isArray(white)) {
      throw new Error(
        `${CARD_TYPE}: ${where} presets.white must be true, false or a list of recipe ids`
      );
    }
    for (const id of white) {
      if (!WHITE_RECIPES.some((recipe) => recipe.id === id)) {
        throw new Error(
          `${CARD_TYPE}: ${where} unknown white recipe "${id}" — expected one of ` +
            WHITE_RECIPES.map((recipe) => recipe.id).join(", ")
        );
      }
    }
  }

  private _validateGroups(room: LightRoomConfig): void {
    const groups = room.preset_groups;
    if (!Array.isArray(groups)) {
      throw new Error(
        `${CARD_TYPE}: room "${room.name}" "preset_groups" must be a list`
      );
    }
    const roomLights = new Set(room.lights.map((light) => light.entity));
    const grouped = new Set<string>();
    for (const group of groups) {
      if (!group || typeof group !== "object" || !group.name) {
        throw new Error(
          `${CARD_TYPE}: room "${room.name}" — every preset group needs a "name"`
        );
      }
      const where = `preset group "${group.name}"`;
      if (!Array.isArray(group.lights) || group.lights.length === 0) {
        throw new Error(`${CARD_TYPE}: ${where} needs a non-empty "lights" list`);
      }
      for (const entity of group.lights) {
        if (!entity.startsWith("light.")) {
          throw new Error(
            `${CARD_TYPE}: ${where} lists "${entity}" — preset groups need light.* entities`
          );
        }
        if (!roomLights.has(entity)) {
          throw new Error(
            `${CARD_TYPE}: ${where} lists "${entity}", which is not a light of room "${room.name}"`
          );
        }
        if (grouped.has(entity)) {
          throw new Error(
            `${CARD_TYPE}: "${entity}" is in more than one preset group`
          );
        }
        grouped.add(entity);
      }
      const presets = group.presets ?? {};
      if (typeof presets !== "object" || Array.isArray(presets)) {
        throw new Error(`${CARD_TYPE}: ${where} "presets" must be a mapping`);
      }
      this._validateWhite(where, presets.white);
      if (presets.scenes !== undefined) {
        if (!Array.isArray(presets.scenes)) {
          throw new Error(
            `${CARD_TYPE}: ${where} presets.scenes must be a list of scene ids`
          );
        }
        for (const id of presets.scenes) {
          if (!GRADIENT_SCENES[id]) {
            throw new Error(
              `${CARD_TYPE}: ${where} unknown scene "${id}" — expected one of ` +
                Object.keys(GRADIENT_SCENES).join(", ")
            );
          }
        }
      }
    }
    for (const light of room.lights) {
      if (grouped.has(light.entity) && light.presets !== undefined) {
        throw new Error(
          `${CARD_TYPE}: light "${light.entity}" has its own presets and is in a preset group — pick one`
        );
      }
    }
  }

  /** Sections views: fill the section — the card adapts to the width it is
   * given (container queries), so a partial default would only squeeze it. A
   * dashboard's own grid_options on the card still win. */
  getGridOptions(): { columns: "full" } {
    return { columns: "full" };
  }

  getCardSize(): number {
    return (
      3 +
      Math.ceil((this._config?.rooms.length ?? 0) / 2) * 2 +
      (this._config?.scenes?.length ? 2 : 0)
    );
  }

  static getStubConfig(hass?: HomeAssistant): Record<string, unknown> {
    const lights = hass
      ? Object.keys(hass.states)
          .filter((entity) => entity.startsWith("light."))
          .slice(0, 2)
      : [];
    return {
      title: "Lights",
      rooms: [
        {
          name: "Living room",
          lights: (lights.length ? lights : ["light.example"]).map(
            (entity) => ({ entity })
          ),
        },
      ],
    };
  }

  // Reflect HA's dark mode as a host attribute so the dark palette is pure
  // CSS (:host([dark]) in styles.ts) and stays overridable per property.
  protected willUpdate(): void {
    this.toggleAttribute("dark", this.hass?.themes?.darkMode ?? false);
  }

  render(): TemplateResult | typeof nothing {
    if (!this._config || !this.hass) return nothing;

    const config = this._config;
    const rooms = config.rooms.map((room) => buildRoomView(this.hass!, room));
    if (config.layout === "compact") return this._renderCompact(rooms);
    const detail =
      this._detailRoom !== null ? rooms[this._detailRoom] : undefined;

    return html`
      <div class="card">
        <div class="header">
          <div class="title">${config.title ?? "Lights"}</div>
          <div class="summary">${summaryText(rooms)}</div>
        </div>

        <div class="chips">
          <button class="chip" @click=${() => this._allOn(rooms)}>
            <span class="chip-dot on"></span>All on
          </button>
          <button class="chip" @click=${() => this._allOff(rooms)}>
            <span class="chip-dot"></span>All off
          </button>
        </div>

        <!-- Narrow, .split is a plain column and the pane is hidden; wide
             (container query in styles.ts) it becomes list | pane and the
             drilldown overlay is hidden instead. Both always render, so the
             layout switch is pure CSS. -->
        <div class="split">
          <div class="list">
            <div class="rooms">
              ${rooms.map((room, index) => this._renderRoom(room, index))}
            </div>

            ${config.scenes?.length
              ? html`
                  <div class="panel">
                    <div class="panel-title">Scenes</div>
                    <div class="scene-grid">
                      ${config.scenes.map((scene) => this._renderScene(scene))}
                    </div>
                  </div>
                `
              : nothing}
          </div>
          ${this._renderPane(rooms[this._paneRoom] ?? rooms[0])}
        </div>
        ${detail ? this._renderDetail(detail) : nothing}
      </div>
    `;
  }

  /** Compact layout (Compact Cards mock): one panel of room chips — a tap
   * toggles the room — under a header that opens navigation_path. */
  private _renderCompact(rooms: RoomView[]): TemplateResult {
    const config = this._config!;
    const anyOn = rooms.some((room) => room.anyOn);
    const path = config.navigation_path;
    const heading = html`
      <div class="title">${config.title ?? "Lights"}</div>
      <div class="summary ${anyOn ? "on" : ""}">
        ${summaryText(rooms)}${path
          ? html`<span class="header-chevron">›</span>`
          : nothing}
      </div>
    `;

    return html`
      <div class="card compact">
        ${path
          ? html`<button class="header link" @click=${() => navigate(path)}>
              ${heading}
            </button>`
          : html`<div class="header">${heading}</div>`}
        <div class="panel room-chips">
          ${rooms.map((room) => {
            const unavailable = room.active.length === 0;
            const pct = room.anyOn ? room.avgBrightness : 0;
            return html`
              <button
                class="room-chip ${room.anyOn ? "on" : ""}"
                ?disabled=${unavailable}
                @click=${() => this._toggleRoom(room)}
              >
                <span class="chip-dot ${room.anyOn ? "on" : ""}"></span>
                ${room.config.name}${pct ? ` ${pct}%` : ""}
              </button>
            `;
          })}
        </div>
      </div>
    `;
  }

  /** Tapping a room opens the drilldown (narrow) and fills the pane (wide). */
  private _selectRoom(index: number): void {
    this._detailRoom = index;
    this._paneRoom = index;
  }

  private _renderRoom(room: RoomView, index: number): TemplateResult {
    const unavailable = room.active.length === 0;
    // Only the wide layout draws the selection (styles.ts).
    const selected = index === this._paneRoom ? "selected" : "";
    const key = `room:${index}`;
    const fill =
      this._drag[key] ?? (room.anyOn ? room.avgBrightness || 100 : 0);

    return html`
      <div class="room ${unavailable ? "unavailable" : ""} ${selected}">
        <div class="room-row" @click=${() => this._selectRoom(index)}>
          <button
            class="dot-circle ${room.anyOn ? "" : "off"}"
            ?disabled=${unavailable}
            @click=${(e: Event) => {
              e.stopPropagation();
              this._toggleRoom(room);
            }}
          >
            <div class="dot"></div>
          </button>
          <div class="room-text">
            <div class="room-name">${room.config.name}</div>
            <div class="room-status ${room.anyOn ? "on" : ""}">
              ${room.statusText}
            </div>
          </div>
          <div class="chevron">›</div>
        </div>
        <div
          class="slider"
          @pointerdown=${(e: PointerEvent) =>
            unavailable || this._dragStart(e, key, true)}
          @pointermove=${(e: PointerEvent) => this._dragMove(e, key, true)}
          @pointerup=${() => {
            const pct = this._dragEnd(key);
            if (pct !== undefined) this._setRoom(room, pct);
          }}
          @pointercancel=${() => this._dragCancel(key)}
        >
          <div class="slider-fill" style="width: ${fill}%"></div>
        </div>
      </div>
    `;
  }

  private _renderScene(scene: SceneConfig): TemplateResult {
    const active = activeScene(this.hass!, this._config!.scenes!);
    return html`
      <button
        class="scene ${active === scene.entity ? "active" : ""}"
        @click=${() => this._applyScene(scene)}
      >
        <div
          class="scene-swatch"
          style=${styleMap(scene.gradient ? { background: scene.gradient } : {})}
        ></div>
        <div class="scene-name">${sceneName(this.hass!, scene)}</div>
      </button>
    `;
  }

  private _renderDetail(room: RoomView): TemplateResult {
    return html`
      <div
        class="scrim"
        @click=${this._closeDetail}
        @wheel=${this._trapScroll}
        @touchmove=${this._trapScroll}
      >
        <div class="sheet" @click=${(e: Event) => e.stopPropagation()}>
          ${this._renderDetailHeader(room, true)}
          <div class="sheet-body">${this._renderDetailBody(room)}</div>
          ${this._renderDetailActions(room)}
        </div>
      </div>
    `;
  }

  /** The scrim covers the page, but wheel and touch scrolling still chain
   * through it to the dashboard behind. Swallow every scroll gesture unless
   * it lands in a sheet body that actually has something to scroll — and
   * there overscroll-behavior keeps the end of the list from chaining. */
  private _trapScroll = (event: Event): void => {
    const body = event
      .composedPath()
      .find(
        (el): el is HTMLElement =>
          el instanceof HTMLElement && el.classList.contains("sheet-body")
      );
    if (body && body.scrollHeight > body.clientHeight) return;
    if (event.cancelable) event.preventDefault();
  };

  /** The wide layout's inline drilldown: the sheet's content, no close. */
  private _renderPane(room: RoomView): TemplateResult {
    return html`
      <div class="pane">
        ${this._renderDetailHeader(room, false)}
        ${this._renderDetailBody(room)} ${this._renderDetailActions(room)}
      </div>
    `;
  }

  /** The room's preset sets: its preset groups first, then each light with
   * its own presets. */
  private _presetSets(room: RoomView): PresetSet[] {
    const byEntity = new Map(room.lights.map((light) => [light.entity, light]));
    const groups = (room.config.preset_groups ?? []).map(
      (group: PresetGroupConfig): PresetSet => {
        const members = group.lights
          .map((entity) => byEntity.get(entity))
          .filter((light): light is LightView => light !== undefined);
        return {
          key: `group:${group.name}`,
          title: group.name,
          attr: { group: group.name },
          view: buildGroupPresets(group, members),
          members,
        };
      }
    );
    const named = room.lights.length > 1;
    const lights = room.lights
      .filter((light) => hasPresets(light.config))
      .map(
        (light): PresetSet => ({
          key: light.entity,
          title: named ? light.name : null,
          attr: { light: light.entity },
          view: buildLightPresets(this.hass!, light.config, light),
          members: [light],
        })
      );
    return [...groups, ...lights];
  }

  /** Each preset set gets its White and Scenes grids right in the room view,
   * in place of the effect chips. A room with several lights names the light
   * (or the group) in each panel title. */
  private _renderPresets(sets: PresetSet[]): TemplateResult {
    return html`${sets.map((set) => {
      const title = (kind: string) =>
        set.title ? `${set.title} · ${kind}` : kind;
      const panel = (kind: "White" | "Scenes", tiles: PresetTile[]) =>
        tiles.length
          ? html`
              <div
                class="panel presets"
                data-light=${set.attr.light ?? nothing}
                data-group=${set.attr.group ?? nothing}
              >
                <div class="panel-title">${title(kind)}</div>
                <div class="preset-grid ${kind === "White" ? "white" : "scenes"}">
                  ${tiles.map((tile) => this._renderPresetTile(set, tile))}
                </div>
              </div>
            `
          : nothing;
      return html`${panel("White", set.view.whites)}${panel("Scenes", set.view.scenes)}`;
    })}`;
  }

  private _renderPresetTile(set: PresetSet, tile: PresetTile): TemplateResult {
    return html`
      <button
        class="preset ${tile.kind} ${tile.active ? "active" : ""}"
        data-preset=${tile.id}
        ?disabled=${!set.members.some((light) => light.available)}
        @click=${() => this._applyPreset(set, tile)}
      >
        <div class="preset-swatch" style=${styleMap({ background: tile.swatch })}>
          <ha-icon .icon=${tile.icon}></ha-icon>
        </div>
        <div class="preset-name">${tile.name}</div>
        ${tile.meta ? html`<div class="preset-meta">${tile.meta}</div>` : nothing}
      </button>
    `;
  }

  private _renderDetailHeader(
    room: RoomView,
    closable: boolean
  ): TemplateResult {
    return html`
      <div class="sheet-header">
        <div class="dot-circle large ${room.anyOn ? "" : "off"}">
          <div class="dot"></div>
        </div>
        <div class="sheet-title">
          <div class="sheet-name">${room.config.name}</div>
          <div class="room-status ${room.anyOn ? "on" : ""}">
            ${room.statusText}
          </div>
        </div>
        ${closable
          ? html`<button class="close" @click=${this._closeDetail}>✕</button>`
          : nothing}
      </div>
    `;
  }

  private _renderDetailBody(room: RoomView): TemplateResult {
    const sets = this._presetSets(room);
    // A light's status names the active preset of its set ("Read · 100%").
    const activeName = new Map<string, string>();
    for (const set of sets) {
      if (!set.view.active) continue;
      for (const light of set.members) {
        activeName.set(light.entity, set.view.active.name);
      }
    }
    return html`
      <div class="panel bulbs">
        ${room.lights.map((light) =>
          this._renderBulb(light, activeName.get(light.entity))
        )}
      </div>
      ${sets.length ? this._renderPresets(sets) : this._renderEffects(room)}
    `;
  }

  private _renderDetailActions(room: RoomView): TemplateResult {
    const unavailable = room.active.length === 0;
    return html`
      <div class="sheet-actions">
        <button
          ?disabled=${unavailable}
          @click=${() => this._callLights(room, "turn_on")}
        >
          <span class="chip-dot on"></span>All on
        </button>
        <button
          ?disabled=${unavailable}
          @click=${() => this._callLights(room, "turn_off")}
        >
          <span class="chip-dot"></span>All off
        </button>
      </div>
    `;
  }

  private _renderBulb(light: LightView, preset?: string): TemplateResult {
    const dragging = this._drag[light.entity] !== undefined;
    const fill =
      this._drag[light.entity] ??
      (light.on ? (light.brightnessPct ?? 100) : 0);
    const status = dragging
      ? `${Math.round(fill)}%`
      : !light.available
        ? "Unavailable"
        : light.on
          ? light.brightnessPct !== null
            ? `${light.brightnessPct}%`
            : "On"
          : "Off";

    return html`
      <div class="bulb ${light.available ? "" : "unavailable"}">
        ${light.supportsBrightness
          ? html`
              <div
                class="bar"
                @pointerdown=${(e: PointerEvent) =>
                  light.available && this._dragStart(e, light.entity, false)}
                @pointermove=${(e: PointerEvent) =>
                  this._dragMove(e, light.entity, false)}
                @pointerup=${() => {
                  const pct = this._dragEnd(light.entity);
                  if (pct !== undefined) this._setLight(light, pct);
                }}
                @pointercancel=${() => this._dragCancel(light.entity)}
              >
                <div class="bar-fill" style="height: ${fill}%"></div>
              </div>
            `
          : nothing}
        <div class="bulb-name">${light.name}</div>
        <div class="bulb-status ${light.on ? "on" : ""}">
          ${preset && !dragging && light.on ? `${preset} · ${status}` : status}
        </div>
        <button
          class="toggle ${light.on ? "on" : ""}"
          ?disabled=${!light.available}
          @click=${() => this._toggleLight(light)}
        >
          <div class="knob"></div>
        </button>
      </div>
    `;
  }

  /** One effects panel for the whole room — a room of identical Hue bulbs
   * would otherwise stack the same list once per bulb. A chip sets the effect
   * on every light in the room that offers it. */
  private _renderEffects(room: RoomView): TemplateResult | typeof nothing {
    const view = buildRoomEffects(room);
    if (!view) return nothing;
    const preview = view.previewRgb
      ? `rgb(${view.previewRgb.slice(0, 3).join(",")})`
      : undefined;
    return html`
      <div class="panel effects">
        <div
          class="effect-preview ${view.anyOn ? "" : "off"}"
          style=${styleMap(view.anyOn && preview ? { background: preview } : {})}
        ></div>
        <div class="effect-chips">
          ${view.effects.map(
            (effect) => html`
              <button
                class="effect ${view.active.has(effect) ? "active" : ""}"
                @click=${() => this._setEffect(view.capable, effect)}
              >
                ${effect}
              </button>
            `
          )}
        </div>
      </div>
    `;
  }

  private _closeDetail = (): void => {
    this._detailRoom = null;
    this._drag = {};
  };

  private _onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape" && this._detailRoom !== null) {
      this._closeDetail();
    }
  };

  connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("keydown", this._onKeyDown);
  }

  disconnectedCallback(): void {
    window.removeEventListener("keydown", this._onKeyDown);
    super.disconnectedCallback();
  }

  // --- drag-to-dim -------------------------------------------------------------
  // The fill follows the pointer while dragging; the service call fires once
  // on release so the lights aren't flooded with brightness commands.

  private _dragStart(
    event: PointerEvent,
    key: string,
    horizontal: boolean
  ): void {
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this._updateDrag(event, key, horizontal);
  }

  private _dragMove(
    event: PointerEvent,
    key: string,
    horizontal: boolean
  ): void {
    if (this._drag[key] === undefined) return;
    this._updateDrag(event, key, horizontal);
  }

  private _updateDrag(
    event: PointerEvent,
    key: string,
    horizontal: boolean
  ): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const fraction = horizontal
      ? (event.clientX - rect.left) / rect.width
      : (rect.bottom - event.clientY) / rect.height;
    const pct = Math.min(100, Math.max(0, Math.round(fraction * 100)));
    this._drag = { ...this._drag, [key]: pct };
  }

  /** Clears the drag and returns its final value, or undefined if none ran. */
  private _dragEnd(key: string): number | undefined {
    const pct = this._drag[key];
    if (pct === undefined) return undefined;
    this._dragCancel(key);
    return pct;
  }

  private _dragCancel(key: string): void {
    const { [key]: _dropped, ...rest } = this._drag;
    this._drag = rest;
  }

  // --- service calls ----------------------------------------------------------

  /** light.* entities get one light.<service> call with the data; switch.*
   * entities (plugs driving a lamp) get a plain switch.<service> — they only
   * switch, so brightness and the like don't apply. */
  private _call(service: string, entities: string[], data?: Record<string, unknown>): void {
    const lights = entities.filter((entity) => !entity.startsWith("switch."));
    const switches = entities.filter((entity) => entity.startsWith("switch."));
    if (lights.length) {
      void this.hass?.callService("light", service, {
        entity_id: lights,
        ...data,
      });
    }
    if (switches.length) {
      void this.hass?.callService("switch", service, { entity_id: switches });
    }
  }

  private _toggleLight(light: LightView): void {
    this._call(light.on ? "turn_off" : "turn_on", [light.entity]);
  }

  private _setLight(light: LightView, pct: number): void {
    if (pct === 0) this._call("turn_off", [light.entity]);
    else this._call("turn_on", [light.entity], { brightness_pct: pct });
  }

  private _toggleRoom(room: RoomView): void {
    this._callLights(room, room.anyOn ? "turn_off" : "turn_on");
  }

  private _callLights(room: RoomView, service: string): void {
    this._call(
      service,
      room.active.map((light) => light.entity)
    );
  }

  /** Room slider release: dim the dimmable lights, switch the rest on/off. */
  private _setRoom(room: RoomView, pct: number): void {
    if (pct === 0) {
      this._callLights(room, "turn_off");
      return;
    }
    const dimmable = room.active.filter((light) => light.supportsBrightness);
    const onOff = room.active.filter((light) => !light.supportsBrightness);
    this._call(
      "turn_on",
      dimmable.map((light) => light.entity),
      { brightness_pct: pct }
    );
    this._call(
      "turn_on",
      onOff.map((light) => light.entity)
    );
  }

  private _allOn(rooms: RoomView[]): void {
    this._call(
      "turn_on",
      rooms.flatMap((room) => room.active.map((light) => light.entity))
    );
  }

  private _allOff(rooms: RoomView[]): void {
    this._call(
      "turn_off",
      rooms.flatMap((room) => room.active.map((light) => light.entity))
    );
  }

  /** Every light of the room offering the effect, in one call. */
  private _setEffect(lights: LightView[], effect: string): void {
    this._call(
      "turn_on",
      lights
        .filter((light) => light.effectList.includes(effect))
        .map((light) => light.entity),
      { effect }
    );
  }

  /** White recipe: color temperature + brightness in one turn_on for every
   * available member. Group scene: each member gets its palette color, one
   * turn_on per color. Gradient scene: the Zigbee2MQTT select — switched on
   * first if the light is off, so the scene lands on a lit strip. */
  private _applyPreset(set: PresetSet, tile: PresetTile): void {
    if (tile.kind === "white") {
      const recipe = WHITE_RECIPES.find((r) => r.id === tile.id);
      if (!recipe) return;
      this._call(
        "turn_on",
        set.members.filter((l) => l.available).map((l) => l.entity),
        {
          color_temp_kelvin: recipe.kelvin,
          brightness_pct: recipe.brightnessPct,
        }
      );
      return;
    }
    if (set.attr.group !== undefined) {
      const palette = GRADIENT_SCENES[tile.id]?.palette;
      if (!palette) return;
      const byColor = new Map<string, string[]>();
      set.members.forEach((light, index) => {
        if (!light.available) return;
        const color = paletteColorFor(palette, index);
        byColor.set(color, [...(byColor.get(color) ?? []), light.entity]);
      });
      for (const [color, entities] of byColor) {
        this._call("turn_on", entities, { rgb_color: hexToRgb(color) });
      }
      return;
    }
    const light = set.members[0];
    const sceneEntity = set.view.sceneEntity;
    if (!light || !sceneEntity) return;
    if (!light.on) this._call("turn_on", [light.entity]);
    void this.hass?.callService("select", "select_option", {
      entity_id: sceneEntity,
      option: tile.id,
    });
  }

  private _applyScene(scene: SceneConfig): void {
    void this.hass?.callService("scene", "turn_on", {
      entity_id: scene.entity,
    });
  }
}

// Guarded so loading the bundle twice (Lovelace resource + extra_module_url)
// doesn't throw on re-registration.
if (!customElements.get(CARD_TYPE)) {
  customElements.define(CARD_TYPE, RuLightsCard);
}

window.customCards = window.customCards ?? [];
if (!window.customCards.some((card) => card.type === CARD_TYPE)) {
  window.customCards.push({
    type: CARD_TYPE,
    name: "RU Lights Card",
    description:
      "Room-grouped light control with scenes, drag-to-dim sliders and a per-bulb drilldown",
    documentationURL: "https://github.com/ragedunicorn/hass-custom",
  });
}
