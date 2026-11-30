# `ru-lights-card`

A lights view card: summary header, global on/off chips, a two-column grid of
room tiles with a glowing on-state dot and a drag-to-dim brightness slider, an
optional scenes panel, and a tap-to-open drilldown with per-bulb dimmer bars
and toggles, and per-light color presets for lights that configure them.
The drilldown is a viewport-level overlay — a bottom sheet on
narrow screens, a centered dialog on wide ones (closes on scrim tap, ✕, or
Escape).

The [design mock](ru-lights-card.html) this card implements sits beside this
page (render it with `npm run dev` at
`http://localhost:5173/docs/ru-lights-card/ru-lights-card.html` — GitHub shows
only its source), and
[`examples/lights-dashboard.yaml`](../../examples/lights-dashboard.yaml) is a
ready-to-paste dashboard.

```yaml
type: custom:ru-lights-card
title: Lights
rooms:
  - name: Kitchen
    lights:
      - entity: light.hue_bulb_kitchen_1
        name: Bulb 1
      - entity: light.hue_bulb_kitchen_2
        name: Bulb 2
  - name: Living room
    lights:
      - entity: light.hue_lightstrip_livingroom
        name: Strip
        presets: # optional — see "Color presets" below
          gradient_scenes: [honolulu, savanna_sunset, tokyo, galaxy]
scenes: # optional — panel hidden when omitted
  - entity: scene.relax
    gradient: "linear-gradient(90deg,#ff9a4d,#ff5a3d)"
  - entity: scene.focus
    name: Focus                     # optional, defaults to friendly_name
    gradient: "linear-gradient(90deg,#dff3ff,#8fd0ff)"
```

## Options

| Option   | Type   | Default      | Description                                                    |
|----------|--------|--------------|----------------------------------------------------------------|
| `title`  | string | `Lights`     | Card title                                                     |
| `rooms`  | list   | **required** | Rooms, each with `name` and `lights`                           |
| `scenes` | list   | —            | Scene entities, each `entity` + optional `name` and `gradient` |
| `layout` | string | `full`       | `compact` for a one-panel summary (see below)                  |
| `navigation_path` | string | — | Compact layout: the header opens this path, e.g. `/home-dashboard/lights` |

Each light in `lights` takes `entity`, an optional `name`, and optional
`presets`. A room can also take `preset_groups` (see "Preset groups" below).

`entity` can also be a `switch.*` entity, for a smart plug that drives a lamp.
It behaves like a light that can't be dimmed: a toggle and no dimmer bar,
switched with `switch.turn_on` / `switch.turn_off`, and it counts in the
room's and the card's on-counts. Presets and preset groups need `light.*`
entities.

### Color presets

A light with `presets` gets two grids of presets right in the room's
drilldown, below the dimmer bars and in place of the effects panel: White
and Scenes, each preset with an icon. Its status line names the active
preset ("Read · 100%"). In a room with more than one light, the panel
titles carry the light's name ("Strip · White").

```yaml
- entity: light.hue_lightstrip_workshop_1
  name: Strip
  presets:
    white: true                     # default; false, or a list of recipe ids
    gradient_scenes: [honolulu, savanna_sunset, tropical_twilight, tokyo]
    # gradient_scene_entity: select.hue_lightstrip_workshop_1_gradient_scene
```

| Preset option           | Type         | Default                               | Description |
|-------------------------|--------------|---------------------------------------|-------------|
| `white`                 | bool \| list | `true`                                | Hue white recipes: `energize`, `concentrate`, `read`, `relax`, `rest`, `nightlight` |
| `gradient_scenes`       | list         | —                                     | Hue gradient scene ids, as offered by the light's gradient scene select |
| `gradient_scene_entity` | string       | `select.<light object id>_gradient_scene` | The select the scene tiles set |

- **White recipes** are the Hue app's default light recipes. Each one is a
  color temperature plus a brightness, for example Read is 2890 K at 100 %.
  It is sent as a single `light.turn_on` with `color_temp_kelvin` and
  `brightness_pct`, so it works on any light that supports color
  temperature. A recipe is highlighted while the light is in color-temperature
  mode within 150 K of it. Relax and Rest share 2237 K, so the closer
  brightness decides between them.
- **Gradient scenes** are Hue's gradient scenes (Honolulu, Tokyo, Galaxy, …).
  Zigbee2MQTT exposes them as the options of a gradient scene select on Hue
  gradient lights, and a tile calls `select.select_option` on that select.
  If the light is off it is switched on first. A scene is highlighted while
  the select reports it and the light isn't in color-temperature mode, so a
  later white recipe takes the highlight back.
