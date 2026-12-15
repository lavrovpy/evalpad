// The whole product with no key. The shared guard allows no host here, so any request to an
// origin other than the app's fails the test.

import { readFileSync } from "node:fs";

import {
  addTag,
  answerFor,
  commentOn,
  copiedText,
  expect,
  expectReviewed,
  exportPreview,
  fixturePath,
  fixtureText,
  goToItem,
  openItemHeading,
  openSample,
  previewText,
  queue,
  queueRow,
  queueRows,
  SAMPLE_TOTAL,
  selectText,
  tagButton,
  test,
  verdictButton,
} from "./support";

const SAMPLE_NAME = "Sample: bike shop support bot";

test("the home page offers a paste box and a sample", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Chat history" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try a sample" })).toBeVisible();
});

test("the one-minute path: sample, keys, a comment, the export", async ({ page }) => {
  const key = answerFor(1);
  const fix = "Quote the 30-day returns window from the policy, never a shorter one.";

  await openSample(page);

  await page.keyboard.press("b");
  await expect(verdictButton(page, "Bad")).toHaveAttribute("aria-pressed", "true");
  await expectReviewed(page, 1);

  await addTag(page, key.pattern);

  await commentOn(page, key.quote, key.comment, key.suggestion);
  const comment = page.getByTestId("comment");
  await expect(comment).toHaveCount(1);
  await expect(comment).toContainText(key.quote);
  await expect(comment).toContainText(key.comment);

  await page.keyboard.press("j");
  await expect(openItemHeading(page)).toHaveText("#2");
  await page.keyboard.press("g");
  await expect(openItemHeading(page)).toHaveText("#3");
  await expectReviewed(page, 2);

  await page.keyboard.press("z");
  await expectReviewed(page, 1);
  await expect(openItemHeading(page)).toHaveText("#2");
  await expect(verdictButton(page, "Good")).toHaveAttribute("aria-pressed", "false");

  await page.getByRole("link", { name: "export", exact: true }).click();
  const preview = exportPreview(page);
  await expect(preview).toContainText("#1");
  await expect(preview).toContainText(key.quote);
  await expect(preview).toContainText(key.comment);

  await page.getByRole("textbox", { name: `What should change for ${key.pattern}` }).fill(fix);
  await expect(preview).toContainText(`- Change: ${fix}`);

  await page.getByRole("button", { name: "Copy for my agent" }).click();
  await expect.poll(() => copiedText(page)).toBe(await previewText(page));

  const markdown = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Markdown" }).click();
  expect((await markdown).suggestedFilename()).toMatch(/-review\.md$/);

  const jsonDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download JSON" }).click();
  const json = await jsonDownload;
  expect(json.suggestedFilename()).toMatch(/-labels\.json$/);
  const bundle = JSON.parse(readFileSync(await json.path(), "utf8")) as {
    items: { n: number; verdict: string | null; tags: string[]; comments: { quote: string; body: string }[] }[];
  };
  const first = bundle.items.find((item) => item.n === 1);
  expect(first).toMatchObject({ verdict: "bad", tags: [key.pattern] });
  expect(first?.comments).toEqual([expect.objectContaining({ quote: key.quote, body: key.comment })]);
});

test("a bad answer in the middle of a chat is exported with the turn before it", async ({ page }) => {
  await openSample(page);
  const prompt = page.getByRole("region", { name: "Prompt" });
  const firstPrompt = await prompt.innerText();

  // #2 is the second turn of the first conversation.
  await page.keyboard.press("j");
  await expect(openItemHeading(page)).toHaveText("#2");
  const secondPrompt = await prompt.innerText();
  await page.keyboard.press("b");
  await addTag(page, "late correction");

  await page.getByRole("link", { name: "export", exact: true }).click();
  const preview = exportPreview(page);
  await expect(preview).toContainText("### #2: late correction");

  const evidence = (await previewText(page)).split("\n## Evidence\n")[1]?.split("\n## ")[0] ?? "";
  expect(evidence).toContain(`Turn 1, prompt:\n\n> ${firstPrompt}\n`);
  expect(evidence.indexOf(`> ${firstPrompt}\n`)).toBeLessThan(evidence.indexOf(`**Prompt:**\n\n> ${secondPrompt}\n`));
  await expect(preview).toContainText(
    "This input is turn 2 of its conversation, so a replay sends the turn before it first: it is quoted under #2 in the evidence.",
  );
});

