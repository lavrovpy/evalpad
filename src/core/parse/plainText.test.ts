import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { plainTextParser } from "./plainText";

function fixture(name: string): string {
  return readFileSync(new URL(`../../../tests/fixtures/parse/plain-text/${name}`, import.meta.url), "utf8");
}

function pairs(name: string): [string, string][] {
  return plainTextParser.parse(fixture(name)).items.map((i) => [i.prompt, i.response]);
}

describe("plainTextParser.parse labels", () => {
  it("reads 'User: text' turns, with continuation lines kept verbatim", () => {
    const result = plainTextParser.parse(fixture("colon.txt"));
    expect(result.format).toBe("plain-text");
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      prompt: "How do I reverse a string in Python?",
      response: "Use slicing: `s[::-1]`.\nIt works on any sequence.",
      conversationId: "text",
      turn: 0,
    });
    expect(result.items[1]).toMatchObject({
      prompt: "And in JavaScript?",
      response: 'Split, reverse, join:\n\n[...s].reverse().join("")',
      turn: 1,
    });
    expect(result.conversations).toEqual([{ id: "text" }]);
    expect(result.warnings).toEqual([]);
  });

  it("reads bold labels with the colon inside or outside the bold", () => {
    expect(pairs("bold-inside.txt")).toEqual([
      ["What is a semaphore?", "A counter that limits how many threads enter a section."],
      ["Give an example.", "A pool of 3 database connections."],
    ]);
    expect(pairs("bold-outside.txt")).toEqual([
      ["Name a prime number.", "7"],
      ["Another one.", "11"],
    ]);
  });

  it("reads Markdown headings alone on a line", () => {
    expect(pairs("headings.txt")).toEqual([
      ["What is the capital of Norway?", "Oslo."],
      ["And Sweden?", "Stockholm."],
    ]);
  });

  it("reads [User] and [Assistant] lines", () => {
    expect(pairs("brackets.txt")).toEqual([
      ["Is tomato a fruit?", "Botanically yes.\nIt is a berry."],
      ["Thanks", "You are welcome."],
    ]);
  });

  it("reads the ChatGPT web copy form 'You said:' and 'ChatGPT said:'", () => {
    expect(pairs("said.txt")).toEqual([
      ["Write a haiku about rain.", "Soft rain on the roof\nthe kettle hums to itself\nevening settles in"],
      ["Shorter please.", "Rain taps the window."],
    ]);
  });

  it("matches labels case-insensitively", () => {
    const result = plainTextParser.parse("USER: hi\nclaude: hello\nHuman: more\nGEMINI: ok");
    expect(result.items.map((i) => [i.prompt, i.response])).toEqual([
      ["hi", "hello"],
      ["more", "ok"],
    ]);
  });

  it("puts a System turn before the first prompt into Conversation.system", () => {
    const result = plainTextParser.parse(fixture("system.txt"));
    expect(result.conversations).toEqual([
      { id: "text", system: "You are a terse assistant.\nAnswer in one sentence." },
    ]);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      prompt: "Why is the sky blue?",
      response: "Air scatters blue light more than red.",
    });
  });

  it("joins several response turns after one prompt with a blank line", () => {
    const result = plainTextParser.parse("User: Tell me two things\nAssistant: One.\nAI: Two.\nUser: ok\nBot: fine");
    expect(result.items.map((i) => [i.prompt, i.response])).toEqual([
      ["Tell me two things", "One.\n\nTwo."],
      ["ok", "fine"],
    ]);
  });

  it("does not start a turn at 'Note:' or at label-like lines inside a code block", () => {
    const result = plainTextParser.parse(fixture("code-and-note.txt"));
    expect(result.items).toHaveLength(2);
    expect(result.items[0]?.prompt).toBe("Show me a config loader.");
    expect(result.items[0]?.response).toBe(
      'Here it is:\n\n```python\nUser: str = "admin"\nAssistant: str = "bot"\ndef load(path):\n    return open(path).read()\n```\n\nNote: remember to close the file.',
    );
    expect(result.items[1]?.prompt).toBe("Why close it?");
  });

  it("counts Q and A as labels only when both appear", () => {
    expect(pairs("q-and-a.txt")).toEqual([
      ["What is DNS?", "It maps names to addresses."],
      ["What is TCP?", "A reliable transport protocol."],
    ]);
    const onlyQ = plainTextParser.parse("User: hi\nAssistant: hello\nQ: what\nmore text");
    expect(onlyQ.items[0]?.response).toBe("hello\nQ: what\nmore text");
    const onlyA = plainTextParser.parse("User: hi\nAssistant: hello\nA: aside");
    expect(onlyA.items[0]?.response).toBe("hello\nA: aside");
  });

  it("keeps label words inside a response as text when the transcript uses other labels", () => {
    const fewShot =
      "You said:\nGive me one few-shot example for a sentiment classifier.\nChatGPT said:\nHere is one you can paste into your system prompt.\nPrompt: I loved the movie, the ending was perfect.\nResponse: positive";
    const quiz = "User: Give me a quiz question about Paris.\nAssistant: Here is one:\nQuestion: What river runs through Paris?\nAnswer: The Seine.";
    const letters = "User: Give me a quiz question.\nAssistant: Here:\nQ: What is 2+2?\nA: 4";
    const car = "User: Which car should I buy?\nAssistant: I'd pick this one:\nMake: Toyota\nModel: Corolla";
    const script = "User: Show me a chat template.\nAssistant: Like this:\nSystem: You are terse.\nThat is all.";

    expect(plainTextParser.parse(fewShot).items.map((i) => [i.prompt, i.response])).toEqual([
      [
        "Give me one few-shot example for a sentiment classifier.",
        "Here is one you can paste into your system prompt.\nPrompt: I loved the movie, the ending was perfect.\nResponse: positive",
      ],
    ]);
    expect(plainTextParser.parse(quiz).items.map((i) => i.response)).toEqual([
      "Here is one:\nQuestion: What river runs through Paris?\nAnswer: The Seine.",
    ]);
    expect(plainTextParser.parse(letters).items.map((i) => i.response)).toEqual(["Here:\nQ: What is 2+2?\nA: 4"]);
    expect(plainTextParser.parse(car).items.map((i) => i.response)).toEqual([
      "I'd pick this one:\nMake: Toyota\nModel: Corolla",
    ]);
    expect(plainTextParser.parse(script).items.map((i) => i.response)).toEqual([
      "Like this:\nSystem: You are terse.\nThat is all.",
    ]);
  });

  it("keeps label words inside the first prompt as text", () => {
    const text =
      "You said:\nImprove this example:\nPrompt: I loved it\nResponse: positive\nChatGPT said:\nAdd a negative example too.";
    expect(plainTextParser.parse(text).items.map((i) => [i.prompt, i.response])).toEqual([
      ["Improve this example:\nPrompt: I loved it\nResponse: positive", "Add a negative example too."],
    ]);
  });

  it("reads common words as labels when the transcript uses them as its own labels", () => {
    const parsed = (text: string) => plainTextParser.parse(text).items.map((i) => [i.prompt, i.response]);
    expect(parsed("Question: What is DNS?\nAnswer: It maps names.\nQuestion: And TCP?\nAnswer: A transport.")).toEqual([
      ["What is DNS?", "It maps names."],
      ["And TCP?", "A transport."],
    ]);
    expect(parsed("Customer: Where is my order?\nAgent: It ships today.\nCustomer: Thanks.\nAgent: You are welcome.")).toEqual([
      ["Where is my order?", "It ships today."],
      ["Thanks.", "You are welcome."],
    ]);
    expect(parsed("User: Name a colour.\nModel: Blue.\nUser: Another.\nModel: Red.")).toEqual([
      ["Name a colour.", "Blue."],
      ["Another.", "Red."],
    ]);
  });

  it("ignores text before the first label and trims only the ends of a turn", () => {
    const result = plainTextParser.parse("Intro line\n\nUser:    spaced  out  \n\nAssistant:\n\n  indented\n\n");
    expect(result.items[0]).toMatchObject({ prompt: "spaced  out", response: "indented" });
  });
});

