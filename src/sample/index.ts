// The built-in sample: the support chat of an invented bike shop, with eight planted
// failures (tests/fixtures/sample/answer-key.json). The app loads it through the ordinary
// parser, so it must stay plain OpenAI-style JSONL.

import sampleText from "./sample.jsonl?raw";

export const SAMPLE_NAME = "Sample: bike shop support bot";
export const SAMPLE_FILE_NAME = "sample.jsonl";
export { sampleText };
