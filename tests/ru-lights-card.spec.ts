/**
 * ru-lights-card tests, run against the mock-hass harness
 * (dev/harness.html). Service effects are asserted through the harness call
 * log (window.__harness.calls); nothing here touches a real Home Assistant.
 *
 * Harness fixture: Kitchen (2 bulbs on at 80% + 1 off; Candle/Fireplace
 * effects on all three, Sparkle on bulb 3), Bedroom (1 off +
 * 1 UNAVAILABLE), Living room (strip on at 65% with Static/Flow/Pulse
 * effects, Flow active; color_temp capable with a gradient_scene select and
 * presets configured, so its room shows preset grids instead of effects), Office (1 on at 100%), Entry (1 NON-DIMMABLE, off),
 * Workshop (ceiling + 3 spots, all off, color_temp capable, grouped into the
 * "Centris" preset group with all white recipes + honolulu/tokyo/galaxy, plus
 * switch.workshop_plug, an off smart plug shown as an on/off light);
 * scenes Relax / Focus / Movie / Everything.
 */

import { test, expect, type Page } from "@playwright/test";

const CARD = "#card-lights ru-lights-card";

async function openHarness(page: Page): Promise<void> {
  await page.goto("/dev/harness.html");
  await expect(page.locator(CARD)).toBeVisible();
}

function calls(page: Page) {
  return page.evaluate(() => window.__harness.calls);
}

function room(page: Page, name: string) {
  return page.locator(`${CARD} .room`, {
    has: page.locator(".room-name", { hasText: name }),
  });
}

test.beforeEach(async ({ page }) => {
  await openHarness(page);
});

test("renders title, summary and all rooms", async ({ page }) => {
  await expect(page.locator(`${CARD} .title`)).toHaveText("Lights");
  // 4 of the 12 available lights are on (2 kitchen bulbs, strip, office).
  await expect(page.locator(`${CARD} .summary`)).toHaveText("4 of 12 lights on");
  await expect(page.locator(`${CARD} .room`)).toHaveCount(6);
  await expect(room(page, "Kitchen").locator(".room-status")).toHaveText(
    "2 of 3 on · 80%"
  );
  await expect(room(page, "Living room").locator(".room-status")).toHaveText(
    "On · 65%"
  );
  await expect(room(page, "Bedroom").locator(".room-status")).toHaveText("Off");
});

test("room dot toggles the room's available lights only", async ({ page }) => {
  // Kitchen has lights on → toggling turns the whole room off.
  await room(page, "Kitchen").locator(".dot-circle").click();
  await expect
    .poll(() => calls(page))
    .toEqual([
      {
        domain: "light",
        service: "turn_off",
        data: {
          entity_id: ["light.kitchen_1", "light.kitchen_2", "light.kitchen_3"],
        },
      },
    ]);

  // Bedroom is off → toggling turns on, excluding its unavailable bulb.
  await room(page, "Bedroom").locator(".dot-circle").click();
  await expect
    .poll(() => calls(page))
    .toContainEqual({
      domain: "light",
      service: "turn_on",
      data: { entity_id: ["light.bedroom_1"] },
    });
});

test("global chips target every available light", async ({ page }) => {
  await page.locator(`${CARD} .chip`, { hasText: "All off" }).click();
  const [call] = await calls(page);
  expect(call.domain).toBe("light");
  expect(call.service).toBe("turn_off");
  expect(call.data?.entity_id).toEqual([
    "light.kitchen_1",
    "light.kitchen_2",
    "light.kitchen_3",
    "light.bedroom_1",
    "light.livingroom_strip",
    "light.office_1",
    "light.entry_1",
    "light.workshop_ceiling",
    "light.workshop_spot_1",
    "light.workshop_spot_2",
    "light.workshop_spot_3",
  ]);
  // The plug is a switch, so it gets its own switch.turn_off.
  expect(await calls(page)).toContainEqual({
    domain: "switch",
    service: "turn_off",
    data: { entity_id: ["switch.workshop_plug"] },
  });
  await expect(page.locator(`${CARD} .summary`)).toHaveText("All off");
});

test("dragging a room slider sends one turn_on with brightness_pct on release", async ({
  page,
}) => {
  const slider = room(page, "Kitchen").locator(".slider");
  const box = (await slider.boundingBox())!;

  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2, {
    steps: 5,
  });
  await page.mouse.up();

  const log = await calls(page);
  expect(log).toHaveLength(1);
  expect(log[0].service).toBe("turn_on");
  expect(log[0].data?.entity_id).toEqual([
    "light.kitchen_1",
    "light.kitchen_2",
    "light.kitchen_3",
  ]);
  expect(Number(log[0].data?.brightness_pct)).toBeGreaterThanOrEqual(25);
  expect(Number(log[0].data?.brightness_pct)).toBeLessThanOrEqual(35);
});

