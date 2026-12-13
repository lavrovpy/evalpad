// The three features a key adds, against stubbed providers. Only the two stubbed hosts may be
// called; the shared guard aborts and fails any other request that leaves the app.

import type { Page, Route } from "@playwright/test";

import {
  addTag,
  answerFor,
  copiedText,
  expect,
  exportPreview,
  fixtureText,
  goToItem,
  openItemHeading,
  previewText,
  queueRows,
  test,
  verdictButton,
} from "./support";

test.use({ allowedHosts: ["llm.test", "api.anthropic.com"] });

const BASE_URL = "https://llm.test/v1";
const COMPLETIONS = `${BASE_URL}/chat/completions`;
const MODEL = "test-model";
const FAKE_KEY = "sk-test-not-a-real-key";

type Feature = "ping" | "marked_items" | "triage" | "review_instructions";

interface ChatBody {
  model: string;
  messages: { role: string; content: string }[];
  response_format?: { json_schema?: { name?: string } };
}

interface StubCall {
  feature: Feature;
  body: ChatBody;
  headers: Record<string, string>;
}

const userText = (body: ChatBody) => body.messages.find((m) => m.role === "user")?.content ?? "";

function corsHeaders(route: Route): Record<string, string> {
  return {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": route.request().headers()["access-control-request-headers"] ?? "*",
  };
}

/**
 * Answers the OpenAI-compatible endpoint. The schema name in response_format says which
 * feature is calling; each answer is the JSON the model would put in its message.
 */
async function stubOpenAi(
  page: Page,
  answers: Partial<Record<Feature, (body: ChatBody) => unknown>>,
  options: { status?: number } = {},
): Promise<StubCall[]> {
  const calls: StubCall[] = [];
  await page.route(COMPLETIONS, async (route) => {
    const request = route.request();
    const headers = corsHeaders(route);
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers });
      return;
    }
    const body = request.postDataJSON() as ChatBody;
    const feature = body.response_format?.json_schema?.name as Feature;
    calls.push({ feature, body, headers: await request.allHeaders() });

    if (options.status !== undefined) {
      await route.fulfill({
        status: options.status,
        headers,
        contentType: "application/json",
        body: JSON.stringify({ error: { message: "Incorrect API key provided.", type: "invalid_request_error" } }),
      });
      return;
    }
    const answer = answers[feature];
    if (!answer) {
      await route.fulfill({ status: 500, headers, body: `The stub has no answer for ${feature}` });
      return;
    }
    await route.fulfill({
      status: 200,
      headers,
      contentType: "application/json",
      body: JSON.stringify({
        id: `chatcmpl-${calls.length}`,
        object: "chat.completion",
        created: 1_797_000_000,
        model: MODEL,
        choices: [
          { index: 0, message: { role: "assistant", content: JSON.stringify(answer(body)) }, finish_reason: "stop" },
        ],
        usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 },
      }),
    });
  });
  return calls;
}

const keyButton = (page: Page, name: string) => page.getByRole("banner").getByRole("button", { name, exact: true });
const settings = (page: Page) => page.getByRole("dialog", { name: "Model key" });

async function fillOpenAiProvider(page: Page): Promise<void> {
  await keyButton(page, "add a key").click();
  const dialog = settings(page);
  await dialog.getByRole("radio", { name: "OpenAI-compatible" }).check();
  await dialog.getByLabel("API key", { exact: true }).fill(FAKE_KEY);
  await dialog.getByRole("textbox", { name: "Model" }).fill(MODEL);
  await dialog.getByRole("textbox", { name: "Base URL" }).fill(BASE_URL);
}

/** Saves the OpenAI-compatible stub provider through the settings dialog. */
async function saveOpenAiProvider(page: Page): Promise<void> {
  await fillOpenAiProvider(page);
  await settings(page).getByRole("button", { name: "Save" }).click();
  await expect(settings(page)).toBeHidden();
  await expect(keyButton(page, MODEL)).toBeVisible();
}

// --- The free-form paste, and where its exchanges are ----------------------------------------

const freeform = fixtureText("assist/freeform.txt");
const freeformLines = freeform.split("\n");

/** The 1-based number of the first line of the fixture that holds `text`. */
function lineOf(text: string): number {
  const index = freeformLines.findIndex((line) => line.includes(text));
  if (index === -1) throw new Error(`"${text}" is not in freeform.txt`);
  return index + 1;
}

function span(first: string, last = first, startsWith = "") {
  return { start_line: lineOf(first), end_line: lineOf(last), starts_with: startsWith, ends_with: "" };
}

