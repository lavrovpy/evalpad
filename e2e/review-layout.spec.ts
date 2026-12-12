// The review screen's layout on a phone and on a desktop, and the paths around a comment that
// do not need a mouse: the keyboard path, where focus lands, and a draft that outlives a move.

import type { Locator, Page, Route } from "@playwright/test";

import { APP_NAME } from "../src/brand.ts";

import {
  addTag,
  answerFor,
  expect,
  openItemHeading,
  openSample,
  queue,
  queueRow,
  SAMPLE_TOTAL,
  selectText,
  test,
  verdictButton,
} from "./support";

const PHONE = { width: 390, height: 844 };

/** Elements wider than the window, by tag and class, so a failure names what overflows. */
async function overflowing(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const limit = window.innerWidth + 1;
    return Array.from(document.querySelectorAll<HTMLElement>("#root *"))
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.right > limit;
      })
      .map((el) => `${el.tagName.toLowerCase()}.${el.className}`);
  });
}

async function bottomOf(locator: Locator): Promise<number> {
  const box = await locator.boundingBox();
  if (!box) throw new Error("not on screen");
  return box.y + box.height;
}

test.describe("on a phone", () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

  test("the sample opens in one column that fits the screen", async ({ page }) => {
    await openSample(page);

    expect(await overflowing(page)).toEqual([]);
    await expect(page.getByText("stays in this browser")).toBeHidden();
    await expect(page.getByRole("link", { name: "source" })).toBeHidden();
    await expect(queue(page)).toBeHidden();
    await expect(page.getByText(`1 of ${SAMPLE_TOTAL}`, { exact: true })).toBeVisible();

    // The response reads in lines, not one character per line.
    const response = await page.getByRole("region", { name: "Response" }).boundingBox();
    expect(response?.width).toBeGreaterThan(300);

    const visibleKeys = await page
      .locator("kbd")
      .evaluateAll((keys) => keys.filter((key) => key.getClientRects().length > 0).length);
    expect(visibleKeys).toBe(0);
  });

  test("Bad works from the bar at the foot of the screen, wherever the page is scrolled", async ({ page }) => {
    await openSample(page);
    const bad = verdictButton(page, "Bad");
    expect(await bottomOf(bad)).toBeGreaterThan(PHONE.height - 72);

    await page.getByRole("button", { name: "Undo" }).scrollIntoViewIfNeeded();
    await expect(openItemHeading(page)).not.toBeInViewport();
    expect(await bottomOf(bad)).toBeGreaterThan(PHONE.height - 72);
    await bad.tap();
    await expect(bad).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("banner")).toContainText(`1 of ${SAMPLE_TOTAL} reviewed`);
  });

  test("the queue opens over the item and closes on the item chosen", async ({ page }) => {
    await openSample(page);
    await page.getByRole("button", { name: "Queue", exact: true }).tap();
    await expect(queue(page)).toBeVisible();
    await expect(queue(page).getByRole("searchbox", { name: "Search" })).toBeVisible();

    await queueRow(page, 5).tap();
    await expect(queue(page)).toBeHidden();
    await expect(openItemHeading(page)).toHaveText("#5");
    await expect(page.getByText(`5 of ${SAMPLE_TOTAL}`, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Queue", exact: true })).toBeFocused();
  });

  test("a comment can be added by touch", async ({ page }) => {
    const key = answerFor(1);
    await openSample(page);

    await selectText(page, key.quote);
    await page.getByRole("button", { name: "Comment", exact: true }).tap();
    await page.getByRole("textbox", { name: "What is wrong here" }).fill(key.comment);
    await page.getByRole("button", { name: "Save comment" }).tap();
    await expect(page.getByTestId("comment")).toContainText(key.comment);
  });

  test("the next item opens at its top", async ({ page }) => {
    await openSample(page);
    await page.getByRole("button", { name: "Undo" }).scrollIntoViewIfNeeded();
    await expect(openItemHeading(page)).not.toBeInViewport();

    await page.getByRole("button", { name: "Next", exact: true }).tap();
    await expect(openItemHeading(page)).toHaveText("#2");
    await expect(openItemHeading(page)).toBeInViewport();
  });
});