test("dragging a room slider to zero turns the room off", async ({ page }) => {
  const slider = room(page, "Kitchen").locator(".slider");
  const box = (await slider.boundingBox())!;

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 30, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();

  const log = await calls(page);
  expect(log).toHaveLength(1);
  expect(log[0].service).toBe("turn_off");
  expect(log[0].data?.brightness_pct).toBeUndefined();
});

test.describe("drilldown", () => {
  test("opens on room tap and closes via ✕, scrim and Escape", async ({
    page,
  }) => {
    const sheet = page.locator(`${CARD} .sheet`);

    await room(page, "Kitchen").locator(".room-row").click();
    await expect(sheet).toBeVisible();
    await expect(page.locator(`${CARD} .sheet .sheet-name`)).toHaveText("Kitchen");
    await page.locator(`${CARD} .close`).click();
    await expect(sheet).toBeHidden();

    await room(page, "Kitchen").locator(".room-row").click();
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();

    await room(page, "Kitchen").locator(".room-row").click();
    await expect(sheet).toBeVisible();
    await page.locator(`${CARD} .scrim`).click({ position: { x: 5, y: 5 } });
    await expect(sheet).toBeHidden();
  });

  test("bottom sheet on narrow viewports, centered dialog on wide", async ({
    page,
  }, testInfo) => {
    await room(page, "Kitchen").locator(".room-row").click();
    const sheet = page.locator(`${CARD} .sheet`);
    await expect(sheet).toBeVisible();
    const box = (await sheet.boundingBox())!;
    const viewport = page.viewportSize()!;
    const gapBelow = viewport.height - (box.y + box.height);
    if (testInfo.project.name.startsWith("mobile")) {
      expect(gapBelow).toBeLessThan(2); // flush with the bottom
    } else {
      expect(gapBelow).toBeGreaterThan(20); // floating, not docked
      expect(box.y).toBeGreaterThan(20);
    }
  });

  test("dragging a bulb bar sends one turn_on with brightness_pct on release", async ({
    page,
  }) => {
    await room(page, "Kitchen").locator(".room-row").click();
    const bar = page.locator(`${CARD} .sheet .bulb .bar`).first();
    const box = (await bar.boundingBox())!;

    // Drag from the middle to 25% from the bottom → brightness ≈ 25.
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.75, {
      steps: 5,
    });
    await page.mouse.up();

    const log = await calls(page);
    expect(log).toHaveLength(1);
    expect(log[0].service).toBe("turn_on");
    expect(log[0].data?.entity_id).toEqual(["light.kitchen_1"]);
    expect(Number(log[0].data?.brightness_pct)).toBeGreaterThanOrEqual(20);
    expect(Number(log[0].data?.brightness_pct)).toBeLessThanOrEqual(30);
  });

  test("bulb toggles switch individual lights", async ({ page }) => {
    await room(page, "Kitchen").locator(".room-row").click();
    const bulbs = page.locator(`${CARD} .sheet .bulb`);

    await bulbs.nth(0).locator(".toggle").click(); // kitchen_1 is on
    await bulbs.nth(2).locator(".toggle").click(); // kitchen_3 is off
    await expect
      .poll(() => calls(page))
      .toEqual([
        {
          domain: "light",
          service: "turn_off",
          data: { entity_id: ["light.kitchen_1"] },
        },
        {
          domain: "light",
          service: "turn_on",
          data: { entity_id: ["light.kitchen_3"] },
        },
      ]);
  });

  test("a light with presets shows its grids in place of the effect chips", async ({
    page,
  }) => {
    await room(page, "Living room").locator(".room-row").click();
    await expect(page.locator(`${CARD} .sheet .effects`)).toHaveCount(0);
    await expect(page.locator(`${CARD} .sheet .presets`)).toHaveCount(2);
  });

  test("a room shows one effects panel, merged across its lights", async ({
    page,
  }) => {
    // Kitchen: bulbs 1+2 offer Candle/Fireplace, bulb 3 also Sparkle.
    await room(page, "Kitchen").locator(".room-row").click();
    await expect(page.locator(`${CARD} .sheet .effects`)).toHaveCount(1);
    const chips = page.locator(`${CARD} .sheet .effect`);
    await expect(chips).toHaveText(["Candle", "Fireplace", "Sparkle"]);
    await expect(page.locator(`${CARD} .sheet .effect.active`)).toHaveCount(0);

    await chips.filter({ hasText: "Candle" }).click();
    await expect
      .poll(() => calls(page))
      .toContainEqual({
        domain: "light",
        service: "turn_on",
        data: {
          entity_id: ["light.kitchen_1", "light.kitchen_2", "light.kitchen_3"],
          effect: "Candle",
        },
      });
    // Every lit light offering Candle now runs it, so the chip lights up.
    await expect(page.locator(`${CARD} .sheet .effect.active`)).toHaveText(
      "Candle"
    );

    // Sparkle reaches only the bulb offering it.
    await chips.filter({ hasText: "Sparkle" }).click();
    await expect
      .poll(() => calls(page))
      .toContainEqual({
        domain: "light",
        service: "turn_on",
        data: { entity_id: ["light.kitchen_3"], effect: "Sparkle" },
      });
  });

  test("non-dimmable light gets a toggle but no drag bar", async ({ page }) => {
    await room(page, "Entry").locator(".room-row").click();
    const bulb = page.locator(`${CARD} .sheet .bulb`);
    await expect(bulb).toHaveCount(1);
    await expect(bulb.locator(".bar")).toHaveCount(0);
    await expect(bulb.locator(".toggle")).toHaveCount(1);
  });

  test("unavailable light renders grayed out with a disabled toggle", async ({
    page,
  }) => {
    await room(page, "Bedroom").locator(".room-row").click();
    const unavailable = page.locator(`${CARD} .sheet .bulb.unavailable`);
    await expect(unavailable).toHaveCount(1);
    await expect(unavailable.locator(".bulb-status")).toHaveText("Unavailable");
    await expect(unavailable.locator(".toggle")).toBeDisabled();
  });
});

