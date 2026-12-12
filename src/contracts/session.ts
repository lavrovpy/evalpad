// A session is one import plus the review of it. It is stored in three parts so that a
// label change never rewrites megabytes of chat text: the meta row (small, for the list on
// the home screen), the corpus (written once) and the review state (written on every change).

import type { Conversation, Item, ParseWarning, SourceFormat } from "./items";
import type { ReviewCounts, ReviewState } from "./review";

export interface SessionMeta {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  format: SourceFormat;
  /** The model that located the prompts and responses, for a model-marked session. */
  markedBy?: string;
  counts: ReviewCounts;
  /** True for the built-in sample. */
  sample?: boolean;
}

export interface Corpus {
  sessionId: string;
  items: Item[];
  /** By conversation id. */
  conversations: Record<string, Conversation>;
  warnings: ParseWarning[];
}

export interface Session {
  meta: SessionMeta;
  corpus: Corpus;
  state: ReviewState;
}

/** Storage for sessions. The app uses IndexedDB; tests use an in-memory one. */
export interface SessionStore {
  list(): Promise<SessionMeta[]>;
  load(id: string): Promise<Session | null>;
  /** Writes all three parts. Used once, at import. */
  create(session: Session): Promise<void>;
  /** Writes the review state and the meta row. The corpus is not touched. */
  saveState(meta: SessionMeta, state: ReviewState): Promise<void>;
  remove(id: string): Promise<void>;
}
