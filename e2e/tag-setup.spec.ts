// Failure tags a session starts with, or gains in edit mode, without marking an item.

import type { Page } from "@playwright/test";

import { expect, expectReviewed, tagButton, test } from "./support";

const HISTORY = JSON.stringify({
  id: "chat-1",
  title: "Gallery",
  messages: [
    { role: "user", content: "pagination on the gallery is broken" },
    { role: "assistant", content: "In this version the gallery has no pagination: it loads every meme." },
  ],
});

const TAGS = ["wrong fact", "should have said it cannot tell", "too long"];

/** From the home screen; `fromReview` goes there by the app's link, so the last save is not cut off. */
async function startWith(page: Page, tags: string[] | null, fromReview = false): Promise<void> {
  if (fromReview) await page.getByRole("link", { name: "evalpad home" }).click();
  else await page.goto("./");
  await page.getByRole("textbox", { name: "Chat history" }).fill(HISTORY);
  await expect(page.getByTestId("parse-summary")).toContainText("1 item");
  if (tags) await page.getByRole("textbox", { name: "Failure tags" }).fill(tags.join("\n"));
  await page.getByRole("button", { name: "Start review" }).click();
  await expect(page.getByRole("heading", { name: "#1", exact: true })).toBeVisible();
}

test("a session starts with the tags typed on the start form, in key order, on no item", async ({ page }) => {
  await startWith(page, TAGS);

  for (const [index, name] of TAGS.entries()) {
    await expect(tagButton(page, name)).toHaveAttribute("aria-keyshortcuts", String(index + 1));
    await expect(tagButton(page, name)).toHaveAttribute("aria-pressed", "false");
  }
  await expectReviewed(page, 0, 1);

  await page.getByRole("button", { name: "edit tags" }).click();
  const newTag = page.getByRole("textbox", { name: "New tag" });
  await newTag.fill("off-topic task done");
  await newTag.press("Enter");
  await expect(newTag).toBeFocused();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(tagButton(page, "off-topic task done")).toHaveAttribute("aria-pressed", "false");
  await expectReviewed(page, 0, 1);

  await startWith(page, null, true);
  for (const name of [...TAGS, "off-topic task done"]) await expect(tagButton(page, name)).toBeVisible();
});
