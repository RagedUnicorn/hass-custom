/**
 * Per-light color presets — pure catalog + view-model, no DOM, no services.
 *
 * Two kinds, both modeled on what Philips Hue ships by default:
 * - white recipes: a color temperature + brightness (the Hue app's "light
 *   recipes"), applied with light.turn_on — any color_temp light can use them;
 * - gradient scenes: Hue's gradient scenes, exposed by Zigbee2MQTT as the
 *   options of a `select.<light>_gradient_scene` entity and applied with
 *   select.select_option.
 */

import type { HomeAssistant, LightConfig } from "../../types";
import type { LightView } from "./light-state";

export interface WhiteRecipe {
  id: string;
  name: string;
  icon: string;
  kelvin: number;
  brightnessPct: number;
  /** Swatch tint approximating the color temperature. */
  tint: string;
}

/** The Hue app's default light recipes, in its order. */
export const WHITE_RECIPES: WhiteRecipe[] = [
  { id: "energize", name: "Energize", icon: "mdi:white-balance-sunny", kelvin: 6410, brightnessPct: 100, tint: "#DCE9FF" },
  { id: "concentrate", name: "Concentrate", icon: "mdi:head-lightbulb", kelvin: 4291, brightnessPct: 100, tint: "#F1F3FF" },
  { id: "read", name: "Read", icon: "mdi:book-open-variant", kelvin: 2890, brightnessPct: 100, tint: "#FFF0D6" },
  { id: "relax", name: "Relax", icon: "mdi:sofa", kelvin: 2237, brightnessPct: 56, tint: "#FFDDB0" },
  { id: "rest", name: "Rest", icon: "mdi:weather-sunset", kelvin: 2237, brightnessPct: 34, tint: "#FFD09A" },
  { id: "nightlight", name: "Nightlight", icon: "mdi:weather-night", kelvin: 2000, brightnessPct: 1, tint: "#FFBE7A" },
];

export interface GradientSceneInfo {
  name: string;
  icon: string;
  /** CSS gradient approximating the scene's Hue palette. */
  swatch: string;
}

/** Display info for Hue gradient scenes, keyed by the Zigbee2MQTT option id.
 * A scene missing here still works — it gets a title-cased name, a palette
 * icon and the fallback swatch. */
export const GRADIENT_SCENES: Record<string, GradientSceneInfo> = {
  honolulu: { name: "Honolulu", icon: "mdi:palm-tree", swatch: "linear-gradient(135deg,#ffcf5c,#ff7a45,#ff4f8b)" },
  savanna_sunset: { name: "Savanna", icon: "mdi:weather-sunset-down", swatch: "linear-gradient(135deg,#ffd166,#f77f00,#c2410c)" },
  tropical_twilight: { name: "Twilight", icon: "mdi:island", swatch: "linear-gradient(135deg,#ff8fa3,#a855f7,#3b82f6)" },
  tokyo: { name: "Tokyo", icon: "mdi:city-variant", swatch: "linear-gradient(135deg,#ff3d81,#7c3aed,#22d3ee)" },
  galaxy: { name: "Galaxy", icon: "mdi:star-shooting", swatch: "linear-gradient(135deg,#1e1b4b,#7c3aed,#ec4899)" },
  blue_lagoon: { name: "Lagoon", icon: "mdi:waves", swatch: "linear-gradient(135deg,#a5f3fc,#22d3ee,#2563eb)" },
  autumn_gold: { name: "Autumn", icon: "mdi:leaf-maple", swatch: "linear-gradient(135deg,#fde68a,#f59e0b,#b45309)" },
  nebula: { name: "Nebula", icon: "mdi:creation", swatch: "linear-gradient(135deg,#312e81,#c026d3,#fb7185)" },
};

export const FALLBACK_SWATCH = "linear-gradient(135deg,#ffd37a,#ffa723,#ff5a3d)";

/** Kelvin tolerance when matching a light's color temperature to a recipe. */
const KELVIN_TOLERANCE = 150;

export function hasPresets(config: LightConfig): boolean {
  return config.presets !== undefined;
}

