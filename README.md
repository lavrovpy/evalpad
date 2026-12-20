# evalpad

Paste real chat history (your prompts and a model's answers), review it with the keyboard, and leave with labels, comments, and instructions an AI coding agent can act on: what to change and where. It runs in your browser, and your chats are never uploaded.

**Try it: [lavrovpy.github.io/evalpad](https://lavrovpy.github.io/evalpad/)**. Press "Try a sample" and you are reviewing within seconds.

![The review screen: a queue of items on the left, one prompt and response in the middle with a comment on a wrong sentence, and the verdict, failure tags and guide on the right](docs/screenshot.png)

## Why

The useful eval cases for an LLM feature are already in its history: the answers users pushed back on, the inputs in odd forms, the refusals. In one of my own apps about 33 of 371 history rows were worth turning into eval cases. Finding them means reading real outputs and writing down what is wrong, and a spreadsheet makes that slow. evalpad is the tool for that hour of reading, and it ends with something an agent can use.

## How it works

1. **Paste or drop history.** These formats parse in the browser with no key:
   - Claude Code session transcripts (`.jsonl`)
   - a ChatGPT data export (`conversations.json`)
   - OpenAI-style `messages[]` as JSON or JSONL, including request and response envelopes and prompt/response pairs
   - CSV with prompt and response columns
   - plain text with speaker labels (`User:` / `Assistant:`, `You said:` / `ChatGPT said:`)
   - an evalpad scoring round (`.json`, see [Score mode](#score-mode))

   Anything else can be read with your own API key: a model locates each prompt and response. It returns line ranges and short anchors, never text. The app cuts the text out of your paste itself and refuses any anchor it cannot find there word for word, or finds more than once on its line, so a model cannot rewrite what you review. A model can still put a boundary in the wrong place (a mark with no anchor covers its lines whole, and who said what is not checked), so read the preview before you start.
2. **Review.** One item at a time: the prompt and the response as they were. `g` good, `b` bad, `s` not sure. Tag failures in your own words and reuse the tags with `1` to `9`. Select any passage and press `c` to say what is wrong there and what it should have said. Undo works across reloads; everything saves as you go.
3. **Reach the valuable items first.** Filter, search, or order the queue by likely problems. With no key the order comes from plain signals (the user pushed back or asked again, the answer declines, the length is unusual). With a key a model ranks the items. Either way the ranking only orders the queue: you see no score and no reason until you have given your own verdict, because a visible prediction pulls a reviewer toward it.
4. **Copy for your agent.** One button gives you Markdown with what was reviewed, the failure patterns with counts, the evidence (verbatim quotes with your comments, the tool calls of an agent's turn, and for a bad answer in the middle of a chat the turns before it), instructions that say what to change and where with the items that justify each one, and proposed eval cases (the input, what a good answer must do and must not do, exact forbidden strings). With no key the instructions are assembled from your own words. With a key a model writes them. The app removes every cited item number that is not a bad item of your review and every forbidden string that is not exact text of the cited response or is too short to be specific, and says how many it removed; the rest of the wording is the model's, and the export says so. The labels are also available as JSON.

## Using the export with an agent

Open the repository that holds the prompt in Claude Code, Cursor or another coding agent, paste the export, and ask it to make the changes. The export tells the agent the rules: each instruction cites items, the evidence is verbatim, a bad response is evidence of a failure and never an expected output, and behaviour that no item supports stays as it is. Fill in "Where does this prompt live?" on the export screen so the agent starts in the right file.

The proposed eval cases are written to be dropped into an eval suite: an intent for a judge, plus exact strings a good answer never contains. A case from the middle of a chat comes with the turns before its input, so it can be replayed: the Markdown points at them in the evidence and says when it quotes them clipped or only the last 3, and the JSON carries all of them in full in the case's `earlier` field. Examples of acceptable wording are marked as examples, because an LLM judge treats a list of accepted answers as complete.

## Score mode

Some questions are better answered one sentence at a time on a small scale than by picking the best of several. A tool that writes such a round (for example, sentences that test guesses about how you write) hands evalpad a JSON file, you score each sentence, and the tool reads the scores back. Paste or drop the round like any other input; it is recognised by its `kind`. "Try a scoring round" on the home screen opens a sample.

A round:

```json
{"kind": "evalpad.scoring/v1", "round": "2026-12-20-r1",
 "scale": {"min": 1, "max": 4, "labels": {"1": "not me", "2": "off", "3": "close", "4": "me"}},
 "instructions": "Would you write this sentence, in this context?",
 "items": [{"id": "s1", "text": "…", "context": "optional: the situation the sentence was written for"}]}
```

`scale` may be left out (1 to 4); its ends are whole numbers from 1 to 9, one digit key per score. An item may carry other fields, such as the guess it tests: evalpad drops them at import and never shows them, because a reviewer who sees the guess scores toward it.

The screen shows one sentence at a time, large, with its context above it and the round's question beside it. Press `1` to `4` to score and move to the next sentence, `c` to comment on the sentence (or select a passage first), `z` to undo, `j` and `k` to move without scoring, and `e` for the export. Scores save as you go, like a review.

The export gives the scores, by "Copy for my agent" or "Download JSON":

```json
{"kind": "evalpad.scores/v1", "round": "2026-12-20-r1", "scoredAt": "2026-12-20T08:00:00.000Z",
 "scores": [{"id": "s1", "score": 3, "comment": "optional"}]}
```

An unscored sentence is left out, never written as `null`. A comment on the whole sentence is its words; a comment on a passage starts with the passage in quotes, and several comments are one per line.

## Privacy

- There is no server. The page is static files on GitHub Pages, with no analytics and no third-party scripts.
- Your chat history is stored in your browser (IndexedDB) and nowhere else. Deleting a session on the home screen removes it.
- With no key, the page sends your text nowhere.
- With a key, three actions send text straight from your browser to the provider you chose, and each says so next to its button: finding prompts in an unknown format (sends the paste), ranking (sends the first 300 items, shortened), and writing instructions (sends the bad items with your labels and comments, the system prompts of their chats, where the prompt lives, and your notes and comments on up to 5 good items, without those items' text). The key is kept in your browser's local storage, and "Forget key" removes it.
- The browser keeps the key and the sessions per origin, and every GitHub Pages project of one account shares an origin (`lavrovpy.github.io`). A script on another of those pages could read them. evalpad's own page allows only its own scripts.
- Providers: Anthropic, or any OpenAI-compatible endpoint that accepts requests from a browser (base URL, key, model).

## How it differs from existing tools

The closest tool is [Trace Annotator](https://github.com/mayankmankhand/trace-annotator): it loads JSONL, JSON or CSV, renders chats, labels pass or fail with keys, exports JSONL or CSV, and also keeps data in the browser. If your traces are already in one of those shapes and you want a table of labels, it does that well. evalpad differs in three ways:

- **Paste anything.** A layout no parser knows can be read with a model, which marks positions and cannot change the text.
- **Comments on selected text.** A label says an answer is bad; a comment on the exact passage says what is wrong and what it should have said, and that is what the fix and the eval case are built from.
- **The export is instructions, not a table.** It is written for the agent that will make the change: what to change, where, which items justify it, and how to test it.

Hosted eval platforms (annotation queues in Langfuse, LangSmith, Braintrust) do more. They need an account, and their review queues work best on traces your app sends them, though each also takes an uploaded dataset. evalpad starts from a paste and keeps it in your browser.

## Run it locally

Node 22.12 or later and pnpm.

```sh
pnpm install
pnpm dev          # http://localhost:5173
```

```sh
pnpm lint         # ESLint, fails on any warning
pnpm typecheck
pnpm test         # unit tests (Vitest)
pnpm exec playwright install chromium   # once
pnpm e2e          # end-to-end tests against the production build
```

The logic lives in `src/core` as pure TypeScript with tests beside it: the parsers, the check on a model's marks, comment anchoring, the review reducer with undo, triage and the export. The shared types are in `src/contracts`. `docs/DECISIONS.md` lists the choices made for v1 and why.

## Limits of v1

- One reviewer, one browser. No accounts, no sharing, no sync.
- It does not run evals or judges; it produces the cases and the instructions.
- Markdown in a response is formatted in place, not fully rendered, so that comment positions stay exact: a table reads as aligned source, and prompts are shown verbatim.
- The keyless ranking signals are English phrases.
- Built for a desktop browser and its keyboard. The review screen has a single-column layout for a phone, tested in Chromium's emulation only.

## Licence

MIT. The Geist typeface is licensed under the SIL Open Font License 1.1.
