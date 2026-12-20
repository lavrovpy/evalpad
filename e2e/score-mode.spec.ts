// Score mode: a round of sentences scored 1 to 4 with the keyboard, and the scores file it exports.

import type { Page } from "@playwright/test";

import { copiedText, expect, openItemHeading, queueRow, test } from "./support";

const HIDDEN = "hedges every claim twice";

const ROUND = JSON.stringify({
  kind: "evalpad.scoring/v1",
  round: "2026-12-20-r1",
  scale: { min: 1, max: 4, labels: { "1": "not me", "2": "off", "3": "close", "4": "me" } },
  instructions: "Would you write this sentence, in this context?",
  items: [
    { id: "s1", text: "Short answer: no, not before Friday.", context: "Replying to a teammate", hypothesis: "leads with the verdict" },
    { id: "s2", text: "I reckon it might perhaps work out.", hypothesis: HIDDEN },
    { id: "s3", text: "Ship it.", context: "A review comment" },
  ],
});

/** The open sentence's place in the round: "2 / 8". */
const heading = (page: Page) => page.getByRole("heading", { level: 2, name: /^\d+ \/ \d+$/ });
const scoreButton = (page: Page, name: string) =>
  page.getByRole("group", { name: "Score" }).getByRole("button", { name, exact: true });
const expectScored = (page: Page, scored: number) =>
  expect(page.getByRole("banner")).toContainText(`${scored} of 3 scored`);

test("a round is scored with 1 to 4, commented with c, undone with z, and kept across a reload", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("textbox", { name: "Chat history" }).fill(ROUND);
  await expect(page.getByTestId("parse-summary")).toContainText("evalpad scoring round (JSON) · 3 items");
  await expect(page.getByRole("textbox", { name: "Failure tags" })).toHaveCount(0);
  await page.getByRole("button", { name: "Start scoring" }).click();

  await expect(heading(page)).toHaveText("1 / 3");
  await expect(page.getByTestId("score-context")).toHaveText("Replying to a teammate");
  await expect(page.getByRole("region", { name: "Sentence" })).toContainText("Short answer: no, not before Friday.");
  await expect(page.getByTestId("score-instructions")).toHaveText("Would you write this sentence, in this context?");
  // The guess a sentence tests never reaches the page.
  await expect(page.locator("body")).not.toContainText("leads with the verdict");

  await page.keyboard.press("3");
  await expect(heading(page)).toHaveText("2 / 3");
  await expectScored(page, 1);
  await expect(page.locator("body")).not.toContainText(HIDDEN);

  // c needs no selection here: it comments on the whole sentence.
  await page.keyboard.press("c");
  await page.getByRole("textbox", { name: "What is wrong here" }).fill("Two hedges in one sentence.");
  await page.getByRole("button", { name: "Save comment" }).click();
  await expect(page.getByTestId("comment")).toContainText("Two hedges in one sentence.");

  await page.keyboard.press("1");
  await expect(heading(page)).toHaveText("3 / 3");
  await expectScored(page, 2);

  await page.keyboard.press("z");
  await expect(heading(page)).toHaveText("2 / 3");
  await expect(scoreButton(page, "1 not me")).toHaveAttribute("aria-pressed", "false");
  await expectScored(page, 1);

  await page.keyboard.press("2");
  await expect(heading(page)).toHaveText("3 / 3");
  await expectScored(page, 2);

  // Outside the scale, and the verdict keys, do nothing.
  await page.keyboard.press("5");
  await expect(page.getByText("Scores run from 1 to 4.")).toBeVisible();
  await page.keyboard.press("g");
  await expectScored(page, 2);

  await page.reload();
  await expect(heading(page)).toHaveText("3 / 3");
  await expectScored(page, 2);
  await queueRow(page, 2).click();
  await expect(heading(page)).toHaveText("2 / 3");
  await expect(scoreButton(page, "2 off")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("comment")).toContainText("Two hedges in one sentence.");
  await expect(queueRow(page, 1)).toHaveAccessibleName(/^#1 scored 3: /);
});

test("the export holds the scored items by the round's ids, and nothing else of the round", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("textbox", { name: "Chat history" }).fill(ROUND);
  await page.getByRole("button", { name: "Start scoring" }).click();
  await expect(heading(page)).toHaveText("1 / 3");

  await page.keyboard.press("4");
  await expect(heading(page)).toHaveText("2 / 3");
  await page.keyboard.press("c");
  await page.getByRole("textbox", { name: "What is wrong here" }).fill("Not how I talk.");
  await page.getByRole("button", { name: "Save comment" }).click();
  await page.keyboard.press("1");
  await expectScored(page, 2);

  await page.keyboard.press("e");
  await expect(page.getByText("1 sentence is not scored and left out of the file.")).toBeVisible();
  await page.getByRole("button", { name: "Copy for my agent" }).click();
  await expect.poll(() => copiedText(page)).toBeTruthy();

  const copied = (await copiedText(page)) ?? "";
  expect(copied).not.toContain(HIDDEN);
  expect(copied).not.toContain("null");
  const file = JSON.parse(copied) as Record<string, unknown>;
  expect(file).toEqual({
    kind: "evalpad.scores/v1",
    round: "2026-12-20-r1",
    scoredAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/) as unknown,
    scores: [
      { id: "s1", score: 4 },
      { id: "s2", score: 1, comment: "Not how I talk." },
    ],
  });
});

test("the scoring sample opens from the home screen, apart from the review sample", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Try a scoring round" }).click();
  await expect(heading(page)).toHaveText("1 / 8");
  await expect(page.locator("body")).not.toContainText("Opens with what the change does");
  await page.keyboard.press("4");
  await expect(heading(page)).toHaveText("2 / 8");

  await page.getByRole("link", { name: "evalpad home" }).click();
  await page.getByRole("button", { name: "Try a sample" }).click();
  await expect(openItemHeading(page)).toHaveText("#1");

  await page.getByRole("link", { name: "evalpad home" }).click();
  await page.getByRole("button", { name: "Try a scoring round" }).click();
  await expect(heading(page)).toHaveText("2 / 8");
  await expect(page.getByRole("banner")).toContainText("1 of 8 scored");
});