test.describe("on a desktop", () => {
  test("at 1440 the queue, the item and the decision rail sit side by side", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openSample(page);

    const [left, middle, right] = await Promise.all([
      queue(page).boundingBox(),
      page.getByRole("main").boundingBox(),
      page.getByRole("complementary", { name: "Decision" }).boundingBox(),
    ]);
    if (!left || !middle || !right) throw new Error("a column is not on screen");
    expect(left.x + left.width).toBeLessThanOrEqual(middle.x + 1);
    expect(middle.x + middle.width).toBeLessThanOrEqual(right.x + 1);
    expect(Math.abs(left.y - middle.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(middle.y - right.y)).toBeLessThanOrEqual(1);
    expect(left.width).toBe(300);
    expect(right.width).toBe(340);
    await expect(page.getByRole("button", { name: "Queue", exact: true })).toHaveCount(0);
  });

  test("the next item opens at its top, and a verdict on the same item does not move it", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 360 });
    await openSample(page);
    const main = page.getByRole("main");
    await main.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect(openItemHeading(page)).not.toBeInViewport();

    await page.keyboard.press("b");
    await expect(verdictButton(page, "Bad")).toHaveAttribute("aria-pressed", "true");
    await expect(openItemHeading(page)).not.toBeInViewport();

    await page.keyboard.press("j");
    await expect(openItemHeading(page)).toHaveText("#2");
    await expect(openItemHeading(page)).toBeInViewport();
  });

  test("the queue row says the verdict and the comments, not only by colour", async ({ page }) => {
    const key = answerFor(1);
    await openSample(page);
    await page.keyboard.press("b");
    await selectText(page, key.quote);
    await page.keyboard.press("c");
    await page.getByRole("textbox", { name: "What is wrong here" }).fill(key.comment);
    await page.keyboard.press("ControlOrMeta+Enter");

    await expect(queueRow(page, 1)).toHaveAccessibleName(/^#1 bad, 1 comment: /);
    await page.keyboard.press("j");
    await page.keyboard.press("s");
    await expect(queueRow(page, 2)).toHaveAccessibleName(/^#2 not sure: /);
  });

  test("the keyboard alone can comment on a whole response, and focus lands on the result", async ({ page }) => {
    await openSample(page);
    const response = page.getByRole("region", { name: "Response" });
    await response.focus();
    await expect(response).toBeFocused();
    await page.keyboard.press("c");

    const body = page.getByRole("textbox", { name: "What is wrong here" });
    await expect(body).toBeFocused();
    // The whole response is never a string a good answer must avoid word for word.
    await expect(page.getByRole("checkbox", { name: "This exact text must never appear" })).toHaveCount(0);
    await body.fill("The whole answer ignores the returns policy.");
    await page.keyboard.press("ControlOrMeta+Enter");

    const card = page.getByTestId("comment");
    await expect(card).toContainText("The whole answer ignores the returns policy.");
    await expect(card).toBeFocused();

    await card.getByRole("button", { name: "Edit comment" }).click();
    await expect(body).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(response).toBeFocused();

    await card.getByRole("button", { name: "Delete comment" }).click();
    await expect(card).toHaveCount(0);
    await expect(response).toBeFocused();
  });

  test("a comment being written survives opening another item and a reload", async ({ page }) => {
    const key = answerFor(1);
    await openSample(page);
    await selectText(page, key.quote);
    await page.keyboard.press("c");
    const body = page.getByRole("textbox", { name: "What is wrong here" });
    const suggestion = page.getByRole("textbox", { name: "What it should have said" });
    await body.fill("half a thought");
    await suggestion.fill("within 30 days");

    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(openItemHeading(page)).toHaveText("#2");
    await expect(body).toHaveCount(0);
    // The item with the draft is still reachable by key, and the restored draft does not take focus.
    await page.keyboard.press("k");
    await expect(openItemHeading(page)).toHaveText("#1");
    await expect(body).toHaveValue("half a thought");
    await expect(suggestion).toHaveValue("within 30 days");
    await expect(body).not.toBeFocused();

    await page.reload();
    await expect(openItemHeading(page)).toHaveText("#1");
    await expect(body).toHaveValue("half a thought");
    await page.getByRole("button", { name: "Save comment" }).click();
    await expect(page.getByTestId("comment")).toContainText("half a thought");
  });

  test("deleting a tag leaves focus on the tag controls", async ({ page }) => {
    await openSample(page);
    await addTag(page, "wrong policy");
    await page.getByRole("button", { name: "edit tags" }).click();
    await page.getByRole("button", { name: "Delete tag wrong policy" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByRole("button", { name: "Done" })).toBeFocused();
  });

  test("once every item is decided, the footer points to the export", async ({ page }) => {
    await openSample(page);
    const toExport = page.getByRole("button", { name: "Open the export" });
    for (let n = 1; n < SAMPLE_TOTAL; n++) {
      await page.keyboard.press(n % 5 === 0 ? "s" : "g");
      await expect(openItemHeading(page)).toHaveText(`#${n + 1}`);
    }
    await expect(toExport).toHaveCount(0);
    await page.keyboard.press("g");
    await toExport.click();
    await expect(page.getByRole("region", { name: "Export preview" })).toBeVisible();
  });

  test("key hints sit in the middle of their fields", async ({ page }) => {
    await openSample(page);
    for (const field of [page.getByRole("searchbox", { name: "Search" }), page.getByRole("textbox", { name: "New tag" })]) {
      const hint = field.locator("xpath=..").locator("kbd");
      const [fieldBox, hintBox] = await Promise.all([field.boundingBox(), hint.boundingBox()]);
      if (!fieldBox || !hintBox) throw new Error("not on screen");
      expect(Math.abs(fieldBox.y + fieldBox.height / 2 - (hintBox.y + hintBox.height / 2))).toBeLessThanOrEqual(1);
    }
  });
});

test.describe("with a key", () => {
  const MODEL = "test-model";
  const COMPLETIONS = "https://llm.test/v1/chat/completions";
  test.use({ allowedHosts: ["llm.test"] });

  /** Answers triage once in part: the batch from item 16 fails, and the one from item 1 leaves out 3 and 4. */
  async function stubTriage(page: Page): Promise<void> {
    let failed = false;
    await page.route(COMPLETIONS, async (route: Route) => {
      const headers = {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers": "*",
      };
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers });
        return;
      }
      const body = route.request().postDataJSON() as { messages: { role: string; content: string }[] };
      const user = body.messages.find((m) => m.role === "user")?.content ?? "";
      const numbers = [...user.matchAll(/^### Item (\d+)$/gm)].map(([, n]) => Number(n));
      if (numbers[0] === 16 && !failed) {
        failed = true;
        await route.fulfill({ status: 500, headers, body: "overloaded" });
        return;
      }
      const skipped = numbers[0] === 1 ? [3, 4] : [];
      const items = numbers.filter((n) => !skipped.includes(n)).map((n) => ({ n, risk: 50, reason: "" }));
      await route.fulfill({
        status: 200,
        headers,
        contentType: "application/json",
        body: JSON.stringify({
          id: "chatcmpl-1",
          object: "chat.completion",
          created: 1_797_000_000,
          model: MODEL,
          choices: [{ index: 0, message: { role: "assistant", content: JSON.stringify({ items }) }, finish_reason: "stop" }],
        }),
      });
    });
  }

  test("a ranking the model only partly returned says so, and ranks the rest on request", async ({ page, guard }) => {
    guard.allowConsoleError(/status of 500/);
    await page.addInitScript(
      ([key, value]) => window.localStorage.setItem(key, value),
      [
        `${APP_NAME}:provider`,
        JSON.stringify({ kind: "openai-compatible", apiKey: "sk-test", model: MODEL, baseUrl: "https://llm.test/v1" }),
      ] as const,
    );
    await stubTriage(page);
    await openSample(page);

    const rank = page.getByRole("button", { name: `Rank with ${MODEL}` });
    await rank.click();
    // Batch one has items 1 to 15 and the model left out 3 and 4; batch two (16 to 24) failed.
    await expect(queue(page)).toContainText(`${MODEL} ranked 13 of ${SAMPLE_TOTAL} items; the rest follow in imported order.`);
    await expect(rank).toBeFocused();

    const retry = page.getByRole("button", { name: "Rank the other 11" });
    await retry.click();
    await expect(queue(page)).toContainText(`Ordered by ${MODEL} from the first ${SAMPLE_TOTAL} items.`);
    await expect(retry).toHaveCount(0);
    await expect(rank).toBeFocused();
  });
});