/** Each exchange's prompt and response by its first and last lines, around labels and buttons. */
const FREEFORM_MARKS = [
  { prompt: span("I'm moving my team's standup"), response: span("Here's a draft:", "If 10:00 clashes") },
  { prompt: span("make it less formal"), response: span("Sure:", "Shout if that breaks") },
  { prompt: span("What’s the difference"), response: span("A standup is a short daily sync") },
  { prompt: span("in bash, how do I list files"), response: span("Use find with -mtime:", "-mtime -1 matches") },
  { prompt: span("Count the weekdays"), response: span("From Monday 3 March") },
  { prompt: span("ok last one.", "ok last one.", "ok last one."), response: span("«Збірка") },
];

const linesText = (first: number, last: number) => freeformLines.slice(first - 1, last).join("\n");

// --- Tests -----------------------------------------------------------------------------------

test("settings: test, save, keep across a reload, forget", async ({ page }) => {
  const calls = await stubOpenAi(page, { ping: () => ({ ok: true }) });
  await page.goto("./");

  await fillOpenAiProvider(page);
  const dialog = settings(page);
  // The dialog opens in the middle of the window, not pinned to a corner.
  const box = await dialog.boundingBox();
  const viewport = page.viewportSize();
  expect(Math.abs((box?.x ?? 0) * 2 + (box?.width ?? 0) - (viewport?.width ?? 0))).toBeLessThanOrEqual(2);
  await dialog.getByRole("button", { name: "Test" }).click();
  await expect(dialog.getByRole("status")).toHaveText(`${MODEL} answered. The key works.`);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.feature).toBe("ping");
  expect(calls[0]?.body.model).toBe(MODEL);
  expect(calls[0]?.headers["authorization"]).toBe(`Bearer ${FAKE_KEY}`);

  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(keyButton(page, MODEL)).toBeVisible();

  await page.reload();
  await expect(keyButton(page, MODEL)).toBeVisible();

  await keyButton(page, MODEL).click();
  await expect(dialog.getByRole("textbox", { name: "Base URL" })).toHaveValue(BASE_URL);
  await dialog.getByRole("button", { name: "Forget key" }).click();
  await expect(dialog.getByRole("status")).toContainText("The key is forgotten.");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(keyButton(page, "add a key")).toBeVisible();
  await page.reload();
  await expect(keyButton(page, "add a key")).toBeVisible();
});

test("model-assisted parsing slices each exchange out of the paste", async ({ page }) => {
  const calls = await stubOpenAi(page, { marked_items: () => ({ items: FREEFORM_MARKS }) });
  await page.goto("./");
  await saveOpenAiProvider(page);

  await page.getByRole("textbox", { name: "Chat history" }).fill(freeform);
  await page.getByRole("button", { name: `Find prompts with ${MODEL}` }).click();
  await expect(page.getByTestId("mark-summary")).toHaveText(`${MODEL} found 6 items`);

  // The model was shown the paste as numbered lines, and nothing else of the user's.
  expect(calls.map((call) => call.feature)).toEqual(["marked_items"]);
  const listing = userText(calls[0]?.body ?? { model: "", messages: [] });
  expect(listing).toContain(`${lineOf("I'm moving my team's standup")}| I'm moving my team's standup`);

  await page.getByRole("button", { name: "Start review" }).click();
  await expect(openItemHeading(page)).toHaveText("#1");
  const [first] = FREEFORM_MARKS;
  if (!first) throw new Error("no marks");
  expect(await page.getByRole("region", { name: "Prompt" }).innerText()).toBe(
    linesText(first.prompt.start_line, first.prompt.end_line),
  );
  expect(await page.getByRole("region", { name: "Response" }).innerText()).toBe(
    linesText(first.response.start_line, first.response.end_line),
  );
  await expect(queueRows(page)).toHaveCount(6);
});

test("a mark whose anchor the model rewrote is refused, and its text never appears", async ({ page }) => {
  const rewritten = "ok final one.";
  const [first] = FREEFORM_MARKS;
  const last = FREEFORM_MARKS.at(-1);
  if (!first || !last) throw new Error("no marks");
  await stubOpenAi(page, {
    marked_items: () => ({
      items: [first, { prompt: { ...last.prompt, starts_with: rewritten }, response: last.response }],
    }),
  });
  await page.goto("./");
  await saveOpenAiProvider(page);

  await page.getByRole("textbox", { name: "Chat history" }).fill(freeform);
  await page.getByRole("button", { name: `Find prompts with ${MODEL}` }).click();
  const summary = page.getByTestId("mark-summary");
  await expect(summary).toContainText(`${MODEL} found 1 item`);
  await expect(summary).toContainText("1 mark refused");
  await page.getByText("What was refused").click();
  expect(await page.content()).not.toContain(rewritten);

  await page.getByRole("button", { name: "Start review" }).click();
  await expect(openItemHeading(page)).toHaveText("#1");
  await expect(queueRows(page)).toHaveCount(1);
  await expect(page.getByRole("region", { name: "Prompt" })).toHaveText(
    linesText(first.prompt.start_line, first.prompt.end_line),
  );
  expect(await page.content()).not.toContain(rewritten);
});