/** `select.<light object id>_gradient_scene` unless the config names one. */
export function gradientSceneEntity(config: LightConfig): string {
  return (
    config.presets?.gradient_scene_entity ??
    `select.${config.entity.slice("light.".length)}_gradient_scene`
  );
}

export function gradientSceneInfo(id: string): GradientSceneInfo {
  return (
    GRADIENT_SCENES[id] ?? {
      name: id
        .split(/[_\s]+/)
        .filter(Boolean)
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(" "),
      icon: "mdi:palette",
      swatch: FALLBACK_SWATCH,
    }
  );
}

export interface PresetTile {
  id: string;
  kind: "white" | "scene";
  name: string;
  icon: string;
  /** CSS background for the swatch circle. */
  swatch: string;
  /** Secondary line (white recipes: the color temperature). */
  meta?: string;
  active: boolean;
}

export interface LightPresetsView {
  whites: PresetTile[];
  scenes: PresetTile[];
  /** The gradient select the scene tiles target, or null when it is absent. */
  sceneEntity: string | null;
  /** The active tile, if any — drives the pill and the preview bar. */
  active: PresetTile | null;
}

/** The light's presets with the currently matching one marked active.
 *
 * A white recipe is active while the light is on in color_temp mode within
 * KELVIN_TOLERANCE of it; recipes sharing a color temperature (Relax/Rest)
 * are told apart by the closest brightness. A gradient scene is active while
 * the light is on, not in color_temp mode, and the select reports it — the
 * select keeps its last option after a white recipe, so the color mode
 * decides which kind wins. */
export function buildLightPresets(
  hass: HomeAssistant,
  config: LightConfig,
  light: LightView
): LightPresetsView {
  const presets = config.presets ?? {};

  const whiteIds =
    presets.white === false
      ? []
      : Array.isArray(presets.white)
        ? presets.white
        : WHITE_RECIPES.map((recipe) => recipe.id);
  const recipes = whiteIds
    .map((id) => WHITE_RECIPES.find((recipe) => recipe.id === id))
    .filter((recipe): recipe is WhiteRecipe => recipe !== undefined);

  const inColorTemp =
    light.on && light.colorMode === "color_temp" && light.colorTempKelvin !== null;
  let activeWhite: string | null = null;
  if (inColorTemp) {
    const matches = recipes.filter(
      (recipe) =>
        Math.abs(recipe.kelvin - light.colorTempKelvin!) <= KELVIN_TOLERANCE
    );
    const brightness = light.brightnessPct ?? 100;
    matches.sort(
      (a, b) =>
        Math.abs(a.brightnessPct - brightness) -
        Math.abs(b.brightnessPct - brightness)
    );
    activeWhite = matches[0]?.id ?? null;
  }

  const whites: PresetTile[] = recipes.map((recipe) => ({
    id: recipe.id,
    kind: "white",
    name: recipe.name,
    icon: recipe.icon,
    swatch: recipe.tint,
    meta: `${recipe.kelvin} K`,
    active: recipe.id === activeWhite,
  }));

  // Scenes only render while the select exists and is usable; ids the select
  // doesn't offer are dropped instead of sending an invalid option.
  const sceneEntity = gradientSceneEntity(config);
  const select = hass.states[sceneEntity];
  const usable = select && select.state !== "unavailable";
  const options = Array.isArray(select?.attributes.options)
    ? (select.attributes.options as string[])
    : null;
  const sceneIds = usable
    ? (presets.gradient_scenes ?? []).filter(
        (id) => !options || options.includes(id)
      )
    : [];
  const activeScene =
    light.on && !inColorTemp && light.colorMode !== "color_temp"
      ? (select?.state ?? null)
      : null;
  const scenes: PresetTile[] = sceneIds.map((id) => {
    const info = gradientSceneInfo(id);
    return {
      id,
      kind: "scene",
      name: info.name,
      icon: info.icon,
      swatch: info.swatch,
      active: id === activeScene,
    };
  });

  return {
    whites,
    scenes,
    sceneEntity: usable ? sceneEntity : null,
    active: [...whites, ...scenes].find((tile) => tile.active) ?? null,
  };
}