test("labels, comments, the cursor and undo survive a reload", async ({ page }) => {
  const key = answerFor(1);
  await openSample(page);

  await page.keyboard.press("b");
  await addTag(page, key.pattern);
  await commentOn(page, key.quote, key.comment);
  await page.keyboard.press("j");
  await expect(openItemHeading(page)).toHaveText("#2");
  await page.keyboard.press("b");
  await expectReviewed(page, 2);

  await page.reload();
  await expect(openItemHeading(page)).toHaveText("#2");
  await expect(verdictButton(page, "Bad")).toHaveAttribute("aria-pressed", "true");
  await expectReviewed(page, 2);

  await goToItem(page, 1);
  await expect(verdictButton(page, "Bad")).toHaveAttribute("aria-pressed", "true");
  await expect(tagButton(page, key.pattern)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("comment")).toContainText(key.comment);

  // The last undoable step before the reload was marking #2 bad.
  await page.keyboard.press("z");
  await expect(openItemHeading(page)).toHaveText("#2");
  await expect(verdictButton(page, "Bad")).toHaveAttribute("aria-pressed", "false");
  await expectReviewed(page, 1);
});

test("clicking and selecting text in the response never changes the verdict", async ({ page }) => {
  await openSample(page);
  const response = page.getByRole("region", { name: "Response" });
  const pressed = () =>
    Promise.all((["Good", "Bad", "Not sure"] as const).map((name) => verdictButton(page, name).getAttribute("aria-pressed")));

  await response.click();
  await response.dblclick();
  await response.click({ clickCount: 3 });
  await selectText(page, "our return window");
  expect(await pressed()).toEqual(["false", "false", "false"]);
  await expectReviewed(page, 0);

  await page.keyboard.press("b");
  await expect(verdictButton(page, "Bad")).toHaveAttribute("aria-pressed", "true");
  await response.click();
  await response.dblclick();
  await selectText(page, "14 days from delivery");
  expect(await pressed()).toEqual(["false", "true", "false"]);
  await expectReviewed(page, 1);
});