test.describe("presets", () => {
  // The strip is configured with presets (all white recipes + gradient
  // scenes honolulu/tokyo/galaxy/nebula/blossom); its select only offers
  // honolulu/tokyo/galaxy/blossom.
  const SHEET = `${CARD} .sheet`;

  async function openLivingRoom(page: Page): Promise<void> {
    await room(page, "Living room").locator(".room-row").click();
  }

  test("the room view lists the strip's white recipes and scenes", async ({
    page,
  }) => {
    await openLivingRoom(page);
    await expect(page.locator(`${SHEET} .bulbs`)).toHaveCount(1);
    await expect(page.locator(`${SHEET} .panel-title`)).toHaveText([
      "White",
      "Scenes",
    ]);
    await expect(page.locator(`${SHEET} .preset.white`)).toHaveCount(6);
    // nebula is not a select option and is dropped; blossom has no catalog
    // entry and falls back to a title-cased name.
    await expect(page.locator(`${SHEET} .preset.scene .preset-name`)).toHaveText(
      ["Honolulu", "Tokyo", "Galaxy", "Blossom"]
    );
  });

  test("lights without presets keep the plain status and no grids", async ({
    page,
  }) => {
    await room(page, "Kitchen").locator(".room-row").click();
    await expect(page.locator(`${SHEET} .presets`)).toHaveCount(0);
    await expect(page.locator(`${SHEET} .bulb-status`).first()).toHaveText("80%");
  });

  test("a white recipe sets color temperature and brightness", async ({
    page,
  }) => {
    await openLivingRoom(page);
    await expect(page.locator(`${SHEET} .bulb-status`)).toHaveText("65%");
    await page.locator(`${SHEET} .preset[data-preset="read"]`).click();
    await expect
      .poll(() => calls(page))
      .toContainEqual({
        domain: "light",
        service: "turn_on",
        data: {
          entity_id: ["light.livingroom_strip"],
          color_temp_kelvin: 2890,
          brightness_pct: 100,
        },
      });
    await expect(page.locator(`${SHEET} .preset.active`)).toHaveAttribute(
      "data-preset",
      "read"
    );
    // The bulb row names the active preset.
    await expect(page.locator(`${SHEET} .bulb-status`)).toHaveText("Read · 100%");
  });

  test("recipes sharing a color temperature are told apart by brightness", async ({
    page,
  }) => {
    await openLivingRoom(page);
    await page.locator(`${SHEET} .preset[data-preset="rest"]`).click();
    await expect(page.locator(`${SHEET} .preset.active`)).toHaveAttribute(
      "data-preset",
      "rest"
    );
    await page.locator(`${SHEET} .preset[data-preset="relax"]`).click();
    await expect(page.locator(`${SHEET} .preset.active`)).toHaveAttribute(
      "data-preset",
      "relax"
    );
  });

  test("a gradient scene goes through the select and wins over white", async ({
    page,
  }) => {
    await openLivingRoom(page);
    await page.locator(`${SHEET} .preset[data-preset="read"]`).click();
    await page.locator(`${SHEET} .preset[data-preset="tokyo"]`).click();
    await expect
      .poll(() => calls(page))
      .toContainEqual({
        domain: "select",
        service: "select_option",
        data: {
          entity_id: "select.livingroom_strip_gradient_scene",
          option: "tokyo",
        },
      });
    await expect(page.locator(`${SHEET} .preset.active`)).toHaveAttribute(
      "data-preset",
      "tokyo"
    );
    await expect(page.locator(`${SHEET} .bulb-status`)).toHaveText("Tokyo · 100%");
  });

  test("a gradient scene on an off strip switches it on first", async ({
    page,
  }) => {
    await openLivingRoom(page);
    await page.locator(`${SHEET} .toggle`).click();
    await page.locator(`${SHEET} .preset[data-preset="galaxy"]`).click();
    await expect
      .poll(async () => (await calls(page)).slice(-2))
      .toEqual([
        {
          domain: "light",
          service: "turn_on",
          data: { entity_id: ["light.livingroom_strip"] },
        },
        {
          domain: "select",
          service: "select_option",
          data: {
            entity_id: "select.livingroom_strip_gradient_scene",
            option: "galaxy",
          },
        },
      ]);
  });

  test("scrolling over the open drilldown does not scroll the page", async ({
    page,
  }) => {
    // Give the page something to scroll, then wheel over the scrim.
    await page.evaluate(() => {
      document.body.style.minHeight = "4000px";
    });
    await openLivingRoom(page);
    const before = await page.evaluate(() => window.scrollY);
    await page.mouse.move(5, 5);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });
});

