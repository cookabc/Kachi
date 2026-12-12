import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import packRegistry from "../content/packs/index.json" with { type: "json" };
import foundation from "../content/packs/investing-basics/en-US/course.json" with { type: "json" };

test("foundation application lessons open from the learning path and explain the calculation", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Me", exact: true }).click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const download = await downloading;
  const backup = JSON.parse(await readFile((await download.path())!, "utf8"));
  backup.learnerState.completedLessonIds = foundation.lessons
    .filter((lesson) => lesson.unit < 6)
    .map((lesson) => `${foundation.packId}/${lesson.id}`);
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator(".file-btn input").setInputFiles({
    name: "foundation-progress.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await page.getByRole("button", { name: "Learn", exact: true }).click();
  await page.locator(".level-btn").click();
  await page.getByText("Investment products and orders", { exact: true }).click();
  await expect(page.locator(".today-title")).toHaveText("Total return and compounding");
  await page.locator(".today .btn").click();
  await expect(page.locator(".q-scenario")).toContainText("Worked example");
  await page.getByRole("button", { name: "$10", exact: true }).click();
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.locator(".q-audit")).toContainText("Read the case");
  await page.getByRole("button", { name: "10.25%", exact: true }).click();
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(page.locator(".feedback")).toContainText("220.50");
});

test("progress figures and captions remain readable on every colored tile", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Me", exact: true }).click();
  await expect(page.locator(".stat")).toHaveCount(4);
  const ratios = await page.locator(".stat").evaluateAll((tiles) => {
    const color = (value: string) => value.match(/[\d.]+/g)!.map(Number);
    const luminance = (rgb: number[]) =>
      rgb
        .slice(0, 3)
        .map((value) => {
          const channel = value / 255;
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        })
        .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
    return tiles.flatMap((tile) => {
      const background = color(getComputedStyle(tile).backgroundColor);
      return [...tile.querySelectorAll("b,small,b span")].map((node) => {
        const style = getComputedStyle(node);
        const foreground = color(style.color);
        const alpha = (foreground[3] ?? 1) * Number(style.opacity);
        const blended = foreground
          .slice(0, 3)
          .map((value, index) => value * alpha + background[index] * (1 - alpha));
        const a = luminance(blended),
          b = luminance(background);
        return { text: node.textContent, ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
      });
    });
  });
  expect(ratios.length).toBeGreaterThan(4);
  for (const value of ratios)
    expect(value.ratio, value.text ?? "progress caption").toBeGreaterThanOrEqual(4.5);
});

test("an empty album shows zero progress and file import keeps a visible keyboard focus", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Pairs", exact: false }).click();
  const meter = page.getByRole("progressbar");
  await expect(meter).toHaveAttribute("aria-valuenow", "0");
  await expect(meter.locator("i")).toHaveCount(0);
  await page.getByRole("button", { name: "Me", exact: true }).click();
  await page.locator(".file-btn input").focus();
  const ring = await page.locator(".file-btn").evaluate((node) => {
    const style = getComputedStyle(node);
    return { style: style.outlineStyle, width: Number.parseFloat(style.outlineWidth) };
  });
  expect(ring.style).not.toBe("none");
  expect(ring.width).toBeGreaterThanOrEqual(2);
});

