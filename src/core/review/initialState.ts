import { DEFAULT_VIEW, type ReviewState } from "../../contracts/review";

export function initialReviewState(sessionId: string): ReviewState {
  return { sessionId, tags: [], reviews: {}, view: { ...DEFAULT_VIEW }, undo: [], redo: [] };
}
