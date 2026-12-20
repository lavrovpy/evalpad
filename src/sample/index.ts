// The built-in sample: the support chat of an invented bike shop, with eight planted
// failures (tests/fixtures/sample/answer-key.json). The app loads it through the ordinary
// parser, so it must stay plain OpenAI-style JSONL.

import scoringSampleText from "./scoring-round.json?raw";
import sampleText from "./sample.jsonl?raw";

export const SAMPLE_NAME = "Sample: bike shop support bot";
export const SAMPLE_FILE_NAME = "sample.jsonl";
export { sampleText };

/**
 * A scoring round of sentences an invented writer might or might not write. Its items carry
 * the guess each sentence tests, as a real round does, so the sample also shows they stay hidden.
 */
export const SCORING_SAMPLE_NAME = "Sample: scoring round";
export const SCORING_SAMPLE_FILE_NAME = "scoring-round.json";
export { scoringSampleText };
