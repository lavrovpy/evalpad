# Decisions

Each line is a choice made while building v1 that the owner may want to reverse, with the reason it was made.

## Product

- **A model marks positions, never text.** In model-assisted parsing the model returns line ranges and short verbatim anchors, and the app slices the prompt and the response out of the paste itself. Reason: the reviewer reads evidence, and a model that returns the text can rewrite it without anyone noticing. The alternative (the model returns the text, the app checks it is a substring) costs as many output tokens as the paste has.
- **Lines are shortened in what the model sees.** A line over 240 characters is shown as its head and tail. Reason: the model only needs the shape of the conversation to find the boundaries, so a long answer costs a few tokens instead of thousands. Cost: a speaker change in the middle of one very long line is missed.
- **Triage only orders the queue.** A ranked item shows no score and no reason until it has a verdict. Reason: a visible prediction pulls the reviewer toward it, and the labels would then measure the triage, not the answers.
- **"Likely problems first" works with no key.** The browser ranks items by plain signals: the user pushed back or asked again in the next message, the response declines or apologises, the length is an outlier. Reason: reaching the valuable tenth of a history should not need a key. The phrase lists are English only.
- **A model triage pass ranks the first 300 items.** Reason: a bound on what one click can cost. Items after that keep their imported order.
- **"Not sure" is not a label.** A parked item counts as not reviewed and is left out of good and bad. Reason: a forced label on a hard case is noise in an eval set.
- **Applying a failure tag marks the item bad, and marking it good removes its tags.** Reason: one key per decision, and a good item with failure tags is a contradiction the export would have to explain.
- **Responses are shown as verbatim text, not rendered Markdown.** Reason: a comment stores character offsets into the text, and rendered Markdown hides characters. Cost: tables and headings in a response read as source.
- **The keyless export builds instructions from the reviewer's own words.** One instruction per failure tag, using the "what should change" line the reviewer writes for that tag on the export screen. Reason: without a model the app cannot know the fix, and guessing would put words in the reviewer's mouth.
- **A model's instructions are checked before they are shown.** Citations of items that are not bad items of the review are removed, and forbidden strings that are not exact text of the cited response are removed. The export says how many were removed. Reason: the same rule as parsing: a model's claim about the evidence is verified against the evidence.
- **The Markdown clips long prompts and responses at 700 characters.** The clip is marked, comment quotes are never clipped, and the JSON export holds everything. Reason: an agent's context is better spent on thirty short pieces of evidence than on three long ones.
- **The Markdown quotes at most the last 3 turns before an item, and the JSON carries all of them.** An item from the middle of a chat is exported with the turns before it; the Markdown says how many it left out, and each eval case in the JSON holds every one in its `earlier` field. Reason: an agent has to see what a bad answer replied to and be able to replay the case, and a long chat must not bury the bad answer.
- **The earlier turns are exported but not sent to the model that writes instructions.** Reason: the button says it sends the bad items with the reviewer's labels and comments, and a turn before a bad item is neither. Cost: the model writes without that context. For the same reason they are not part of the fingerprint that marks model-written instructions as stale.
- **The sample starts with no labels.** Reason: a pre-filled answer is exactly what the product tells reviewers to avoid.
- **A bad item with no tag, comment or note gets no eval case.** The export names those items instead. Reason: a judge has nothing to check such a case against.
- **An eval case's intent is the reviewer's note, then the tag's fix, then the tag names.** Suggested wording stays under "must" as an example. Reason: the case should test the change the instruction asks for, and a judge reads a bare example as the only accepted answer.
- **Model-written instructions are checked again when labels change after they were written.** Citations and cases of items that are no longer bad are removed before export, and the export says so. Reason: a stale draft would otherwise be exported as checked.
- **A slash command in a Claude Code session is its own item when the model answered it.** The prompt is the command and its arguments. Reason: the answer would otherwise be glued to the previous exchange.
- **The answer to a message that held only an image or a file is skipped and counted in a warning.** Reason: the app cannot show the prompt, and an answer without its prompt cannot be judged.
- **Pressing `c` with the prompt or response focused and nothing selected comments on the whole field.** Reason: selecting a passage needs a pointer, and commenting should not.
- **An item's id is a hash of its prompt and response.** Reason: importing the same history again gives the same ids, so exported labels stay attached to the same exchanges.

## Technical

- **The Anthropic calls use the official SDK with `dangerouslyAllowBrowser`.** Reason: the key is the visitor's own, stored in their browser and sent only to Anthropic, which is the case that flag exists for. The SDK is loaded on first use, so a visitor with no key never downloads it.
- **The default Anthropic model is `claude-opus-5-5`.** The settings dialog offers Sonnet and Haiku for a cheaper pass. Reason: Anthropic's current default recommendation; the visitor pays, so the visitor chooses.
- **OpenAI-compatible calls send a JSON schema and fall back to prompt-only JSON.** If the endpoint rejects `response_format`, the request is sent once more without it. Reason: many compatible endpoints implement only part of the protocol.
- **The key is kept in `localStorage`.** Reason: the brief asks for the key to stay in the browser across visits. The settings dialog has a "Forget key" button. Any script running on the page's origin could read it, and the page loads no third-party script.
- **Sessions are stored in IndexedDB in three parts.** The chat text is written once at import; a label change rewrites only the review state. Reason: a ChatGPT export can be tens of megabytes, and `localStorage` stops at about five.
- **Model-written eval cases are saved without their earlier turns.** The export reads the turns from the session each time. Reason: the review state is written again on every label, and the turns of a long chat would be in it once per bad item. It also gives cases a model wrote before this rule their earlier turns.
- **The raw input is not kept after parsing.** Only the items are stored. Reason: it would double what the browser stores. Cost: a session cannot be re-parsed with a newer parser; import the file again.
- **Hash routes (`#/s/<id>`).** Reason: GitHub Pages has no rewrite rule for a single-page app.
- **No state library and no router.** A pure reducer, a hook and `useSyncExternalStore`. Reason: four runtime dependencies in total (React, React DOM, the Anthropic SDK, Lucide icons).
- **The end-to-end tests run against the production build under `/evalpad/`.** Reason: the same sub-path as GitHub Pages, so a wrong asset path fails in CI and not after a deploy.
- **TypeScript 6, not 7.** Reason: typescript-eslint 8 does not support TypeScript 7 yet.
- **A change made just before a reload is kept in `localStorage` until the next load.** Reason: a browser drops an IndexedDB write that starts while the page unloads, so the label would be lost. Comment drafts are kept the same way. Deleting a session removes both.
- **A second tab on the same session cannot save over the first.** Its save is refused and a banner asks for a reload. Reason: the alternative is one tab silently undoing the other's labels.
- **Three colour tokens differ from the ab design system, for contrast.** Text on the primary button is dark (6.2:1 on ember, where white is 3.1:1), the quietest text colour is one step darker (4.6:1 or more on every surface used), and field borders use stone-500. Reason: WCAG AA. Reverting them is three lines in `src/styles`.
- **The review screen has a single-column layout below 900px.** The queue opens as a panel and the verdict buttons sit in a bar at the foot. Reason: people open a public link on a phone first. It is tested in Chromium's phone emulation only.
