// What the panel shows when no parser recognised the input: the hint, and model-assisted
// parsing with the visitor's key (offer, progress, result, error).

import { KeyRound, Loader2, ScanSearch } from "lucide-react";

import type { ProviderConfig } from "../../contracts/llm";
import { plural, providerName } from "./format";
import { StartReview, Warnings } from "./StartReview";
import type { Marking } from "./useMarking";

export function ModelFinder({
  hint,
  mark,
  provider,
  defaultName,
  onFind,
  onCancel,
  onAddKey,
  onStart,
}: {
  hint: string;
  /** The model run for this input, if one was started. */
  mark: Marking | null;
  provider: ProviderConfig | null;
  defaultName(mark: Extract<Marking, { status: "done" }>): string;
  onFind(provider: ProviderConfig): void;
  onCancel(): void;
  onAddKey(): void;
  onStart(mark: Extract<Marking, { status: "done" }>, name: string): Promise<void>;
}) {
  if (mark?.status === "running") return <MarkProgress mark={mark} onCancel={onCancel} />;
  if (mark?.status === "done") {
    return <MarkResult mark={mark} defaultName={defaultName(mark)} onStart={(name) => onStart(mark, name)} />;
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="text-sm leading-relaxed text-fg-2 [overflow-wrap:anywhere]">{hint}</div>
      {mark?.status === "failed" ? (
        <div role="alert" className="text-sm text-fg [overflow-wrap:anywhere]">
          {mark.message}
        </div>
      ) : null}
      {provider ? (
        <div className="flex flex-col items-start gap-2">
          <button type="button" className="btn btn-secondary btn-wrap" onClick={() => onFind(provider)}>
            <ScanSearch aria-hidden />
            Find prompts with {provider.model}
          </button>
          <div className="text-xs leading-normal text-fg-3">
            This sends the pasted text to {providerName(provider)} with your key; what the model marks is checked
            against your text before you see it.
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-start gap-2">
          <button type="button" className="btn btn-secondary" onClick={onAddKey}>
            <KeyRound aria-hidden />
            Add a key
          </button>
          <div className="text-xs leading-normal text-fg-3">
            With your own key, a model can find the prompts and responses in any layout.
          </div>
        </div>
      )}
    </div>
  );
}

function MarkProgress({
  mark,
  onCancel,
}: {
  mark: Extract<Marking, { status: "running" }>;
  onCancel(): void;
}) {
  const share = mark.lines > 0 ? Math.min(100, Math.round((mark.line / mark.lines) * 100)) : 0;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Loader2 size={16} strokeWidth={1.5} className="shrink-0 animate-spin text-fg-3" aria-hidden />
        <div role="status" className="min-w-0 text-sm text-fg-2 [overflow-wrap:anywhere]">
          {mark.lines > 0 ? (
            <>
              {mark.model} has read line <span className="tnum">{mark.line}</span> of{" "}
              <span className="tnum">{mark.lines}</span>
            </>
          ) : (
            <>Sending the text to {mark.to}…</>
          )}
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel}>
          Cancel
        </button>
      </div>
      <div className="progress-track" aria-hidden>
        <span style={{ width: `${share}%` }} />
      </div>
    </div>
  );
}

function MarkResult({
  mark,
  defaultName,
  onStart,
}: {
  mark: Extract<Marking, { status: "done" }>;
  defaultName: string;
  onStart(name: string): Promise<void>;
}) {
  const found = mark.result.items.length;
  const refused = mark.refusals.length;
  // The summary already counts refused marks; the parser's sentence about them would repeat it.
  const warnings = mark.result.warnings.filter((warning) => warning.code !== "refused-mark");

  return (
    <div className="flex flex-col gap-3">
      <div data-testid="mark-summary" role="status" className="text-sm font-medium text-fg [overflow-wrap:anywhere]">
        {mark.model} found <span className="tnum">{plural(found, "item", "items")}</span>
        {refused > 0 ? (
          <>
            {" "}
            · <span className="tnum">{plural(refused, "mark", "marks")}</span> refused because{" "}
            {refused === 1 ? "it does" : "they do"} not match your text
          </>
        ) : null}
      </div>
      {refused > 0 ? (
        <details className="text-sm text-fg-2">
          <summary className="cursor-pointer">What was refused</summary>
          <ul className="mt-2 flex flex-col gap-1">
            {mark.refusals.map((refusal, index) => (
              <li key={index} className="[overflow-wrap:anywhere]">
                {refusal.message}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <Warnings warnings={warnings} />
      {found > 0 ? (
        <StartReview items={mark.result.items} defaultName={defaultName} onStart={onStart} />
      ) : (
        <div className="text-sm text-fg-2">There is nothing to review in this text.</div>
      )}
    </div>
  );
}
