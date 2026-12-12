import { expect, test } from "@playwright/test";

test("the first tab can load a new view and decode offline media without reloading", async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await expect(page.locator(".today")).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  // An active worker alone is not enough. This original tab needs a controller.
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await context.setOffline(true);
  await page.getByRole("button", { name: "Pairs", exact: false }).click();
  await expect(page.locator(".album-unit").first()).toBeVisible();

  // Use media from another course so the initial page cannot warm the HTTP cache.
  const media = await page.evaluate(async () => {
    const image = new Image();
    image.src = "/art/option-chain@128.webp";
    await image.decode();
    const audio = new Audio();
    const loaded = new Promise<void>((resolve, reject) => {
      audio.onloadeddata = () => resolve();
      audio.onerror = () => reject(new Error("Could not decode the offline recording"));
    });
    audio.preload = "auto";
    audio.src = "/audio/option-chain-us.mp3";
    await loaded;
    return { width: image.naturalWidth, duration: audio.duration };
  });
  expect(media.width).toBe(128);
  expect(media.duration).toBeGreaterThan(0);
});