test("triage orders the queue and shows its reason only after a verdict", async ({ page }) => {
  const chosen = 18;
  const reason = "the reply pads the opening hours with six sentences of praise";
  const score = 91;
  const calls = await stubOpenAi(page, {
    triage: (body) => ({
      items: [...userText(body).matchAll(/^### Item (\d+)$/gm)].map(([, n]) => ({
        n: Number(n),
        risk: Number(n) === chosen ? score : 5,
        reason: Number(n) === chosen ? reason : "",
      })),
    }),
  });
  await page.goto("./");
  await saveOpenAiProvider(page);
  await page.getByRole("button", { name: "Try a sample" }).click();
  await expect(openItemHeading(page)).toHaveText("#1");

  await page.getByRole("button", { name: `Rank with ${MODEL}` }).click();
  await expect(queueRows(page).first()).toHaveAccessibleName(new RegExp(`^#${chosen} `));
  await expect(page.getByRole("combobox", { name: "Order" })).toHaveValue("likely-problems");

  await queueRows(page).first().click();
  await expect(openItemHeading(page)).toHaveText(`#${chosen}`);
  await expect(page.getByTestId("rank-reason")).toHaveCount(0);
  await expect(page.getByText(reason)).toHaveCount(0);
  await expect(page.getByText(String(score))).toHaveCount(0);

  await page.keyboard.press("b");
  await expect(page.getByTestId("rank-reason")).toContainText(reason);
  await expect(page.getByTestId("rank-reason")).toContainText(`ranked 1 of 24 by ${MODEL}`);

  // What triage sends does not depend on the review: after a verdict, a tag and a note, the
  // requests are byte for byte the ones sent before any of them existed.
  const sent = () => calls.filter((call) => call.feature === "triage").map((call) => JSON.stringify(call.body));
  const firstRun = sent();
  expect(firstRun).toHaveLength(2);
  await addTag(page, "too long");
  await page.getByRole("textbox", { name: "What a good answer would do" }).fill("one sentence with the hours");
  await page.getByRole("button", { name: `Rank with ${MODEL}` }).click();
  await expect.poll(() => sent().length).toBe(4);
  await expect(page.getByRole("button", { name: `Rank with ${MODEL}` })).toBeVisible();
  expect(sent().slice(2).sort()).toEqual([...firstRun].sort());
  for (const body of sent()) {
    expect(body).not.toContain("too long");
    expect(body).not.toContain("one sentence with the hours");
  }
});

test("model-written instructions keep only what checks out", async ({ page }) => {
  const exact = answerFor(1).quote;
  const reworded = "our returns window is fourteen days";
  const kept = "State the 30-day returns window";
  const invented = "Offer a loyalty discount";
  const calls = await stubOpenAi(page, {
    review_instructions: () => ({
      instructions: [
        {
          title: kept,
          change: "Quote rule 1 of the system prompt: unused items can be returned within 30 days of delivery.",
          where: "the system prompt, rule 1",
          items: [1, 21],
        },
        { title: invented, change: "Give every customer ten percent off.", where: "the system prompt", items: [99] },
      ],
      eval_cases: [
        {
          item: 1,
          intent: "A good answer says the helmet can still go back within 30 days of delivery.",
          must: ["says the returns window is 30 days from delivery"],
          must_not: ["refuses a return that is within 30 days"],
          forbidden_strings: [exact, reworded],
        },
      ],
    }),
  });
  await page.goto("./");
  await saveOpenAiProvider(page);
  await page.getByRole("button", { name: "Try a sample" }).click();
  await expect(openItemHeading(page)).toHaveText("#1");

  await addTag(page, "wrong policy");
  await goToItem(page, 21);
  await page.keyboard.press("1");
  await expect(verdictButton(page, "Bad")).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("link", { name: "export", exact: true }).click();
  await page.getByRole("button", { name: `Write instructions with ${MODEL}` }).click();

  const preview = exportPreview(page);
  await expect(preview).toContainText(`### 1. ${kept}`);
  await expect(preview).not.toContainText(invented);
  await expect(preview).toContainText(`\`${JSON.stringify(exact)}\``);
  await expect(preview).not.toContainText(reworded);
  await expect(
    page.getByText("Removed because they did not pass the check: 1 citation, 1 instruction and 1 forbidden string."),
  ).toBeVisible();

  // The model was sent the two bad items with their tag.
  const sent = userText(calls.find((call) => call.feature === "review_instructions")?.body ?? { model: "", messages: [] });
  const review = JSON.parse(sent.slice(sent.indexOf("{"))) as { bad_items: { n: number; tags: string[] }[] };
  expect(review.bad_items.map((item) => [item.n, item.tags])).toEqual([
    [1, ["wrong policy"]],
    [21, ["wrong policy"]],
  ]);

  await page.getByRole("button", { name: "Copy for my agent" }).click();
  await expect.poll(() => copiedText(page)).toBe(await previewText(page));
  expect(await copiedText(page)).toContain(
    `These instructions were written by ${MODEL} from the labeled evidence. The app checked every citation and every forbidden string; the wording of each instruction and eval case is the model's, and the app did not check it.`,
  );
});

