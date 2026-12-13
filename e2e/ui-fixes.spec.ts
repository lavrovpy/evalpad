// Fixes outside the review screen: what a delete leaves behind, two tabs on one session,
// model instructions written before the labels changed, the dialog and the toast, the
// home and export screens on a phone, and light-mode contrast.

import { readFileSync } from "node:fs";

import type { Locator, Page, Route } from "@playwright/test";

import { APP_NAME } from "../src/brand.ts";

import {
  addTag,
  answerFor,
  expect,
  expectReviewed,
  exportPreview,
  goToItem,
  openItemHeading,
  openSample,
  previewText,
  SAMPLE_TOTAL,
  test,
  verdictButton,
} from "./support";

const PHONE = { width: 390, height: 844 };
const SAMPLE_NAME = "Sample: bike shop support bot";

const sessionIdOf = (page: Page) => decodeURIComponent(new URL(page.url()).hash.split("/")[2] ?? "");
const unsavedKey = (sessionId: string) => `${APP_NAME}:unsaved:${sessionId}`;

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

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("not on screen");
  return box;
}

test("deleting a session also removes the unsaved work the page kept for it", async ({ page }) => {
  await openSample(page);
  const key = unsavedKey(sessionIdOf(page));

  // A change, then the page hidden before its save landed: the page keeps the work in
  // localStorage, and lets it go once the save lands, since the store then holds it.
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "b" }));
    window.dispatchEvent(new Event("pagehide"));
  });
  await expect.poll(() => page.evaluate((k) => window.localStorage.getItem(k), key)).toBeNull();

  // A page that really unloads loses that save, and its stash stays, quotes and all.
  await page.evaluate((k) => window.localStorage.setItem(k, JSON.stringify({ left: "by an unload" })), key);

  await page.getByRole("link", { name: `${APP_NAME} home` }).click();
  const sessions = page.getByRole("list", { name: "Your sessions" });
  await sessions.getByRole("button", { name: `Delete ${SAMPLE_NAME}` }).click();
  await sessions.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("link", { name: SAMPLE_NAME })).toHaveCount(0);

  expect(await page.evaluate((k) => window.localStorage.getItem(k), key)).toBeNull();
});

test("a tab does not write over labels another tab saved, and says so", async ({ page, context }) => {
  await openSample(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(openItemHeading(other)).toHaveText("#1");
  await other.keyboard.press("b");
  await expectReviewed(other, 1);
  // Leaving the review writes the label at once; the home list shows it landed.
  await other.getByRole("link", { name: `${APP_NAME} home` }).click();
  await expect(other.getByRole("list", { name: "Your sessions" })).toContainText(`1 of ${SAMPLE_TOTAL} reviewed`);
  await other.close();

  await page.keyboard.press("g");
  await expect(page.getByRole("alert").filter({ hasText: "changed in another tab" })).toBeVisible();

  // The other tab's label is what the session holds, after a reload too.
  await page.reload();
  await expect(openItemHeading(page)).toHaveText("#1");
  await expect(verdictButton(page, "Bad")).toHaveAttribute("aria-pressed", "true");
  await expectReviewed(page, 1);
});

test("work a tab kept on leaving does not replace labels another tab saved before it", async ({ page, context }) => {
  await openSample(page);
  const url = page.url();
  const other = await context.newPage();
  await other.goto(url);
  await expect(openItemHeading(other)).toHaveText("#1");
  await other.keyboard.press("b");
  await expectReviewed(other, 1);
  await other.getByRole("link", { name: `${APP_NAME} home` }).click();
  await expect(other.getByRole("list", { name: "Your sessions" })).toContainText(`1 of ${SAMPLE_TOTAL} reviewed`);

  // This tab marks #1 good and is hidden before its save runs, so it keeps the work in
  // localStorage, unaware that the other tab already saved.
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "g" }));
    window.dispatchEvent(new Event("pagehide"));
  });
  await expect(page.getByRole("alert").filter({ hasText: "changed in another tab" })).toBeVisible();

  await other.goto(url);
  await expect(openItemHeading(other)).toHaveText("#1");
  await expect(verdictButton(other, "Bad")).toHaveAttribute("aria-pressed", "true");
  await expectReviewed(other, 1);
});