test("pronunciation buttons remain usable touch targets on narrow teach cards", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/");
  await page.locator(".today .btn").click();
  const buttons = page.locator(".speak");
  await expect(buttons).toHaveCount(2);
  for (const button of await buttons.all()) {
    const rect = await button.boundingBox();
    expect(rect?.width).toBeGreaterThanOrEqual(44);
    expect(rect?.height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test("investment foundations keep twin practice and expose examples in both languages", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.locator(".level-btn").click();
  await page.locator(".level-item").filter({ hasText: "Investment products and orders" }).click();
  await expect(page.locator(".today-title")).toHaveText("stock/bond");
  await page.locator(".today .btn").click();
  const stock = page.locator(".twin").filter({ has: page.locator(".twin-term", { hasText: /^stock$/ }) });
  await expect(stock.locator(".term-aliases")).toContainText("shares");
  await page.getByText("stock · Example & use", { exact: true }).click();
  await expect(page.locator(".concept-info").first()).toContainText("1%");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.getByRole("button", { name: "Got it!", exact: true }).click();
  await expect(
    page.locator(".q-meaning, .q-scenario, .q-truefalse, .q-fill, .q-listen, .q-match").first(),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator(".level-btn")).toContainText("Investment products and orders");
  await page.getByRole("button", { name: "Me", exact: true }).click();
  await page.getByRole("button", { name: "中文", exact: true }).click();
  await page.getByRole("button", { name: "学习", exact: true }).click();
  await expect(page.locator(".level-btn")).toContainText("投资品种与下单");
  await page.locator(".today .btn").click();
  await page.getByText("stock · 例子与用法", { exact: true }).click();
  await expect(page.locator(".concept-info").first()).toContainText("教学假设");
  expect(errors).toEqual([]);
});

test("a new learner meets a twin pair, plays a lesson through a miss, and keeps progress", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.locator(".today-title")).toHaveText("rally/selloff");
  await page.locator(".today .btn").click();
  // The teach card shows both twins side by side.
  await expect(page.locator(".twin")).toHaveCount(2);
  await page.getByRole("button", { name: "Got it!" }).click();

  // Answer everything; get the first question wrong on purpose. A miss never
  // ends the lesson — it comes back at the end.
  let missed = false;
  for (let step = 0; step < 80; step++) {
    if (await page.locator(".done-screen").count()) break;
    if (await page.locator(".feedback").count()) {
      await page.locator(".feedback .btn").click();
      continue;
    }
    if (await page.locator(".teach").count()) {
      await page.locator(".lesson-foot .btn").click();
      continue;
    }
    if (await page.locator(".q-match").count()) {
      const left = page.locator(".match-col").first().locator(".match-btn:not(:disabled)");
      const right = page.locator(".match-col").nth(1).locator(".match-btn:not(:disabled)");
      await left.first().click();
      await right.first().click();
      continue;
    }
    const options = page.locator(".opt, .chip-btn");
    await options.nth(missed ? 0 : (await options.count()) - 1).click();
    await page.locator(".lesson-foot .btn-ink").click();
    if (!missed && (await page.locator(".feedback.no").count())) missed = true;
  }
  await expect(page.locator(".done-screen")).toBeVisible();
  await page.locator(".hero-actions").getByRole("button", { name: "Home" }).click();
  await expect(page.locator(".tab-badge")).not.toHaveText("0");
  await expect(page.locator(".node.done").first()).toBeVisible();
  // The save is asynchronous (IndexedDB); give it a moment before reloading.
  await page.waitForTimeout(500);

  await page.reload();
  await expect(page.locator(".node.done").first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  expect(errors).toEqual([]);
});

test("the learner can switch language and level, and both survive a reload", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Me", exact: true }).click();
  await page.getByRole("button", { name: "中文", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await page.getByRole("button", { name: "学习", exact: true }).click();
  await page.locator(".level-btn").click();
  await page.locator(".level-item").filter({ hasText: "读债券与利率" }).click();
  await expect(page.locator(".level-btn")).toContainText("读债券与利率");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await expect(page.locator(".level-btn")).toContainText("读债券与利率");
});

test("the options level loads in both languages and keeps its pair teaching", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.locator(".level-btn").click();
  await page.locator(".level-item").filter({ hasText: "Read an options quote" }).click();
  await expect(page.locator(".level-btn")).toContainText("Read an options quote");
  await expect(page.locator(".today-title")).toHaveText("call option/put option");
  await page.locator(".today .btn").click();
  await expect(page.locator(".twin").first()).toBeVisible();
  await page.getByRole("button", { name: "Got it!", exact: true }).click();
  await expect(
    page.locator(".q-meaning, .q-scenario, .q-truefalse, .q-fill, .q-listen, .q-match").first(),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator(".level-btn")).toContainText("Read an options quote");
  await page.getByRole("button", { name: "Me", exact: true }).click();
  await page.getByRole("button", { name: "中文", exact: true }).click();
  await page.getByRole("button", { name: "学习", exact: true }).click();
  await expect(page.locator(".level-btn")).toContainText("读期权行情");
  expect(errors).toEqual([]);
});

test("an unavailable level leaves the current one and the language intact and offers retry", async ({
  page,
}) => {
  await page.route("**/sw.js", (route) => route.abort());
  await page.route("**/assets/course-*.js", (route) => route.abort());
  await page.goto("/");
  await page.locator(".level-btn").click();
  await page.locator(".level-item").filter({ hasText: "Bonds and rates" }).click();
  await expect(page.locator(".banner.alert")).toBeVisible();
  await expect(page.locator('.level-item[aria-pressed="true"]')).toContainText("Read the front page");
  await expect(page.locator("html")).toHaveAttribute("lang", "en-US");
  await page.unroute("**/assets/course-*.js");
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.locator(".level-btn")).toContainText("Bonds and rates");
});

