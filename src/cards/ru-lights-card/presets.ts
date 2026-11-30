/**
 * Color presets — pure catalog + view-model, no DOM, no services.
 *
 * Two kinds, both modeled on what Philips Hue ships by default:
 * - white recipes: a color temperature + brightness (the Hue app's "light
 *   recipes"), applied with light.turn_on — any color_temp light can use them;
 * - scenes: Hue's gradient scenes. A gradient light gets them through the
 *   `select.<light>_gradient_scene` entity Zigbee2MQTT exposes
 *   (select.select_option). A preset group of plain color lights gets them
 *   painted from the scene's palette instead — member i takes color i, wrapping
 *   round — the way the Hue app spreads a scene over non-gradient lights.
 */

import type {
  HomeAssistant,
  LightConfig,
  LightPresetsConfig,
  PresetGroupConfig,
} from "../../types";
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
  /** The scene's Hue palette, approximated. A gradient light shows it as a
   * smooth gradient; a preset group paints one color per member. */
  palette: string[];
}

/** Hue gradient scenes, keyed by the Zigbee2MQTT option id. A gradient light
 * can still use a scene missing here — it gets a title-cased name, a palette
 * icon and the fallback swatch; a preset group can't (it has no palette). */
export const GRADIENT_SCENES: Record<string, GradientSceneInfo> = {
  honolulu: { name: "Honolulu", icon: "mdi:palm-tree", palette: ["#ffcf5c", "#ff7a45", "#ff4f8b"] },
  savanna_sunset: { name: "Savanna", icon: "mdi:weather-sunset-down", palette: ["#ffd166", "#f77f00", "#c2410c"] },
  tropical_twilight: { name: "Twilight", icon: "mdi:island", palette: ["#ff8fa3", "#a855f7", "#3b82f6"] },
  tokyo: { name: "Tokyo", icon: "mdi:city-variant", palette: ["#ff3d81", "#7c3aed", "#22d3ee"] },
  galaxy: { name: "Galaxy", icon: "mdi:star-shooting", palette: ["#1e1b4b", "#7c3aed", "#ec4899"] },
  blue_lagoon: { name: "Lagoon", icon: "mdi:waves", palette: ["#a5f3fc", "#22d3ee", "#2563eb"] },
  autumn_gold: { name: "Autumn", icon: "mdi:leaf-maple", palette: ["#fde68a", "#f59e0b", "#b45309"] },
  nebula: { name: "Nebula", icon: "mdi:creation", palette: ["#312e81", "#c026d3", "#fb7185"] },
};

export const FALLBACK_SWATCH = "linear-gradient(135deg,#ffd37a,#ffa723,#ff5a3d)";

/** Kelvin tolerance when matching a light's color temperature to a recipe. */
const KELVIN_TOLERANCE = 150;
/** Hue-angle tolerance when matching a light's color to a palette color —
 * Hue bulbs land a little off the requested color (gamut, xy rounding). */
const HUE_TOLERANCE = 25;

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

export interface SceneDisplay {
  name: string;
  icon: string;
  /** CSS background for the swatch circle. */
  swatch: string;
  /** null for a scene missing from the catalog. */
  palette: string[] | null;
}

export function gradientSceneInfo(id: string): SceneDisplay {
  const known = GRADIENT_SCENES[id];
  if (known) {
    return {
      name: known.name,
      icon: known.icon,
      swatch: `linear-gradient(135deg,${known.palette.join(",")})`,
      palette: known.palette,
    };
  }
  return {
    name: id
      .split(/[_\s]+/)
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" "),
    icon: "mdi:palette",
    swatch: FALLBACK_SWATCH,
    palette: null,
  };
}

/** A split swatch, one equal slice per palette color — a group scene paints
 * separate lights, unlike a gradient light's smooth blend. */
export function paletteSwatch(palette: string[]): string {
  const step = 360 / palette.length;
  return `conic-gradient(${palette
    .map((color, i) => `${color} ${i * step}deg ${(i + 1) * step}deg`)
    .join(",")})`;
}

