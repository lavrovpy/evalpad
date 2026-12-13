// The queue order and triage. Keyless signals rank in the browser; a saved key can rank with
// a model instead. Either way the ranking only orders the queue.

import { ListOrdered } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";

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
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        order
        <NativeSelect size="sm" aria-label="Order" className="min-w-0 flex-1" value={state.view.order} {...orderSelect}>
          <NativeSelectOption value="imported">as imported</NativeSelectOption>
          <NativeSelectOption value="likely-problems">likely problems first</NativeSelectOption>
        </NativeSelect>
      </label>

      {state.view.order === "likely-problems" && ranking ? (
        <div className="text-xs leading-normal text-muted-foreground">
          {ranking.source === "signals" ? (
            "Ordered by signals computed in this browser: the user pushed back, asked again, the answer declines, the length is unusual."
          ) : partial && coverage ? (
            <span className="text-foreground">
              {ranking.model ?? "The model"} ranked {coverage.ranked} of {coverage.of} items; the rest follow in
              imported order.
              {provider ? (
                <>
                  {" "}
                  <Button
                    ref={retryRef}
                    variant="link"
                    className="h-auto p-0 text-xs underline aria-disabled:opacity-50"
                    aria-disabled={busy}
                    onClick={() => void rankWithProvider(provider, true)}
                  >
                    Rank the other {coverage.missing.length}
                  </Button>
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
            <Button
              ref={rankRef}
              variant="outline"
              size="sm"
              className="max-w-full justify-self-start aria-disabled:opacity-50"
              aria-disabled={busy}
              aria-busy={busy}
              onClick={() => void rankWithProvider(provider, false)}
            >
              {busy ? <Spinner aria-hidden /> : <ListOrdered aria-hidden />}
              <span className="truncate">Rank with {provider.model}</span>
            </Button>
            {progress ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  rankRef.current?.focus();
                  running.current?.abort();
                }}
              >
                Cancel ranking
              </Button>
            ) : null}
          </div>
          <div className="text-xs leading-normal text-muted-foreground">
            <span role="status" className="tabular-nums">
              {progress ? `ranking · ${progress.done} of ${progress.total}. ` : ""}
            </span>
            Sends the first {MODEL_LIMIT} items, shortened, to {providerName(provider)}.
          </div>
          {error ? (
            <Alert variant="destructive" className="text-xs leading-normal">
              {error}
            </Alert>
          ) : null}
        </div>
      ) : (
        <div className="text-xs leading-normal text-muted-foreground">
          A model can rank the queue too.{" "}
          <Button
            variant="link"
            className="h-auto p-0 text-xs text-muted-foreground underline hover:text-foreground"
            onClick={openSettings}
          >
            Set up a key
          </Button>
        </div>
      )}
    </div>
  );
}
