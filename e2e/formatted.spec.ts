// A Markdown response read in the formatted view, and comments that still quote it verbatim.

import type { Page } from "@playwright/test";

import { expect, selectText, test } from "./support";

const RESPONSE = [
  "In this version the gallery has **no pagination**: it loads every meme.",
  "",
  "- Which environment did you use?",
  "- Is it the main gallery or an album?",
  "",
  "---",
  "## Open questions",
  "Run `pnpm dev` and see [the docs](https://example.test/docs).",
].join("\n");

const HISTORY = JSON.stringify({
  id: "chat-1",
  title: "Gallery",
  messages: [
    { role: "user", content: "pagination on the gallery is broken" },
    { role: "assistant", content: RESPONSE },
  ],
});

async function start(page: Page): Promise<void> {
  await page.goto("./");
  await page.getByRole("textbox", { name: "Chat history" }).fill(HISTORY);
  await expect(page.getByTestId("parse-summary")).toContainText("1 item");
  await page.getByRole("button", { name: "Start review" }).click();
  await expect(page.getByRole("heading", { name: "#1", exact: true })).toBeVisible();
}

const response = (page: Page) => page.getByRole("region", { name: "Response" });

test("a formatted response hides its markers and a comment still quotes them", async ({ page }) => {
  await start(page);

  await expect(page.getByRole("button", { name: "formatted" })).toHaveAttribute("aria-pressed", "true");
  const shown = await response(page).innerText();
  expect(shown).toContain("the gallery has no pagination: it loads");
  expect(shown).not.toContain("**");
  expect(shown).not.toContain("## ");
  expect(shown).toContain("https://example.test/docs");
  await expect(response(page).locator(".md-strong")).toHaveText("no pagination");

  await selectText(page, "gallery has **no pagination**: it");
  await page.keyboard.press("c");
  await page.getByRole("textbox", { name: "What is wrong here" }).fill("Correct for this build.");
  await page.getByRole("button", { name: "Save comment" }).click();
  await expect(page.getByTestId("comment")).toContainText("gallery has **no pagination**: it");

  await page.getByRole("button", { name: "source" }).click();
  expect(await response(page).innerText()).toContain("**no pagination**");
  await page.reload();
  await expect(page.getByRole("button", { name: "source" })).toHaveAttribute("aria-pressed", "true");
});