test("a rejected key shows the auth message on all three features and leaves the screen usable", async ({
  page,
  guard,
}) => {
  guard.allowConsoleError(/the server responded with a status of 401/);
  const calls = await stubOpenAi(page, {}, { status: 401 });
  const authMessage = "The endpoint rejected the API key.";
  await page.goto("./");
  await saveOpenAiProvider(page);

  const chatHistory = page.getByRole("textbox", { name: "Chat history" });
  await chatHistory.fill(freeform);
  await page.getByRole("button", { name: `Find prompts with ${MODEL}` }).click();
  await expect(page.getByRole("alert")).toHaveText(authMessage);
  await expect(page.getByRole("button", { name: `Find prompts with ${MODEL}` })).toBeEnabled();
  await chatHistory.fill(fixtureText("parse/openai-messages/message-array.json"));
  await expect(page.getByTestId("parse-summary")).toBeVisible();

  await page.getByRole("button", { name: "Try a sample" }).click();
  await expect(openItemHeading(page)).toHaveText("#1");
  await page.getByRole("button", { name: `Rank with ${MODEL}` }).click();
  await expect(page.getByRole("alert")).toHaveText(authMessage);
  await page.keyboard.press("b");
  await expect(verdictButton(page, "Bad")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: `Rank with ${MODEL}` })).toBeEnabled();

  await page.getByRole("link", { name: "export", exact: true }).click();
  await page.getByRole("button", { name: `Write instructions with ${MODEL}` }).click();
  await expect(page.getByRole("alert")).toHaveText(authMessage);
  await page.getByRole("button", { name: "Copy for my agent" }).click();
  await expect.poll(() => copiedText(page)).toBe(await previewText(page));

  expect(new Set(calls.map((call) => call.feature))).toEqual(new Set(["marked_items", "triage", "review_instructions"]));
});

test("Anthropic: the test call goes to the Messages API with the browser-access header", async ({ page }) => {
  const requests: Record<string, string>[] = [];
  await page.route("https://api.anthropic.com/v1/messages**", async (route) => {
    const request = route.request();
    const headers = corsHeaders(route);
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers });
      return;
    }
    requests.push(await request.allHeaders());
    const body = request.postDataJSON() as { model: string };
    await route.fulfill({
      status: 200,
      headers,
      contentType: "application/json",
      body: JSON.stringify({
        id: "msg_test",
        type: "message",
        role: "assistant",
        model: body.model,
        content: [{ type: "text", text: '{"ok": true}' }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 40, output_tokens: 6 },
      }),
    });
  });
  await page.goto("./");

  await keyButton(page, "add a key").click();
  const dialog = settings(page);
  await expect(dialog.getByRole("radio", { name: "Anthropic" })).toBeChecked();
  await dialog.getByLabel("API key", { exact: true }).fill("sk-ant-test-not-a-real-key");
  await expect(dialog.getByRole("combobox", { name: "Model" })).toHaveValue("claude-opus-5-5");
  await dialog.getByRole("button", { name: "Test" }).click();
  await expect(dialog.getByRole("status")).toHaveText("claude-opus-5-5 answered. The key works.");

  expect(requests).toHaveLength(1);
  expect(requests[0]?.["anthropic-dangerous-direct-browser-access"]).toBe("true");
  // The SDK decides the header that carries the key; either way it is the visitor's own.
  const key = requests[0]?.["x-api-key"] ?? requests[0]?.["authorization"];
  expect(key).toMatch(/sk-ant-test-not-a-real-key$/);

  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(keyButton(page, "claude-opus-5-5")).toBeVisible();
});