- Popular scenes come with their own icon and gradient swatch. Any other
  option id still works, with a palette icon and its id title-cased
  (`city_of_love` → City Of Love). Ids that the select doesn't offer are
  hidden, and the scenes grid disappears while the select is missing or
  unavailable.

### Preset groups

A fixture made of several lights, such as a Hue Centris (a ceiling light plus
spots, each its own light entity), can share one set of presets. List its
lights in a `preset_groups` entry of the room. The group gets one White and
one Scenes grid, titled with its name ("Centris · White"), and every member's
status line names the group's active preset.

```yaml
- name: Workshop
  lights:
    - entity: light.hue_ceiling_light_workshop_1
      name: Ceiling
    - entity: light.hue_spot_workshop_1
      name: Spot 1
    - entity: light.hue_spot_workshop_2
      name: Spot 2
  preset_groups:
    - name: Centris
      lights:
        - light.hue_ceiling_light_workshop_1
        - light.hue_spot_workshop_1
        - light.hue_spot_workshop_2
      presets:
        white: true # default; false, or a list of recipe ids
        scenes: [honolulu, savanna_sunset, tokyo, galaxy]
```

| Group option     | Type         | Default      | Description |
|------------------|--------------|--------------|-------------|
| `name`           | string       | **required** | Shown in the panel titles |
| `lights`         | list         | **required** | Light entity ids, each one of the room's lights; scene colors go out in this order |
| `presets.white`  | bool \| list | `true`       | As for a single light |
| `presets.scenes` | list         | —            | Scene ids from the catalog: `honolulu`, `savanna_sunset`, `tropical_twilight`, `tokyo`, `galaxy`, `blue_lagoon`, `autumn_gold`, `nebula` |

- A white recipe goes to every available member in one `light.turn_on`. It is
  highlighted while every lit member shows it.
- A scene paints the members with its palette, the way the Hue app spreads a
  scene over lights without a gradient: the first member gets the first color,
  the second the second, and so on, starting over when the palette runs out.
  Each color is one `light.turn_on` with `rgb_color`, which also switches an
  off member on. The tile's swatch is split into one slice per color. A scene
  is highlighted while every lit member shows its color (by hue, so dimming a
  member keeps it).
- A light can be in one group only, and a grouped light can't also have its
  own `presets`.

### Compact layout

`layout: compact` turns the card into a summary for a dashboard's main view:
the header with the on-count, then one chip per room — amber with its average
brightness while lit, grey when off. Tapping a chip toggles the room. With a
`navigation_path`, tapping the header opens that path (typically the view
holding the full card). The [compact design mock](../common/compact-cards.html)
shows it.

```yaml
type: custom:ru-lights-card
layout: compact
navigation_path: /home-dashboard/lights
rooms: # same rooms as the full card
  - name: Kitchen
    lights:
      - entity: light.kitchen_1
```

## Behavior notes

- Given room (720px or more of its own width), the card splits in two: the
  room list on the left and the selected room's drilldown beside it as a
  pane, so nothing pops up. Tapping a room selects it; the first room is
  selected until then. From 1000px the room grid gets a third column. The
  [wide design mock](ru-lights-card-wide.html) shows this layout.
- Tapping a room's dot toggles the whole room; tapping the row opens the
  drilldown. Dragging a slider or dimmer bar follows your finger and sends a
  single `light.turn_on` with `brightness_pct` on release (dragging to zero
  sends `light.turn_off`).
- Room status shows on-count and average brightness (`2 of 3 on · 80%`).
- A room whose lights expose an `effect_list` (light strips, Hue bulbs) gets
  one effects panel in the drilldown: every effect any of them offers, once,
  plus a preview bar tinted from the first lit light's color. A chip sets the
  effect on every light in the room that offers it; it is highlighted while
  every lit light offering it runs it.
  A room with a light that configures `presets`, or with a preset group,
  shows the preset grids instead.
- The drilldown keeps the page behind it still: wheel and touch scrolling
  only move the sheet's own body, and only when it overflows.
- Scenes activate via `scene.turn_on`. The highlight ring marks the most
  recently activated configured scene (from HA's scene activation timestamps),
  so it can outlive manual light changes — HA has no true "active scene" state.
- Non-dimmable lights get a toggle but no dimmer bar; unavailable lights render
  grayed out and are excluded from room and global actions.
- The card follows Home Assistant's light/dark mode automatically with a
  built-in palette for each; every color is exposed as a
  `--ru-lights-*` CSS custom property (see
  [`src/cards/ru-lights-card/styles.ts`](../src/cards/ru-lights-card/styles.ts))
  and can be overridden by a theme or card-mod.

Configuration is YAML-only for now — the card appears in the card picker with a
starter config, but has no visual editor.
