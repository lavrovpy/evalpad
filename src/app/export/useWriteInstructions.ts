// Runs one model call that writes instructions from the evidence, with cancel. Leaving the
// screen cancels a call still in flight.

import { useCallback, useEffect, useRef, useState } from "react";

import type { Evidence, ModelInstructions } from "../../contracts/export";
import type { ProviderConfig } from "../../contracts/llm";
import { writeInstructions } from "../../core/export/modelInstructions";
import { createClient } from "../../core/llm/client";
import { now } from "../ids";

export interface InstructionWriter {
  running: boolean;
  error: string | null;
  write(evidence: Evidence, provider: ProviderConfig): void;
  cancel(): void;
}

export function useWriteInstructions(onWritten: (value: ModelInstructions) => void): InstructionWriter {
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  const write = useCallback(
    (evidence: Evidence, provider: ProviderConfig) => {
      controller.current?.abort();
      const current = new AbortController();
      controller.current = current;
      setRunning(true);
      setError(null);
      writeInstructions(evidence, createClient(provider), { now: now(), signal: current.signal }).then(
        (value) => {
          if (controller.current !== current) return;
          controller.current = null;
          setRunning(false);
          onWritten(value);
        },
        (reason: unknown) => {
          // A cancelled call, or one replaced by a newer one, has nothing to report.
          if (controller.current !== current) return;
          controller.current = null;
          setRunning(false);
          setError(reason instanceof Error ? reason.message : "The model call failed.");
        },
      );
    },
    [onWritten],
  );

  const cancel = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    setRunning(false);
  }, []);

  return { running, error, write, cancel };
}