test.describe("scenes", () => {
  test("activating a scene calls scene.turn_on and moves the recency ring", async ({
    page,
  }) => {
    const scenes = page.locator(`${CARD} .scene`);
    await expect(scenes).toHaveCount(4);
    await expect(page.locator(`${CARD} .scene.active`)).toHaveCount(0);

    await scenes.filter({ hasText: "Movie" }).click();
    await expect
      .poll(() => calls(page))
      .toContainEqual({
        domain: "scene",
        service: "turn_on",
        data: { entity_id: "scene.movie" },
      });
    await expect(page.locator(`${CARD} .scene.active`)).toHaveText("Movie");
    // The mock applied the scene: kitchen off, strip dimmed to 40%.
    await expect(room(page, "Kitchen").locator(".room-status")).toHaveText(
      "Off"
    );
    await expect(room(page, "Living room").locator(".room-status")).toHaveText(
      "On · 40%"
    );

    // The ring follows the most recently activated scene.
    await scenes.filter({ hasText: "Relax" }).click();
    await expect(page.locator(`${CARD} .scene.active`)).toHaveText("Relax");
  });
});

test.describe("dark mode", () => {
  test("follows hass.themes.darkMode and keeps explicit overrides", async ({
    page,
  }) => {
    const card = page.locator(CARD);
    const cardSurface = page.locator(`${CARD} .card`);
    const lightBg = await cardSurface.evaluate(
      (el) => getComputedStyle(el).backgroundColor
    );

    await page.evaluate(() => window.__harness.setDarkMode(true));
    await expect(card).toHaveAttribute("dark", "");
    const darkBg = await cardSurface.evaluate(
      (el) => getComputedStyle(el).backgroundColor
    );
    expect(darkBg).not.toBe(lightBg);

    // An explicit per-property override must win over both palettes.
    await page.evaluate(() => {
      document
        .querySelector("ru-lights-card")!
        .setAttribute("style", "--ru-lights-bg: rgb(1, 2, 3)");
    });
    await expect
      .poll(() =>
        cardSurface.evaluate((el) => getComputedStyle(el).backgroundColor)
      )
      .toBe("rgb(1, 2, 3)");

    await page.evaluate(() => window.__harness.setDarkMode(false));
    await expect(card).not.toHaveAttribute("dark");
  });
});

