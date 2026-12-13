// The queue order and triage. Keyless signals rank in the browser; a saved key can rank with
// a model instead. Either way the ranking only orders the queue.

import { ListOrdered, LoaderCircle } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { LlmError, type ProviderConfig, type TriageProgress } from "../../contracts/llm";
import type { QueueView, ReviewAction, ReviewState } from "../../contracts/review";
import type { Corpus } from "../../contracts/session";
import { createClient } from "../../core/llm/client";
import { rankWithModel } from "../../core/triage/modelTriage";
import { rankBySignals } from "../../core/triage/signals";
import { now } from "../ids";
import { providerName } from "./format";
import { mergeRanking, modelCoverage, retryCorpus } from "./rankCoverage";
import { useReleaseAfterPointerChange } from "./pointerChange";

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
  const rankRef = useRef<HTMLButtonElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);

  useEffect(() => () => running.current?.abort(), []);

  const { ranking } = state;
  const coverage = useMemo(
    () => (ranking?.source === "model" ? modelCoverage(corpus, ranking, MODEL_LIMIT) : null),
    [corpus, ranking],
  );

  const setOrder = (order: QueueView["order"]) => {
    if (order === "likely-problems" && !state.ranking) {
      dispatch({ type: "setRanking", ranking: rankBySignals(corpus, now()) });
    }
    dispatch({ type: "setView", view: { order } });
  };

  /** Ranks the first MODEL_LIMIT items, or, with `retry`, only the ones a model pass missed. */
  const rankWithProvider = async (config: ProviderConfig, retry: boolean) => {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    const missing = retry && ranking && coverage ? coverage.missing : null;
    const input = missing ? retryCorpus(corpus, missing, MODEL_LIMIT) : { corpus, limit: MODEL_LIMIT };
    setError(null);
    setProgress({ done: 0, total: Math.min(input.corpus.items.length, input.limit) });
    try {
      const fresh = await rankWithModel(input.corpus, createClient(config), {
        now: now(),
        limit: input.limit,
        ...("nextAllowed" in input ? { nextAllowed: input.nextAllowed } : {}),
        signal: controller.signal,
        onProgress: setProgress,
      });
      dispatch({ type: "setRanking", ranking: missing && ranking ? mergeRanking(ranking, fresh) : fresh });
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
      // A retry that ranked everything removes its own button.
      if (document.activeElement === retryRef.current) rankRef.current?.focus();
    }
  };

  const orderSelect = useReleaseAfterPointerChange((value) => setOrder(value as QueueView["order"]));
  const busy = progress !== null;
  const partial = coverage !== null && coverage.missing.length > 0;

  return (
    <div className="grid gap-2">
      <label className="flex items-center gap-2 text-xs text-fg-3">
        order
        <select
          aria-label="Order"
          className="select min-w-0 flex-1"
          value={state.view.order}
          {...orderSelect}
        >
          <option value="imported">as imported</option>
          <option value="likely-problems">likely problems first</option>
        </select>
      </label>

      {state.view.order === "likely-problems" && ranking ? (
        <div className="text-xs leading-normal text-fg-3">
          {ranking.source === "signals" ? (
            "Ordered by signals computed in this browser: the user pushed back, asked again, the answer declines, the length is unusual."
          ) : partial && coverage ? (
            <span className="text-fg-2">
              {ranking.model ?? "The model"} ranked {coverage.ranked} of {coverage.of} items; the rest follow in
              imported order.
              {provider ? (
                <>
                  {" "}
                  <button
                    ref={retryRef}
                    type="button"
                    className="link aria-disabled:opacity-50"
                    aria-disabled={busy}
                    onClick={() => void rankWithProvider(provider, true)}
                  >
                    Rank the other {coverage.missing.length}
                  </button>
                </>
              ) : null}
            </span>
          ) : (
            `Ordered by ${ranking.model ?? "a model"} from the first ${coverage?.of ?? MODEL_LIMIT} items${
              corpus.items.length > MODEL_LIMIT ? "; the rest follow in imported order" : ""
            }.`
          )}
        </div>
      ) : null}

      {provider ? (
        <div className="grid gap-1">
          <div className="flex flex-wrap items-center gap-2">
            {/* aria-disabled, not disabled: a disabled button drops the focus the click put there. */}
            <button
              ref={rankRef}
              type="button"
              className="btn btn-secondary btn-sm max-w-full justify-self-start aria-disabled:opacity-50"
              aria-disabled={busy}
              aria-busy={busy}
              onClick={() => void rankWithProvider(provider, false)}
            >
              {busy ? <LoaderCircle className="animate-spin" aria-hidden /> : <ListOrdered aria-hidden />}
              <span className="truncate">Rank with {provider.model}</span>
            </button>
            {progress ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  rankRef.current?.focus();
                  running.current?.abort();
                }}
              >
                Cancel ranking
              </button>
            ) : null}
          </div>
          <div className="text-xs leading-normal text-fg-3">
            <span role="status" className="tnum">
              {progress ? `ranking · ${progress.done} of ${progress.total}. ` : ""}
            </span>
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
