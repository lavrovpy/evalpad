// Shared fixtures and helpers for the end-to-end tests. Every test gets a guard that fails it
// on a console error, an uncaught page error or a request to an origin it did not allow, and
// a stand-in clipboard, so no test ever reads or writes the real one.

import { readFileSync } from "node:fs";

import { expect, test as base, type Locator, type Page } from "@playwright/test";

declare global {
  interface Window {
    /** What the app last wrote to the stand-in clipboard. */
    __copied?: string;
  }
}

export interface Guard {
  /** A console error the browser itself logs for a response the test stubbed on purpose. */
  allowConsoleError(pattern: RegExp): void;
  /** Every http(s) request the page made to another origin, as full URLs. */
  external: string[];
}

interface Options {
  /** Hosts outside the app the page may call: the stubbed providers. */
  allowedHosts: string[];
}

export const test = base.extend<{ guard: Guard } & Options>({
  allowedHosts: [[], { option: true }],
  guard: [
    async ({ page, baseURL, allowedHosts }, use) => {
      const appOrigin = new URL(baseURL ?? "http://127.0.0.1/").origin;
      const errors: string[] = [];
      const allowed: RegExp[] = [];
      const external: string[] = [];
      const isExternal = (url: URL) => /^https?:$/.test(url.protocol) && url.origin !== appOrigin;

      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      page.on("pageerror", (error) => errors.push(`${error.name}: ${error.message}`));
      page.on("request", (request) => {
        if (isExternal(new URL(request.url()))) external.push(request.url());
      });
      // Nothing leaves for the network outside the app. Routes a test adds later take
      // precedence, so a stubbed provider still answers.
      await page.route(isExternal, (route) => route.abort("blockedbyclient"));
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: {
            writeText: (text: string) => {
              window.__copied = text;
              return Promise.resolve();
            },
            readText: () => Promise.resolve(window.__copied ?? ""),
          },
        });
      });

      await use({ allowConsoleError: (pattern) => allowed.push(pattern), external });

      expect(errors.filter((error) => !allowed.some((pattern) => pattern.test(error))), "console errors").toEqual([]);
      const strangers = external.filter((url) => !allowedHosts.includes(new URL(url).host));
      expect(strangers, "requests to other origins").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export function fixturePath(path: string): string {
  return new URL(`../tests/fixtures/${path}`, import.meta.url).pathname;
}

export function fixtureText(path: string): string {
  return readFileSync(fixturePath(path), "utf8");
}

export interface AnswerKeyEntry {
  n: number;
  pattern: string;
  quote: string;
  comment: string;
  suggestion: string;
}

const answerKey = JSON.parse(fixtureText("sample/answer-key.json")) as AnswerKeyEntry[];

/** The sample's planted failure at item `n`, with its exact quote. */
export function answerFor(n: number): AnswerKeyEntry {
  const entry = answerKey.find((e) => e.n === n);
  if (!entry) throw new Error(`The answer key has no item ${n}`);
  return entry;
}

export const SAMPLE_TOTAL = 24;

/** Opens the built-in sample from the home page and waits for item #1. */
export async function openSample(page: Page): Promise<void> {
  await page.goto("./");
  await page.getByRole("button", { name: "Try a sample" }).click();
  await expect(openItemHeading(page)).toHaveText("#1");
}

export function openItemHeading(page: Page): Locator {
  return page.getByRole("heading", { level: 2, name: /^#\d+$/ });
}

export function queue(page: Page): Locator {
  return page.getByRole("navigation", { name: "Queue" });
}

/** The queue's item rows, in order. */
export function queueRows(page: Page): Locator {
  return queue(page).getByRole("button", { name: /^#\d+ / });
}

export function queueRow(page: Page, n: number): Locator {
  return queue(page).getByRole("button", { name: new RegExp(`^#${n} `) });
}

export function verdictButton(page: Page, name: "Good" | "Bad" | "Not sure"): Locator {
  return page.getByRole("button", { name, exact: true });
}

export function tagButton(page: Page, name: string): Locator {
  return page.getByRole("complementary", { name: "Decision" }).getByRole("button", { name, exact: true });
}

/** Waits for the top bar to say how many items have a verdict. */
export async function expectReviewed(page: Page, reviewed: number, total = SAMPLE_TOTAL): Promise<void> {
  await expect(page.getByRole("banner")).toContainText(`${reviewed} of ${total} reviewed`);
}

export async function goToItem(page: Page, n: number): Promise<void> {
  await queueRow(page, n).click();
  await expect(openItemHeading(page)).toHaveText(`#${n}`);
}

export async function addTag(page: Page, name: string): Promise<void> {
  const field = page.getByRole("textbox", { name: "New tag" });
  await field.fill(name);
  await field.press("Enter");
  await expect(tagButton(page, name)).toHaveAttribute("aria-pressed", "true");
}

/**
 * Selects `quote` inside the region named `field` the way a reader's drag would leave it: a
 * DOM range over the text, set as the selection, then the events the app listens to.
 */
export async function selectText(page: Page, quote: string, field: "Response" | "Prompt" = "Response"): Promise<void> {
  await page.getByRole("region", { name: field }).evaluate((region, needle) => {
    const walker = document.createTreeWalker(region, NodeFilter.SHOW_TEXT, {
      // A saved comment repeats its quote; only the text itself counts.
      acceptNode: (node) =>
        node.parentElement?.closest('[data-testid="comment"]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    const pieces: { node: Text; start: number }[] = [];
    let text = "";
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      pieces.push({ node, start: text.length });
      text += node.data;
    }
    const at = text.indexOf(needle);
    if (at === -1) throw new Error(`"${needle}" is not in the ${region.getAttribute("aria-label")} text`);
    const point = (offset: number, isEnd: boolean): [Text, number] => {
      for (const { node, start } of pieces) {
        const end = start + node.data.length;
        if (isEnd ? offset > start && offset <= end : offset >= start && offset < end) return [node, offset - start];
      }
      throw new Error(`No text node holds offset ${offset}`);
    };
    const range = document.createRange();
    range.setStart(...point(at, false));
    range.setEnd(...point(at + needle.length, true));
    const selection = window.getSelection();
    if (!selection) throw new Error("No selection object");
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
    region.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  }, quote);
  await expect(page.getByRole("button", { name: "Comment", exact: true })).toBeVisible();
}

/** Comments on `quote` in the open item's response with the `c` key and saves the composer. */
export async function commentOn(page: Page, quote: string, body: string, suggestion?: string): Promise<void> {
  await selectText(page, quote);
  await page.keyboard.press("c");
  await page.getByRole("textbox", { name: "What is wrong here" }).fill(body);
  if (suggestion !== undefined) {
    await page.getByRole("textbox", { name: "What it should have said" }).fill(suggestion);
  }
  await page.getByRole("button", { name: "Save comment" }).click();
  await expect(page.getByTestId("comment").filter({ hasText: body })).toBeVisible();
}

export function exportPreview(page: Page): Locator {
  return page.getByRole("region", { name: "Export preview" });
}

/** The preview's Markdown, exactly as the app built it. */
export async function previewText(page: Page): Promise<string> {
  return (await exportPreview(page).textContent()) ?? "";
}

export async function copiedText(page: Page): Promise<string | undefined> {
  return page.evaluate(() => window.__copied);
}