test("a failed page chunk provides a readable recovery panel and a usable reload action", async ({
  page,
}) => {
  await page.route("**/sw.js", (route) => route.abort());
  await page.route("**/assets/PairsScreen-*.js", (route) => route.abort());
  await page.goto("/");
  await page.getByRole("button", { name: "Pairs", exact: false }).click();
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("This view couldn’t load");
  const reload = alert.getByRole("button", { name: "Reload page", exact: true });
  expect((await reload.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await expect(alert).toHaveCSS("padding-top", "12px");
  await reload.focus();
  await expect(reload).toBeFocused();
  await page.unroute("**/assets/PairsScreen-*.js");
  await reload.click();
  await expect(page.locator(".today")).toBeVisible();
  await page.getByRole("button", { name: "Pairs", exact: false }).click();
  await expect(page.locator(".album-unit").first()).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a service-worker controlled visit keeps the default level usable offline", async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await expect(page.locator(".today")).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator(".loading")).toHaveCount(0);
  await page.getByRole("button", { name: "Me", exact: true }).click();
  await page.getByRole("button", { name: "中文", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await context.setOffline(false);
});

test("foundation editions and new recorded pronunciation are available offline", async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await expect(page.locator(".today")).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await context.setOffline(true);
  await page.locator(".level-btn").click();
  await page.locator(".level-item").filter({ hasText: "Investment products and orders" }).click();
  await expect(page.locator(".today-title")).toHaveText("stock/bond");
  const clips = await page.evaluate(async () => {
    return Promise.all(
      ["/audio/stock-us.mp3", "/audio/stock-gb.mp3"].map(async (url) => {
        const response = await fetch(url);
        return { ok: response.ok, size: (await response.arrayBuffer()).byteLength };
      }),
    );
  });
  expect(clips.every((clip) => clip.ok && clip.size > 1000)).toBe(true);
  await page.getByRole("button", { name: "Me", exact: true }).click();
  await page.getByRole("button", { name: "中文", exact: true }).click();
  await page.getByRole("button", { name: "学习", exact: true }).click();
  await expect(page.locator(".level-btn")).toContainText("投资品种与下单");
  await context.setOffline(false);
});

test("all published courses open in both languages with the network disabled", async ({ page, context }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await expect(page.locator(".today")).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await context.setOffline(true);

  for (const lang of ["en-US", "zh-CN"] as const) {
    if (lang === "zh-CN") {
      await page.getByRole("button", { name: "Me", exact: true }).click();
      await page.getByRole("button", { name: "中文", exact: true }).click();
      await page.getByRole("button", { name: "学习", exact: true }).click();
    }
    for (const pack of packRegistry.packs.filter((pack) => pack.status !== "planned")) {
      const title = lang === "zh-CN" ? pack.title : pack.titleEn;
      await page.locator(".level-btn").click();
      await page.locator(".level-item").getByText(title, { exact: true }).click();
      await expect(page.locator(".level-btn")).toContainText(title);
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page.locator(".today-title")).toBeVisible();
    }
  }
  const restoredTitle = await page.locator(".level-btn b").textContent();
  await page.reload();
  await expect(page.locator(".level-btn b")).toHaveText(restoredTitle!);
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
});

test("progress can be saved after a temporary write failure and restored from a backup", async ({
  page,
  browser,
}) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === "snapshots" && sessionStorage.getItem("fail-progress-write")) {
        throw new DOMException("Simulated storage quota", "QuotaExceededError");
      }
      return put.call(this, value, key);
    };
  });
  await page.goto("/");
  await expect(page.locator(".today")).toBeVisible();
  await page.evaluate(() => sessionStorage.setItem("fail-progress-write", "1"));
  await page.locator(".today .btn").click();
  await page.getByRole("button", { name: "Got it!", exact: true }).click();
  await page.getByRole("button", { name: "Quit lesson", exact: true }).click();
  await expect(page.locator(".tab-badge")).toBeVisible();
  const retry = page.getByRole("button", { name: "Retry saving", exact: true });
  await expect(retry).toBeVisible();
  await retry.click();
  // Wait for the failed IndexedDB transaction before lifting the quota.
  await expect(retry).toBeEnabled();
  await page.evaluate(() => sessionStorage.removeItem("fail-progress-write"));
  await retry.click();
  await expect(retry).toHaveCount(0);
  await page.reload();
  const savedCount = await page.locator(".tab-badge").textContent();
  await page.getByRole("button", { name: "Me", exact: true }).click();
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const backup = await downloadEvent;

  const restoredContext = await browser.newContext();
  try {
    const restored = await restoredContext.newPage();
    await restored.goto(page.url());
    await expect(restored.locator(".tab-badge")).toHaveCount(0);
    await restored.getByRole("button", { name: "Me", exact: true }).click();
    const imported = restored.waitForEvent("dialog");
    const upload = restored.locator(".file-btn input").setInputFiles((await backup.path())!);
    const dialog = await imported;
    expect(dialog.message()).toBe("Learning data imported.");
    await dialog.accept();
    await upload;
    await restored.reload();
    await expect(restored.locator(".tab-badge")).toHaveText(savedCount!);
    await restored.getByRole("button", { name: /^Pairs/ }).click();
    await expect(restored.getByRole("button", { name: "rally / selloff", exact: true })).toBeVisible();
  } finally {
    await restoredContext.close();
  }
});