test.describe("with a key", () => {
  const MODEL = "test-model";
  test.use({ allowedHosts: ["llm.test"] });

  /** The instructions a model writes for #1 and #5, both bad when it writes them. */
  async function stubInstructions(page: Page): Promise<void> {
    const shipping = answerFor(5).quote;
    await page.route("https://llm.test/v1/chat/completions", async (route: Route) => {
      const headers = {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers": "*",
      };
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers });
        return;
      }
      const draft = {
        instructions: [
          { title: "Follow the rules", change: "Quote the policy and keep to three sentences.", where: "x", items: [1, 5] },
          { title: "Cut the filler", change: "Answer the shipping question in one sentence.", where: "x", items: [5] },
        ],
        eval_cases: [
          { item: 1, intent: "Says the helmet can go back.", must: [], must_not: [], forbidden_strings: [] },
          { item: 5, intent: "Gives the shipping cost.", must: [], must_not: [], forbidden_strings: [shipping] },
        ],
      };
      await route.fulfill({
        status: 200,
        headers,
        contentType: "application/json",
        body: JSON.stringify({
          id: "chatcmpl-1",
          object: "chat.completion",
          created: 1_797_000_000,
          model: MODEL,
          choices: [{ index: 0, message: { role: "assistant", content: JSON.stringify(draft) }, finish_reason: "stop" }],
        }),
      });
    });
  }

  test("instructions written before a label changed are checked again before they are exported", async ({ page }) => {
    await page.addInitScript(
      ([key, value]) => window.localStorage.setItem(key, value),
      [
        `${APP_NAME}:provider`,
        JSON.stringify({ kind: "openai-compatible", apiKey: "sk-test", model: MODEL, baseUrl: "https://llm.test/v1" }),
      ] as const,
    );
    await stubInstructions(page);
    await openSample(page);
    // A tag gives #1 a reason, so its eval case passes the check; #5 is bad with none.
    await addTag(page, "too long");
    await goToItem(page, 5);
    await page.keyboard.press("b");
    await expectReviewed(page, 2);

    await page.getByRole("link", { name: "export", exact: true }).click();
    await page.getByRole("button", { name: `Write instructions with ${MODEL}` }).click();
    const preview = exportPreview(page);
    await expect(preview).toContainText("- Justified by: #1, #5");

    // The reviewer then decides #5 was fine after all.
    await page.getByRole("link", { name: "review", exact: true }).click();
    await goToItem(page, 5);
    await page.keyboard.press("g");
    await page.getByRole("link", { name: "export", exact: true }).click();
    await page.getByRole("button", { name: `written by ${MODEL}` }).click();

    await expect(preview).toContainText(
      `The labels changed after ${MODEL} wrote these instructions, so the app checked them again against the current labels.`,
    );
    const markdown = await previewText(page);
    expect(markdown).toMatch(/^- Justified by: #1$/m);
    expect(markdown).not.toContain("Cut the filler");
    expect(markdown).not.toContain("case-005");

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download JSON" }).click();
    const bundle = JSON.parse(readFileSync(await (await download).path(), "utf8")) as {
      labelsChangedAfterInstructions?: boolean;
      instructions: { items: number[] }[];
      evalCases: { fromItem: number }[];
    };
    expect(bundle.labelsChangedAfterInstructions).toBe(true);
    expect(bundle.instructions.map((i) => i.items)).toEqual([[1]]);
    expect(bundle.evalCases.map((c) => c.fromItem)).toEqual([1]);
  });
});

test("the key dialog stays open when a text selection ends outside it", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("banner").getByRole("button", { name: "add a key" }).click();
  const dialog = page.getByRole("dialog", { name: "Model key" });
  const key = dialog.getByLabel("API key", { exact: true });
  await key.fill("sk-typed-but-not-saved");

  const field = await boxOf(key);
  await page.mouse.move(field.x + field.width - 8, field.y + field.height / 2);
  await page.mouse.down();
  await page.mouse.move(8, 8, { steps: 4 });
  await page.mouse.up();
  await expect(dialog).toBeVisible();
  await expect(key).toHaveValue("sk-typed-but-not-saved");

  // A click that starts and ends on the backdrop still closes it.
  await page.mouse.click(8, 8);
  await expect(dialog).toBeHidden();
});

test("the undo toast stays while the pointer or the focus is on it", async ({ page }) => {
  await page.clock.install();
  await openSample(page);
  await page.keyboard.press("b");
  const toast = page.locator(".toast");
  const undo = toast.getByRole("button", { name: "Undo" });
  await expect(undo).toBeVisible();

  await undo.hover();
  await page.clock.fastForward(10_000);
  await expect(undo).toBeVisible();

  await page.mouse.move(8, 8);
  await undo.focus();
  await page.clock.fastForward(10_000);
  await expect(undo).toBeVisible();

  await undo.blur();
  await page.clock.fastForward(10_000);
  await expect(toast).toHaveCount(0);
});

