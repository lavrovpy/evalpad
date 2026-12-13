import { LoaderCircle, PenLine } from "lucide-react";
import { useId } from "react";

import type { ModelInstructions } from "../../contracts/export";
import type { DraftCheck, ProviderConfig } from "../../contracts/llm";
import type { InstructionSource } from "./derive";
import type { InstructionWriter } from "./useWriteInstructions";
import { checkLines, recheckLine, recipientOf } from "./wording";

interface InstructionsSourceProps {
  /** The last instructions a model wrote for this review, if any. */
  model: ModelInstructions | undefined;
  source: InstructionSource;
  /** The evidence changed since the model wrote. */
  stale: boolean;
  /** What the second check removed, when the labels changed since the model wrote. */
  recheck: DraftCheck | undefined;
  onChoose(source: InstructionSource): void;
  provider: ProviderConfig | null;
  hasBad: boolean;
  writer: InstructionWriter;
  onWrite(): void;
  onOpenSettings(): void;
}

export function InstructionsSource(props: InstructionsSourceProps) {
  const { model, source, stale, recheck, onChoose, provider, hasBad, writer } = props;
  const headingId = useId();
  const canWrite = provider !== null && hasBad;

  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className="eyebrow">
        Instructions
      </h2>

      {model ? (
        <div role="group" aria-label="Instructions source" className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="chip" aria-pressed={source === "reviewer"} onClick={() => onChoose("reviewer")}>
            from your words
          </button>
          <button
            type="button"
            className="chip max-w-full"
            aria-pressed={source === "model"}
            onClick={() => onChoose("model")}
          >
            <span className="min-w-0 truncate">written by {model.model}</span>
          </button>
        </div>
      ) : (
        <div className="mt-2 text-sm text-fg-2">
          From your words: each pattern&rsquo;s fix, or the suggestions and notes on its items.
        </div>
      )}

      {model && source === "model" ? (
        <div className="mt-3 text-sm text-fg-2">
          {checkLines(model.check).join(" ")}
          {recheck ? ` Checked again against your current labels: ${recheckLine(recheck)}` : ""}
        </div>
      ) : null}

      {model && stale ? (
        <div className="mt-3 rounded-md border border-border bg-bg-subtle px-3 py-2.5 text-sm text-fg">
          {source === "model"
            ? `Your labels changed since ${model.model} wrote these. The preview drops what cites items that are no longer bad; the rest may not match your review.`
            : `Your labels changed since ${model.model} wrote these, so the preview uses your words.`}
          {canWrite ? (
            <WriteRow label="Write again" small provider={provider} writer={writer} onWrite={props.onWrite} />
          ) : provider ? null : (
            <div className="mt-2">
              <button type="button" className="link" onClick={props.onOpenSettings}>
                Add your key
              </button>{" "}
              to have a model write them again.
            </div>
          )}
        </div>
      ) : canWrite ? (
        <WriteRow
          label={`Write instructions with ${provider.model}`}
          provider={provider}
          writer={writer}
          onWrite={props.onWrite}
        />
      ) : provider ? (
        <div className="mt-4 text-sm text-fg-3">
          Once an item is marked bad, {provider.model} can write the instructions from your labels.
        </div>
      ) : (
        <div className="mt-4 text-sm text-fg-2">
          A model can write the instructions from your labels, with your own key.{" "}
          <button type="button" className="link" onClick={props.onOpenSettings}>
            Add your key
          </button>
        </div>
      )}

      {writer.error ? (
        <div role="alert" className="mt-3 rounded-md bg-bad-soft px-3 py-2 text-sm text-fg wrap-anywhere">
          {writer.error}
        </div>
      ) : null}
    </section>
  );
}

interface WriteRowProps {
  label: string;
  small?: boolean;
  provider: ProviderConfig;
  writer: InstructionWriter;
  onWrite(): void;
}

function WriteRow({ label, small, provider, writer, onWrite }: WriteRowProps) {
  const size = small ? " btn-sm" : "";
  // Whole class names in plain literals: Tailwind's scanner misses one glued to a ${} slot.
  return (
    <div className={small ? "mt-2.5" : "mt-4"}>
      <div className="flex flex-wrap items-center gap-2">
        {/* aria-disabled, not disabled: a disabled button drops the focus the click put there. */}
        <button
          type="button"
          className={"btn btn-secondary max-w-full aria-disabled:opacity-50" + size}
          aria-disabled={writer.running}
          aria-busy={writer.running}
          onClick={() => {
            if (!writer.running) onWrite();
          }}
        >
          {writer.running ? <LoaderCircle className="animate-spin" aria-hidden /> : <PenLine aria-hidden />}
          <span className="min-w-0 truncate">{label}</span>
        </button>
        {writer.running ? (
          <button type="button" className={"btn btn-ghost" + size} onClick={writer.cancel}>
            Cancel
          </button>
        ) : null}
      </div>
      <p className="field-help">
        <span role="status">{writer.running ? "Writing. This can take a minute. " : ""}</span>
        Sends the bad items with your labels and comments, the system prompts of their chats, where the prompt lives,
        and your notes and comments on up to 5 good items (not their text), from this page to {recipientOf(provider)}.
      </p>
    </div>
  );
}