test.describe("wide layout", () => {
  // #card-lights-wide holds the same config in a 1040px slot; its own
  // container query splits it into list | pane. The 390px mobile viewport
  // never gives it that room.
  const WIDE = "#card-lights-wide ru-lights-card";

  function wideRoom(page: Page, name: string) {
    return page.locator(`${WIDE} .room`, {
      has: page.locator(".room-name", { hasText: name }),
    });
  }

  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name === "mobile-chromium",
      "the 390px viewport keeps the wide slot below the 720px split width"
    );
  });

  test("the narrow card keeps the pane hidden", async ({ page }) => {
    await expect(page.locator(`${CARD} .pane`)).toBeHidden();
  });

  test("the pane shows the first room until another is tapped", async ({
    page,
  }) => {
    const pane = page.locator(`${WIDE} .pane`);
    await expect(pane).toBeVisible();
    await expect(pane.locator(".sheet-name")).toHaveText("Kitchen");
    await expect(pane.locator(".bulb")).toHaveCount(3);
    await expect(pane.locator(".close")).toHaveCount(0);
    await expect(wideRoom(page, "Kitchen")).toHaveClass(/\bselected\b/);
  });

  test("tapping a room fills the pane instead of opening the overlay", async ({
    page,
  }) => {
    await wideRoom(page, "Living room").locator(".room-row").click();
    await expect(page.locator(`${WIDE} .pane .sheet-name`)).toHaveText(
      "Living room"
    );
    await expect(wideRoom(page, "Living room")).toHaveClass(/\bselected\b/);
    await expect(wideRoom(page, "Kitchen")).not.toHaveClass(/\bselected\b/);
    await expect(page.locator(`${WIDE} .sheet`)).toBeHidden();
  });

  test("the pane shows a preset light's grids inline", async ({ page }) => {
    await wideRoom(page, "Living room").locator(".room-row").click();
    const pane = page.locator(`${WIDE} .pane`);
    await expect(pane.locator(".preset")).toHaveCount(10);
    await expect(pane.locator(".effects")).toHaveCount(0);
    await expect(page.locator(`${WIDE} .sheet`)).toBeHidden();
  });

  test("the pane's controls act on the selected room", async ({ page }) => {
    await page
      .locator(`${WIDE} .pane .bulb`)
      .nth(2)
      .locator(".toggle")
      .click(); // kitchen_3 is off
    await expect
      .poll(() => calls(page))
      .toEqual([
        {
          domain: "light",
          service: "turn_on",
          data: { entity_id: ["light.kitchen_3"] },
        },
      ]);
  });
});

test.describe("compact layout", () => {
  // #card-lights-compact: the same config with layout: compact and
  // navigation_path /dev/nav/lights.
  const COMPACT = "#card-lights-compact ru-lights-card";

  function chip(page: Page, name: string) {
    return page.locator(`${COMPACT} .room-chip`, { hasText: name });
  }

  test("renders one chip per room, lit rooms with their brightness", async ({
    page,
  }) => {
    await expect(page.locator(`${COMPACT} .room-chip`)).toHaveCount(6);
    await expect(page.locator(`${COMPACT} .rooms`)).toHaveCount(0);
    await expect(chip(page, "Kitchen")).toHaveClass(/\bon\b/);
    await expect(chip(page, "Kitchen")).toContainText("Kitchen 80%");
    await expect(chip(page, "Entry")).not.toHaveClass(/\bon\b/);
    await expect(page.locator(`${COMPACT} .summary`)).toContainText(
      "4 of 12 lights on"
    );
  });

  test("tapping a chip toggles the room", async ({ page }) => {
    await chip(page, "Kitchen").click();
    await expect
      .poll(() => calls(page))
      .toEqual([
        {
          domain: "light",
          service: "turn_off",
          data: {
            entity_id: ["light.kitchen_1", "light.kitchen_2", "light.kitchen_3"],
          },
        },
      ]);
  });

  test("the header opens navigation_path", async ({ page }) => {
    await page.locator(`${COMPACT} .header.link`).click();
    expect(new URL(page.url()).pathname).toBe("/dev/nav/lights");
  });
});