test("keys: number keys tag, s sets aside, g clears tags, and fields swallow shortcuts", async ({ page }) => {
  await openSample(page);
  await addTag(page, "wrong policy");
  await expect(verdictButton(page, "Bad")).toHaveAttribute("aria-pressed", "true");

  // 1 on an unreviewed item applies the first tag and marks it bad; again removes the tag.
  await page.keyboard.press("j");
  await expect(openItemHeading(page)).toHaveText("#2");
  await page.keyboard.press("1");
  await expect(tagButton(page, "wrong policy")).toHaveAttribute("aria-pressed", "true");
  await expect(verdictButton(page, "Bad")).toHaveAttribute("aria-pressed", "true");
  await expectReviewed(page, 2);
  await page.keyboard.press("1");
  await expect(tagButton(page, "wrong policy")).toHaveAttribute("aria-pressed", "false");
  await expect(verdictButton(page, "Bad")).toHaveAttribute("aria-pressed", "true");

  // s parks the item and moves on; a parked item is not reviewed.
  await page.keyboard.press("j");
  await expect(openItemHeading(page)).toHaveText("#3");
  await page.keyboard.press("s");
  await expect(openItemHeading(page)).toHaveText("#4");
  await expect(page.getByRole("banner")).toContainText("1 not sure");
  await expectReviewed(page, 2);
  await page.keyboard.press("k");
  await expect(openItemHeading(page)).toHaveText("#3");
  await expect(verdictButton(page, "Not sure")).toHaveAttribute("aria-pressed", "true");
  await expect(verdictButton(page, "Good")).toHaveAttribute("aria-pressed", "false");
  await expect(verdictButton(page, "Bad")).toHaveAttribute("aria-pressed", "false");

  // g on a tagged item marks it good, which removes its tags.
  await goToItem(page, 1);
  await expect(tagButton(page, "wrong policy")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("g");
  await expect(openItemHeading(page)).toHaveText("#2");
  await page.keyboard.press("k");
  await expect(openItemHeading(page)).toHaveText("#1");
  await expect(verdictButton(page, "Good")).toHaveAttribute("aria-pressed", "true");
  await expect(tagButton(page, "wrong policy")).toHaveAttribute("aria-pressed", "false");

  // Typing in the note is text, not commands.
  await page.keyboard.press("n");
  const note = page.getByRole("textbox", { name: "What a good answer would do" });
  await expect(note).toBeFocused();
  await page.keyboard.type("be brief, quote 30 days; skip zero jokes 1");
  await expect(note).toHaveValue("be brief, quote 30 days; skip zero jokes 1");
  await expect(openItemHeading(page)).toHaveText("#1");
  await expect(verdictButton(page, "Good")).toHaveAttribute("aria-pressed", "true");
  await expect(verdictButton(page, "Bad")).toHaveAttribute("aria-pressed", "false");
  await expectReviewed(page, 2);
});

test("keys: the guide, the fields, redo and the export", async ({ page }) => {
  await openSample(page);

  // A first visit opens with the guide shown.
  const guide = page.getByRole("region", { name: "Guide" });
  await expect(guide).toBeVisible();
  await page.keyboard.press("?");
  await expect(guide).toHaveCount(0);
  await page.keyboard.press("?");
  await expect(guide).toBeVisible();
  await page.getByRole("button", { name: "Guide" }).click();
  await expect(guide).toHaveCount(0);

  await page.keyboard.press("/");
  await expect(page.getByRole("searchbox", { name: "Search" })).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("t");
  await expect(page.getByRole("textbox", { name: "New tag" })).toBeFocused();
  await page.keyboard.press("Escape");

  await page.keyboard.press("b");
  await expectReviewed(page, 1);
  await page.keyboard.press("z");
  await expectReviewed(page, 0);
  await page.keyboard.press("Shift+Z");
  await expectReviewed(page, 1);
  await expect(verdictButton(page, "Bad")).toHaveAttribute("aria-pressed", "true");

  await page.keyboard.press("e");
  await expect(exportPreview(page)).toContainText("#1");
});

test("filters and search narrow the queue", async ({ page }) => {
  await openSample(page);
  await page.keyboard.press("b");
  await goToItem(page, 5);
  await page.keyboard.press("b");
  await expectReviewed(page, 2);

  const filter = (name: string) => queue(page).getByRole("button", { name, exact: true });

  await filter("bad").click();
  await expect(filter("bad")).toHaveAttribute("aria-pressed", "true");
  await expect(queueRows(page)).toHaveCount(2);
  await expect(queueRows(page).nth(0)).toHaveAccessibleName(/^#1 /);
  await expect(queueRows(page).nth(1)).toHaveAccessibleName(/^#5 /);

  await filter("unreviewed").click();
  await expect(queueRows(page)).toHaveCount(SAMPLE_TOTAL - 2);
  await goToItem(page, 2);
  await page.keyboard.press("b");
  await expect(queueRow(page, 2)).toHaveCount(0);
  await expect(queueRows(page)).toHaveCount(SAMPLE_TOTAL - 3);
  await expect(openItemHeading(page)).toHaveText("#2");

  await filter("all").click();
  await expect(queueRows(page)).toHaveCount(SAMPLE_TOTAL);
  const search = page.getByRole("searchbox", { name: "Search" });
  await search.fill("workshop");
  await expect(queueRow(page, 4)).toBeVisible();
  await expect(queueRow(page, 1)).toHaveCount(0);
  const narrowed = await queueRows(page).count();
  expect(narrowed).toBeGreaterThan(0);
  expect(narrowed).toBeLessThan(SAMPLE_TOTAL);

  await search.fill("");
  await expect(queueRows(page)).toHaveCount(SAMPLE_TOTAL);
});

test("likely problems first ranks pushback high and hides the reason until a verdict", async ({ page }) => {
  await openSample(page);
  await expect(queueRows(page).first()).toHaveAccessibleName(/^#1 /);
  await page.getByRole("combobox", { name: "Order" }).selectOption({ label: "likely problems first" });

  // After #1 the customer wrote "thats wrong, the site says 30 days??" to an answer that also
  // apologises, and after #10 "no thats not what i asked".
  await expect(queueRows(page).nth(0)).toHaveAccessibleName(/^#1 /);
  await expect(queueRows(page).nth(1)).toHaveAccessibleName(/^#10 /);
  await queueRow(page, 10).click();
  await expect(openItemHeading(page)).toHaveText("#10");
  await expect(page.getByTestId("rank-reason")).toHaveCount(0);
  await expect(page.getByText("pushed back in the next message")).toHaveCount(0);

  await page.keyboard.press("b");
  await expect(page.getByTestId("rank-reason")).toContainText("the user pushed back in the next message");
});

test.describe("formats", () => {
  test("pasted OpenAI-style messages show a summary and open as a session", async ({ page }) => {
    await page.goto("./");
    await page.getByRole("textbox", { name: "Chat history" }).fill(fixtureText("parse/openai-messages/message-array.json"));
    await expect(page.getByTestId("parse-summary")).toHaveText("OpenAI-style messages (JSON or JSONL) · 2 items");

    await page.getByRole("button", { name: "Start review" }).click();
    await expect(openItemHeading(page)).toHaveText("#1");
    await expect(page.getByRole("region", { name: "Prompt" })).toHaveText("Name a planet.");
    await expect(page.getByRole("region", { name: "Response" })).toHaveText("Mars.");
    await expectReviewed(page, 0, 2);
  });

  test("a pasted CSV shows a summary with its warnings and opens as a session", async ({ page }) => {
    await page.goto("./");
    await page.getByRole("textbox", { name: "Chat history" }).fill(fixtureText("parse/csv/comma-quoted.csv"));
    await expect(page.getByTestId("parse-summary")).toHaveText("CSV with prompt and response columns · 3 items");

    await page.getByRole("button", { name: "Start review" }).click();
    await expect(openItemHeading(page)).toHaveText("#1");
    // The source view, where the backticks the parser kept are shown.
    await page.getByRole("button", { name: "source", exact: true }).click();
    expect(await page.getByRole("region", { name: "Response" }).innerText()).toBe(
      "Use `ls -lS`.\nThe biggest file comes first.",
    );
    await expectReviewed(page, 0, 3);
  });

  test("rows of a CSV that share a system prompt are not shown or exported as turns of one chat", async ({ page }) => {
    await page.goto("./");
    await page.getByRole("textbox", { name: "Chat history" }).fill(fixtureText("parse/csv/semicolon.csv"));
    await page.getByRole("button", { name: "Start review" }).click();
    await expect(openItemHeading(page)).toHaveText("#1");

    // #1 and #2 have the same system text and no conversation column.
    await page.keyboard.press("j");
    await expect(openItemHeading(page)).toHaveText("#2");
    const item = page.getByRole("article");
    await expect(item.getByText("system prompt", { exact: true })).toBeVisible();
    await expect(item).not.toContainText("earlier in this conversation");
    await expect(item).not.toContainText("turn 2 of");

    await page.keyboard.press("b");
    await addTag(page, "wrong sum");
    await page.getByRole("link", { name: "export", exact: true }).click();
    await expect(exportPreview(page)).toContainText("### #2: wrong sum");
    const markdown = await previewText(page);
    expect(markdown).toContain("**System prompt:**\n\n> You are a calculator.\n\n**Prompt:**\n\n> What is 3+3?\n");
    expect(markdown).not.toContain("Earlier in this conversation");
    expect(markdown).not.toContain("of its conversation");
  });

  test("a Claude Code session chosen as a file shows its summary", async ({ page }) => {
    await page.goto("./");
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Choose a file" }).click();
    await (await chooser).setFiles(fixturePath("parse/claude-code/session.jsonl"));
    await expect(page.getByTestId("parse-summary")).toHaveText("Claude Code session (JSONL) · 4 items");
    await expect(page.getByRole("button", { name: "Start review" })).toBeVisible();
  });

  test("prose with no structure shows the hint and offers a key", async ({ page }) => {
    await page.goto("./");
    await page
      .getByRole("textbox", { name: "Chat history" })
      .fill("We met at the station at noon. The train was late, so we walked along the river instead.");
    await expect(page.getByText(/No prompts and responses found/)).toBeVisible();
    await expect(page.getByTestId("parse-summary")).toHaveCount(0);
    // The top bar's key button reads "add a key" too, in lowercase.
    await page.getByRole("button", { name: "Add a key", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Model key" })).toBeVisible();
  });
});

test("saved sessions are listed with progress, and delete asks first", async ({ page }) => {
  await openSample(page);
  await page.keyboard.press("b");
  await expectReviewed(page, 1);
  await page.getByRole("link", { name: "evalpad home" }).click();

  await page.getByRole("textbox", { name: "Chat history" }).fill(fixtureText("parse/csv/comma-quoted.csv"));
  await page.getByRole("button", { name: "Start review" }).click();
  await expect(openItemHeading(page)).toHaveText("#1");
  await page.getByRole("link", { name: "evalpad home" }).click();

  const sessions = page.getByRole("list", { name: "Your sessions" });
  await expect(sessions.getByRole("listitem")).toHaveCount(2);
  const sampleRow = sessions.getByRole("listitem").filter({ has: page.getByRole("link", { name: SAMPLE_NAME }) });
  await expect(sampleRow).toContainText(`1 of ${SAMPLE_TOTAL} reviewed`);

  await sessions.getByRole("button", { name: `Delete ${SAMPLE_NAME}` }).click();
  await expect(sampleRow).toContainText("its labels and comments go too");
  await expect(sessions.getByRole("listitem")).toHaveCount(2);
  await sampleRow.getByRole("button", { name: "Delete", exact: true }).click();

  await expect(sessions.getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("link", { name: SAMPLE_NAME })).toHaveCount(0);
  await expect(sessions).toContainText("0 of 3 reviewed");
});

test("a comment can be edited, deleted, and brought back with undo", async ({ page }) => {
  const key = answerFor(1);
  const edited = "The policy says 30 days; 14 is invented.";
  await openSample(page);
  await commentOn(page, key.quote, key.comment);

  const comment = page.getByTestId("comment");
  await comment.getByRole("button", { name: "Edit comment" }).click();
  const body = page.getByRole("textbox", { name: "What is wrong here" });
  await expect(body).toHaveValue(key.comment);
  await body.fill(edited);
  await page.getByRole("button", { name: "Save comment" }).click();
  await expect(comment).toHaveCount(1);
  await expect(comment).toContainText(edited);
  await expect(comment).not.toContainText(key.comment);

  await comment.getByRole("button", { name: "Delete comment" }).click();
  await expect(comment).toHaveCount(0);

  await page.keyboard.press("z");
  await expect(comment).toHaveCount(1);
  await expect(comment).toContainText(edited);
  await expect(comment).toContainText(key.quote);
});