test("the lower sections of the home page leave the same room under each eyebrow", async ({ page }) => {
  await page.goto("./");
  const gaps: number[] = [];
  for (const name of ["How it works", "Where your text goes", "Reads without a key"]) {
    const heading = page.getByRole("heading", { level: 2, name });
    const next = heading.locator("xpath=following-sibling::*[1]");
    const [above, below] = await Promise.all([boxOf(heading), boxOf(next)]);
    gaps.push(Math.round(below.y - (above.y + above.height)));
  }
  expect(gaps[0]).toBeGreaterThanOrEqual(12);
  expect(new Set(gaps).size).toBe(1);
});

test("the built page runs only its own scripts, and its inline theme script is one of them", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("./");
  const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
  expect(policy).toMatch(/script-src 'self' 'sha256-[A-Za-z0-9+/=]+'/);
  // The theme is set by the inline script before first paint: a blocked script leaves it unset.
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("in light mode the primary button, small grey text, fields and the focus ring are readable", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("./");
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", "dark");
  // A key press, so the first link shows the focus ring.
  await page.keyboard.press("Tab");

  const ratios = await page.evaluate(() => {
    const rgb = (value: string) => (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const luminance = ([r = 0, g = 0, b = 0]: number[]) => {
      const [lr = 0, lg = 0, lb = 0] = [r, g, b].map((c) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
    };
    const ratio = (a: string, b: string) => {
      const [hi, lo] = [luminance(rgb(a)), luminance(rgb(b))].sort((x, y) => y - x);
      return Math.round((((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05)) * 100) / 100;
    };
    const style = (el: Element | null) => {
      if (!el) throw new Error("missing element");
      return getComputedStyle(el);
    };
    const page = style(document.body).backgroundColor;
    const primary = style(document.querySelector(".btn-primary"));
    const field = style(document.querySelector("textarea.field"));
    const eyebrow = style(document.querySelector(".eyebrow"));
    return {
      primaryText: ratio(primary.color, primary.backgroundColor),
      eyebrowOnPage: ratio(eyebrow.color, page),
      fieldEdge: ratio(field.borderTopColor, field.backgroundColor),
      focusRing: ratio(style(document.activeElement).outlineColor, page),
    };
  });

  expect(ratios.primaryText).toBeGreaterThanOrEqual(4.5);
  expect(ratios.eyebrowOnPage).toBeGreaterThanOrEqual(4.5);
  expect(ratios.fieldEdge).toBeGreaterThanOrEqual(3);
  expect(ratios.focusRing).toBeGreaterThanOrEqual(3);
});

test.describe("on a phone", () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

  test("the home page fits: the steps stack and the input buttons wrap", async ({ page }) => {
    await page.goto("./");
    await expect(page.getByRole("button", { name: "Try a sample" })).toBeVisible();

    expect(await overflowing(page)).toEqual([]);
    const steps = page.getByRole("heading", { level: 2, name: "How it works" }).locator("xpath=following-sibling::ol/li");
    await expect(steps).toHaveCount(3);
    const boxes = await Promise.all([0, 1, 2].map((i) => boxOf(steps.nth(i))));
    expect(new Set(boxes.map((b) => Math.round(b.x))).size).toBe(1);
    expect(boxes[1]?.y).toBeGreaterThan((boxes[0]?.y ?? 0) + (boxes[0]?.height ?? 0) - 1);
  });

});

test.describe("on a narrow window", () => {
  test("the export fits: the actions wrap and the preview scrolls inside its panel", async ({ page }) => {
    // Labelled at desktop size, where the queue is a column, then narrowed.
    await openSample(page);
    for (const n of [1, 5, 9]) {
      await goToItem(page, n);
      await page.keyboard.press("b");
    }
    await expectReviewed(page, 3);
    await page.setViewportSize(PHONE);
    await page.getByRole("link", { name: "export", exact: true }).click();
    const preview = exportPreview(page);
    await expect(preview).toContainText("#9");

    expect(await overflowing(page)).toEqual([]);
    for (const name of ["Copy for my agent", "Download Markdown", "Copy JSON", "Download JSON"]) {
      const box = await boxOf(page.getByRole("button", { name }));
      expect(box.x + box.width, name).toBeLessThanOrEqual(PHONE.width);
    }
    await preview.scrollIntoViewIfNeeded();
    expect((await boxOf(preview)).height).toBeLessThan(PHONE.height);
    expect(await preview.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  });
});
