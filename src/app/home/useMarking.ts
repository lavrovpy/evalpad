// Runs model-assisted parsing for one version of the input, with progress and cancel.

import { useCallback, useEffect, useRef, useState } from "react";

import type { ParseResult } from "../../contracts/items";
import { LlmError, type MarkRefusal, type ProviderConfig } from "../../contracts/llm";
import { markWithModel } from "../../core/assist/markWithModel";
import { createClient } from "../../core/llm/client";
import { providerName } from "./format";

/** `seq` is the input version it was run for; a newer input makes it stale. */
export type Marking =
  | { status: "running"; seq: number; model: string; to: string; line: number; lines: number }
  | { status: "done"; seq: number; model: string; result: ParseResult; refusals: MarkRefusal[] }
  | { status: "failed"; seq: number; message: string };

export function useMarking() {
  const [marking, setMarking] = useState<Marking | null>(null);
  const active = useRef<{ controller: AbortController | null }>({ controller: null });

  useEffect(() => {
    const holder = active.current;
    return () => holder.controller?.abort();
  }, []);

  const cancel = useCallback(() => {
    active.current.controller?.abort();
    active.current.controller = null;
    setMarking(null);
  }, []);

  const start = useCallback(async (seq: number, text: string, provider: ProviderConfig) => {
    active.current.controller?.abort();
    const controller = new AbortController();
    active.current.controller = controller;
    const running = { status: "running", seq, model: provider.model, to: providerName(provider) } as const;
    setMarking({ ...running, line: 0, lines: 0 });
    try {
      const out = await markWithModel(text, createClient(provider), {
        signal: controller.signal,
        onProgress: ({ line, lines }) => {
          if (!controller.signal.aborted) setMarking({ ...running, line, lines });
        },
      });
      if (controller.signal.aborted) return;
      setMarking({ status: "done", seq, model: provider.model, result: out.result, refusals: out.refusals });
    } catch (error) {
      if (controller.signal.aborted) return;
      const message =
        error instanceof LlmError
          ? error.message
          : `Finding prompts failed: ${error instanceof Error ? error.message : String(error)}`;
      setMarking({ status: "failed", seq, message });
    } finally {
      if (active.current.controller === controller) active.current.controller = null;
    }
  }, []);

  return { marking, start, cancel };
}