/** `#rrggbb` → [r, g, b]. */
export function hexToRgb(hex: string): [number, number, number] {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** The color a group scene gives the member at `index`. */
export function paletteColorFor(palette: string[], index: number): string {
  return palette[index % palette.length];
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
  /** The active tile, if any — drives the status line. */
  active: PresetTile | null;
}

function recipesFor(presets: Pick<LightPresetsConfig, "white">): WhiteRecipe[] {
  const ids =
    presets.white === false
      ? []
      : Array.isArray(presets.white)
        ? presets.white
        : WHITE_RECIPES.map((recipe) => recipe.id);
  return ids
    .map((id) => WHITE_RECIPES.find((recipe) => recipe.id === id))
    .filter((recipe): recipe is WhiteRecipe => recipe !== undefined);
}

function inColorTemp(light: LightView): boolean {
  return (
    light.on && light.colorMode === "color_temp" && light.colorTempKelvin !== null
  );
}

/** The recipe a light currently shows, or null. Recipes sharing a color
 * temperature (Relax/Rest) are told apart by the closest brightness. */
function matchWhite(recipes: WhiteRecipe[], light: LightView): string | null {
  if (!inColorTemp(light)) return null;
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
  return matches[0]?.id ?? null;
}

function whiteTiles(recipes: WhiteRecipe[], active: string | null): PresetTile[] {
  return recipes.map((recipe) => ({
    id: recipe.id,
    kind: "white",
    name: recipe.name,
    icon: recipe.icon,
    swatch: recipe.tint,
    meta: `${recipe.kelvin} K`,
    active: recipe.id === active,
  }));
}

/** The light's presets with the currently matching one marked active.
 *
 * A white recipe is active while the light is on in color_temp mode within
 * KELVIN_TOLERANCE of it. A gradient scene is active while the light is on,
 * not in color_temp mode, and the select reports it — the select keeps its
 * last option after a white recipe, so the color mode decides which kind
 * wins. */
export function buildLightPresets(
  hass: HomeAssistant,
  config: LightConfig,
  light: LightView
): LightPresetsView {
  const presets = config.presets ?? {};
  const recipes = recipesFor(presets);
  const whites = whiteTiles(recipes, matchWhite(recipes, light));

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
    light.on && !inColorTemp(light) ? (select?.state ?? null) : null;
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

function hueOf([r, g, b]: number[]): { hue: number; sat: number } {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const sat = max === 0 ? 0 : delta / max;
  if (delta === 0) return { hue: 0, sat };
  let hue: number;
  if (max === r) hue = ((g - b) / delta) % 6;
  else if (max === g) hue = (b - r) / delta + 2;
  else hue = (r - g) / delta + 4;
  return { hue: (hue * 60 + 360) % 360, sat };
}

/** A light shows a palette color when its hue is within HUE_TOLERANCE — the
 * brightness is the user's, so only hue counts (and a gray light matches
 * nothing). */
function showsColor(light: LightView, hex: string): boolean {
  if (!light.rgbColor || light.colorMode === "color_temp") return false;
  const want = hueOf(hexToRgb(hex));
  const have = hueOf(light.rgbColor);
  if (have.sat < 0.1) return false;
  const diff = Math.abs(want.hue - have.hue);
  return Math.min(diff, 360 - diff) <= HUE_TOLERANCE;
}

/** A preset group's presets — one set for all its members (in config order).
 *
 * A white recipe is active while every lit member shows it; a scene while
 * every lit member shows its palette color. Off or unavailable members don't
 * count, but at least one member must be lit. */
export function buildGroupPresets(
  group: PresetGroupConfig,
  members: LightView[]
): LightPresetsView {
  const presets = group.presets ?? {};
  const recipes = recipesFor(presets);
  const lit = members
    .map((light, index) => ({ light, index }))
    .filter(({ light }) => light.available && light.on);

  let activeWhite: string | null = null;
  if (lit.length) {
    const ids = lit.map(({ light }) => matchWhite(recipes, light));
    if (ids[0] && ids.every((id) => id === ids[0])) activeWhite = ids[0];
  }

  const scenes: PresetTile[] = (presets.scenes ?? []).flatMap((id) => {
    const info = gradientSceneInfo(id);
    if (!info.palette) return [];
    const palette = info.palette;
    return [
      {
        id,
        kind: "scene" as const,
        name: info.name,
        icon: info.icon,
        swatch: paletteSwatch(palette),
        active:
          lit.length > 0 &&
          lit.every(({ light, index }) =>
            showsColor(light, paletteColorFor(palette, index))
          ),
      },
    ];
  });
  // Palettes overlap (Tokyo and Galaxy share a violet), so only the first
  // matching scene counts as active.
  const firstScene = scenes.findIndex((tile) => tile.active);
  scenes.forEach((tile, i) => (tile.active = i === firstScene));

  const whites = whiteTiles(recipes, activeWhite);
  return {
    whites,
    scenes,
    sceneEntity: null,
    active: [...whites, ...scenes].find((tile) => tile.active) ?? null,
  };
}
