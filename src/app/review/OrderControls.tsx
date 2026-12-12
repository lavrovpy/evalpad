// The queue order and triage. Keyless signals rank in the browser; a saved key can rank with
// a model instead. Either way the ranking only orders the queue.

import { ListOrdered } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { LlmError, type ProviderConfig, type TriageProgress } from "../../contracts/llm";
import type { QueueView, ReviewAction, ReviewState } from "../../contracts/review";
import type { Corpus } from "../../contracts/session";
import { createClient } from "../../core/llm/client";
import { rankWithModel } from "../../core/triage/modelTriage";
import { rankBySignals } from "../../core/triage/signals";
import { now } from "../ids";
import { providerName } from "./format";

/** rankWithModel's default limit, stated next to the button. */
const MODEL_LIMIT = 300;

interface OrderControlsProps {
  corpus: Corpus;
  state: ReviewState;
  provider: ProviderConfig | null;
  dispatch(action: ReviewAction): void;
  openSettings(): void;
}

export function OrderControls({ corpus, state, provider, dispatch, openSettings }: OrderControlsProps) {
  const [progress, setProgress] = useState<TriageProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const running = useRef<AbortController | null>(null);

  useEffect(() => () => running.current?.abort(), []);

  const setOrder = (order: QueueView["order"]) => {
    if (order === "likely-problems" && !state.ranking) {
      dispatch({ type: "setRanking", ranking: rankBySignals(corpus, now()) });
    }
    dispatch({ type: "setView", view: { order } });
  };

  const rankWithProvider = async (config: ProviderConfig) => {
    const controller = new AbortController();
    running.current = controller;
    setError(null);
    setProgress({ done: 0, total: Math.min(corpus.items.length, MODEL_LIMIT) });
    try {
      const ranking = await rankWithModel(corpus, createClient(config), {
        now: now(),
        signal: controller.signal,
        onProgress: setProgress,
      });
      dispatch({ type: "setRanking", ranking });
      dispatch({ type: "setView", view: { order: "likely-problems" } });
    } catch (caught) {
      if (caught instanceof LlmError) {
        if (caught.kind !== "aborted") setError(caught.message);
      } else {
        setError(`Ranking stopped: ${caught instanceof Error ? caught.message : "an unexpected error"}.`);
      }
    } finally {
      if (running.current === controller) running.current = null;
      setProgress(null);
    }
  };

  const ranked = Math.min(corpus.items.length, MODEL_LIMIT);

  return (
    <div className="grid gap-2">
      <label className="flex items-center gap-2 text-xs text-fg-3">
        order
        <select
          aria-label="Order"
          className="select min-w-0 flex-1"
          value={state.view.order}
          onChange={(event) => setOrder(event.target.value as QueueView["order"])}
        >
          <option value="imported">as imported</option>
          <option value="likely-problems">likely problems first</option>
        </select>
      </label>

      {state.view.order === "likely-problems" && state.ranking ? (
        <div className="text-xs leading-normal text-fg-3">
          {state.ranking.source === "signals"
            ? "Ordered by signals computed in this browser: the user pushed back, asked again, the answer declines, the length is unusual."
            : `Ordered by ${state.ranking.model ?? "a model"} from the first ${ranked} items${
                corpus.items.length > MODEL_LIMIT ? "; the rest follow in imported order" : ""
              }.`}
        </div>
      ) : null}

      {provider ? (
        <div className="grid gap-1">
          {progress ? (
            <div className="flex items-center gap-2 text-xs text-fg-2">
              <span className="tnum">
                ranking · {progress.done} of {progress.total}
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => running.current?.abort()}>
                Cancel ranking
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-secondary btn-sm max-w-full justify-self-start"
              onClick={() => void rankWithProvider(provider)}
            >
              <ListOrdered aria-hidden />
              <span className="truncate">Rank with {provider.model}</span>
            </button>
          )}
          <div className="text-xs leading-normal text-fg-3">
            Sends the first {MODEL_LIMIT} items, shortened, to {providerName(provider)}.
          </div>
          {error ? (
            <div role="alert" className="text-xs leading-normal text-bad">
              {error}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="text-xs leading-normal text-fg-3">
          A model can rank the queue too.{" "}
          <button type="button" className="link-quiet" onClick={openSettings}>
            Set up a key
          </button>
        </div>
      )}
    </div>
  );
}
