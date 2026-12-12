import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";

async function backup(page: Page) {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const file = await download;
  return JSON.parse(await readFile((await file.path())!, "utf8"));
}

test("a bilingual preview teaches the contrast without unlocking the pair", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Hear rally", exact: true }).click();
  await expect(page.locator(".today-copy")).toContainText("Prices move");
  await page.getByRole("button", { name: "Hear selloff", exact: true }).click();
  await expect(page.locator(".today-copy")).toContainText("Everyone sells");
  await page.getByRole("button", { name: "中文", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await expect(page.locator(".duo-card[aria-pressed=true]")).toHaveCount(0);
  await page.getByRole("button", { name: "词对", exact: true }).click();
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  await page.locator(".album-start .btn").click();
  await expect(page.locator(".twin")).toHaveCount(2);
  await expect(page.locator(".example")).toHaveCount(2);
});

test("keyboard actions respect focused controls, hints and the quit dialog", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  await page.locator(".today .btn").click();
  const speak = page.locator(".speak").first();
  await speak.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".twin-term").first()).toHaveText("rally");
  while (await page.locator(".teach").count()) await page.locator(".lesson-foot .btn").click();
  await expect(page.locator(".question")).toBeVisible();
  await page.keyboard.press("1");
  const first = page.locator(".opt").first();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  const quit = page.locator(".lesson-top .icon-btn");
  await quit.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("2");
  await dialog.getByRole("button", { name: "Keep going" }).press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(quit).toBeFocused();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Hint", exact: true }).press("Enter");
  await expect(page.getByRole("note")).toBeInViewport({ ratio: 0.95 });
  await page.keyboard.press("Enter");
  await expect(page.locator(".feedback .btn")).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".opt.good")).toBeInViewport({ ratio: 0.95 });
});

test("a pending course selection cannot take over a lesson after closing the picker", async ({ page }) => {
  await page.route("**/sw.js", (r) => r.abort());
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/assets/course-*.js", async (r) => {
    await hold;
    await r.continue();
  });
  await page.goto("/");
  await page.locator(".level-btn").click();
  const other = page.locator(".level-item").filter({ hasText: "Bonds and rates" });
  await other.click();
  await expect(other.getByRole("status")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.locator(".today .btn").click();
  const loaded = page.waitForResponse("**/assets/course-*.js");
  release();
  await (await loaded).finished();
  await page.locator(".lesson-top .icon-btn").click();
  await expect(page.locator(".level-btn")).toContainText("Read the front page");
  await expect(page.locator(".today-title")).toHaveText("slump/rebound");
});

test("replacing progress allows inspection, cancellation, and a confirmed restore", async ({ page }) => {
  await page.goto("/");
  await page.locator(".today .btn").click();
  await page.locator(".lesson-top .icon-btn").click();
  await page.getByRole("button", { name: "Me", exact: true }).click();
  const original = await backup(page);
  const file = {
    name: "saved.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        ...original,
        learnerState: { ...original.learnerState, xp: 420 },
      }),
    ),
  };
  const input = page.locator(".file-btn input");
  await input.setInputFiles(file);
  const dialog = page.getByRole("dialog", { name: "Replace progress" });
  await expect(dialog.getByRole("table")).toContainText("420");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect((await backup(page)).learnerState).toEqual(original.learnerState);
  await input.setInputFiles(file);
  page.once("dialog", (d) => d.accept());
  await dialog.getByRole("button", { name: "Replace progress" }).click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Me", exact: true }).click();
  expect((await backup(page)).learnerState.xp).toBe(420);
});

test("a stale tab can export its work but cannot erase a newer lesson", async ({ page, context }) => {
  await page.goto("/");
  await expect(page.locator(".today")).toBeVisible();
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.locator(".today")).toBeVisible();
  await page.locator(".today .btn").click();
  await page.locator(".lesson-foot .btn").click();
  await page.locator(".lesson-top .icon-btn").click();
  await expect(page.locator(".tab-badge")).toHaveText("2");
  await other.locator(".today .btn").click();
  await other.locator(".lesson-top .icon-btn").click();
  await expect(other.getByRole("alert")).toContainText("Another tab");
  await other.getByRole("button", { name: "Me", exact: true }).click();
  expect((await backup(other)).learnerState.seenConceptIds).toHaveLength(2);
  await other.reload();
  await expect(other.locator(".tab-badge")).toHaveText("2");
  await expect(other.getByRole("alert")).toHaveCount(0);
});

test("the first selection does not discard time spent reading the question", async ({ page }) => {
  await page.goto("/");
  await page.locator(".today .btn").click();
  while (await page.locator(".teach").count()) await page.locator(".lesson-foot .btn").click();
  await expect(page.locator(".question")).toBeVisible();
  // Move only this tab's monotonic clock forward, avoiding a real-time sleep.
  await page.evaluate(() => {
    const clock = performance.now.bind(performance);
    performance.now = () => clock() + 8000;
  });
  await page.keyboard.press("1");
  await page.keyboard.press("2");
  await page.keyboard.press("Enter");
  await expect(page.locator(".feedback")).toBeVisible();
  await page.locator(".lesson-top .icon-btn").click();
  await page.getByRole("dialog").getByRole("button", { name: "Quit lesson" }).click();
  await page.getByRole("button", { name: "Me", exact: true }).click();
  const snapshot = (await backup(page)).learnerState;
  expect(snapshot.attempts).toHaveLength(1);
  expect(snapshot.attempts[0].latencyMs).toBeGreaterThanOrEqual(8000);
  await page.getByRole("button", { name: "Pairs", exact: true }).click();
  await page.getByRole("button", { name: "Unlocked", exact: true }).click();
  await expect(page.locator(".pcard")).toHaveCount(2);
  await expect(page.locator(".pcard.locked")).toHaveCount(0);
});