describe("plainTextParser.parse skips and failures", () => {
  it("skips a prompt with no response and reports the count once", () => {
    const result = plainTextParser.parse(fixture("trailing-prompt.txt"));
    expect(result.items).toHaveLength(1);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({ code: "prompt-without-response", count: 1 });
    expect(result.warnings[0]?.message).toMatch(/\.$/);
  });

  it("keeps a prompt followed directly by another prompt as part of the next one, and counts a last prompt with no answer", () => {
    const result = plainTextParser.parse("User: one\nUser: two\nAssistant: reply\nUser: three");
    expect(result.items.map((i) => i.prompt)).toEqual(["one\n\ntwo"]);
    expect(result.warnings[0]).toMatchObject({ code: "prompt-without-response", count: 1 });
  });

  it("returns no items and no warning when no prompt is followed by a response", () => {
    for (const text of [fixture("free-form.txt"), fixture("prompt-only.txt"), "Assistant: hi\nUser: later", "", "   \n"]) {
      const result = plainTextParser.parse(text);
      expect(result.items).toEqual([]);
      expect(result.warnings).toEqual([]);
    }
  });
});

describe("plainTextParser.detect", () => {
  it("scores 0.5 when a prompt label line is followed by a response label line", () => {
    for (const name of ["colon.txt", "bold-inside.txt", "headings.txt", "brackets.txt", "said.txt", "system.txt", "q-and-a.txt"]) {
      expect(plainTextParser.detect(fixture(name))).toBe(0.5);
    }
  });

  it("scores 0 for free-form text, a lone label and a 'Note:' line", () => {
    expect(plainTextParser.detect(fixture("free-form.txt"))).toBe(0);
    expect(plainTextParser.detect(fixture("prompt-only.txt"))).toBe(0);
    expect(plainTextParser.detect("")).toBe(0);
  });

  it("scores 0 for JSON and CSV inputs", () => {
    expect(plainTextParser.detect('{"messages":[{"role":"user","content":"hi"}]}')).toBe(0);
    expect(plainTextParser.detect("prompt,response\nhi,hello\n")).toBe(0);
  });

  it("looks only at the head of a large input", () => {
    const big = "Just prose.\n".repeat(2_000_000) + "User: late\nAssistant: too late\n";
    const started = performance.now();
    expect(plainTextParser.detect(big)).toBe(0);
    expect(performance.now() - started).toBeLessThan(200);
  });
});