test("album search matches both languages and aliases without revealing locked pairs", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/");
  await page.locator(".level-btn").click();
  await page.locator(".level-item").filter({ hasText: "Investment products and orders" }).click();
  await page.locator(".today .btn").click();
  await page.getByRole("button", { name: "Got it!" }).click();
  await page.locator(".icon-btn").click();
  await page.getByRole("dialog").getByRole("button", { name: "Quit lesson" }).click();
  await page.getByRole("button", { name: /^Pairs/ }).click();

  const input = page.getByRole("searchbox", { name: "Search unlocked pairs" });
  const stock = page.getByRole("button", { name: "stock / bond", exact: true });
  await input.fill("shares");
  await expect(stock).toBeVisible();
  await input.fill("股票");
  await expect(stock).toBeVisible();
  await expect(page.locator(".pcard.locked")).toHaveCount(0);

  await page
    .getByRole("group", { name: "Filter by mix-up type" })
    .getByRole("button", { name: "Opposites", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("No matching pairs");
  await page.getByRole("button", { name: "All", exact: true }).click();
  await input.fill("limit order");
  await expect(page.getByRole("status")).toContainText("No matching pairs");
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("");
  await expect(page.locator(".pcard.locked").first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test("pair cards trap keyboard focus, download PNG and return to their opener", async ({ page }) => {
  await page.goto("/");
  // Meet the first pair: open the lesson and pass its teach card.
  await page.locator(".today .btn").click();
  await page.getByRole("button", { name: "Got it!" }).click();
  await page.locator(".icon-btn").click();
  await page.getByRole("button", { name: "Pairs", exact: false }).click();
  await page.locator(".pcard:not(.locked)").first().click();
  const opener = page.getByRole("button", { name: "Make a card" });
  await opener.click();
  const dialog = page.locator("dialog.share-backdrop");
  await expect(dialog).toBeVisible();
  for (let index = 0; index < 8; index++) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  }
  const save = dialog.getByRole("button", { name: "Save image" });
  await expect(save).toBeEnabled();
  const downloading = page.waitForEvent("download");
  await save.click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/kachi-.*\.png$/);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("a missing view chunk keeps navigation available with a reload action", async ({ page }) => {
  await page.route("**/sw.js", (route) => route.abort());
  await page.route("**/assets/MeScreen-*.js", (route) => route.abort());
  await page.goto("/");
  await page.getByRole("button", { name: "Me", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("couldn’t load");
  await expect(page.getByRole("button", { name: "Reload page", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Learn", exact: true }).click();
  await expect(page.locator(".today")).toBeVisible();
});