test.describe("preset groups", () => {
  const SHEET = `${CARD} .sheet`;
  const MEMBERS = [
    "light.workshop_ceiling",
    "light.workshop_spot_1",
    "light.workshop_spot_2",
    "light.workshop_spot_3",
  ];

  async function openWorkshop(page: Page): Promise<void> {
    await room(page, "Workshop").locator(".room-row").click();
  }

  test("a group gets one named White + Scenes set, not one per light", async ({
    page,
  }) => {
    await openWorkshop(page);
    await expect(page.locator(`${SHEET} .bulb`)).toHaveCount(5);
    await expect(page.locator(`${SHEET} .panel-title`)).toHaveText([
      "Centris · White",
      "Centris · Scenes",
    ]);
    await expect(page.locator(`${SHEET} .presets[data-group="Centris"]`)).toHaveCount(2);
    await expect(page.locator(`${SHEET} .preset.white`)).toHaveCount(6);
    await expect(page.locator(`${SHEET} .preset.scene .preset-name`)).toHaveText([
      "Honolulu",
      "Tokyo",
      "Galaxy",
    ]);
    await expect(page.locator(`${SHEET} .effects`)).toHaveCount(0);
  });

  test("a white recipe goes to every member in one call", async ({ page }) => {
    await openWorkshop(page);
    await page.locator(`${SHEET} .preset[data-preset="relax"]`).click();
    await expect
      .poll(() => calls(page))
      .toContainEqual({
        domain: "light",
        service: "turn_on",
        data: { entity_id: MEMBERS, color_temp_kelvin: 2237, brightness_pct: 56 },
      });
    await expect(page.locator(`${SHEET} .preset.active`)).toHaveAttribute(
      "data-preset",
      "relax"
    );
    await expect(page.locator(`${SHEET} .bulb-status`)).toHaveText([
      ...Array(4).fill("Relax · 56%"),
      "Off",
    ]);
  });

  test("a scene paints the members with its palette, wrapping round", async ({
    page,
  }) => {
    await openWorkshop(page);
    await page.locator(`${SHEET} .preset[data-preset="tokyo"]`).click();
    // Tokyo = pink, violet, cyan: the 4th member wraps back to pink.
    await expect.poll(() => calls(page)).toEqual([
      {
        domain: "light",
        service: "turn_on",
        data: {
          entity_id: ["light.workshop_ceiling", "light.workshop_spot_3"],
          rgb_color: [255, 61, 129],
        },
      },
      {
        domain: "light",
        service: "turn_on",
        data: { entity_id: ["light.workshop_spot_1"], rgb_color: [124, 58, 237] },
      },
      {
        domain: "light",
        service: "turn_on",
        data: { entity_id: ["light.workshop_spot_2"], rgb_color: [34, 211, 238] },
      },
    ]);
    // Galaxy shares Tokyo's violet but not its pink/cyan, so only Tokyo lights up.
    await expect(page.locator(`${SHEET} .preset.active`)).toHaveCount(1);
    await expect(page.locator(`${SHEET} .preset.active`)).toHaveAttribute(
      "data-preset",
      "tokyo"
    );
    await expect(page.locator(`${SHEET} .bulb-status`).first()).toHaveText(
      "Tokyo · 80%"
    );
  });

  test("switching from a scene to white ends the scene", async ({ page }) => {
    await openWorkshop(page);
    await page.locator(`${SHEET} .preset[data-preset="honolulu"]`).click();
    await expect(page.locator(`${SHEET} .preset.active`)).toHaveAttribute(
      "data-preset",
      "honolulu"
    );
    await page.locator(`${SHEET} .preset[data-preset="read"]`).click();
    await expect(page.locator(`${SHEET} .preset.active`)).toHaveAttribute(
      "data-preset",
      "read"
    );
  });

  test("a scene's swatch is split, one slice per palette color", async ({
    page,
  }) => {
    await openWorkshop(page);
    const bg = await page
      .locator(`${SHEET} .preset[data-preset="tokyo"] .preset-swatch`)
      .evaluate((el) => getComputedStyle(el).backgroundImage);
    expect(bg).toContain("conic-gradient");
  });

  test("a switch entity is an on/off light: toggle, no bar, switch service", async ({
    page,
  }) => {
    await openWorkshop(page);
    const plug = page.locator(`${SHEET} .bulb`, {
      has: page.locator(".bulb-name", { hasText: "Plug" }),
    });
    await expect(plug.locator(".bar")).toHaveCount(0);
    await expect(plug.locator(".bulb-status")).toHaveText("Off");
    await plug.locator(".toggle").click();
    await expect.poll(() => calls(page)).toEqual([
      {
        domain: "switch",
        service: "turn_on",
        data: { entity_id: ["switch.workshop_plug"] },
      },
    ]);
    await expect(plug.locator(".bulb-status")).toHaveText("On");
  });
});
