import { PenLine } from "lucide-react";
import { useId } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Toggle } from "@/components/ui/toggle";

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
      <h2 id={headingId} className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        Instructions
      </h2>

      {model ? (
        <div role="group" aria-label="Instructions source" className="mt-3 flex flex-wrap gap-2">
          <Toggle variant="outline" size="sm" pressed={source === "reviewer"} onClick={() => onChoose("reviewer")}>
            from your words
          </Toggle>
          <Toggle
            variant="outline"
            size="sm"
            className="max-w-full"
            pressed={source === "model"}
            onClick={() => onChoose("model")}
          >
            <span className="min-w-0 truncate">written by {model.model}</span>
          </Toggle>
        </div>
      ) : (
        <div className="mt-2 text-sm text-foreground">
          From your words: each pattern&rsquo;s fix, or the suggestions and notes on its items.
        </div>
      )}

      {model && source === "model" ? (
        <div className="mt-3 text-sm text-foreground">
          {checkLines(model.check).join(" ")}
          {recheck ? ` Checked again against your current labels: ${recheckLine(recheck)}` : ""}
        </div>
      ) : null}

      {model && stale ? (
        <div className="mt-3 rounded-lg border border-border bg-muted px-3 py-2.5 text-sm text-foreground">
          {source === "model"
            ? `Your labels changed since ${model.model} wrote these. The preview drops what cites items that are no longer bad; the rest may not match your review.`
            : `Your labels changed since ${model.model} wrote these, so the preview uses your words.`}
          {canWrite ? (
            <WriteRow label="Write again" small provider={provider} writer={writer} onWrite={props.onWrite} />
          ) : provider ? null : (
            <div className="mt-2">
              <Button type="button" variant="link" className="h-auto p-0 underline" onClick={props.onOpenSettings}>
                Add your key
              </Button>{" "}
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
        <div className="mt-4 text-sm text-muted-foreground">
          Once an item is marked bad, {provider.model} can write the instructions from your labels.
        </div>
      ) : (
        <div className="mt-4 text-sm text-foreground">
          A model can write the instructions from your labels, with your own key.{" "}
          <Button type="button" variant="link" className="h-auto p-0 underline" onClick={props.onOpenSettings}>
            Add your key
          </Button>
        </div>
      )}

      {writer.error ? (
        <Alert variant="destructive" className="mt-3">
          <AlertDescription className="wrap-anywhere">{writer.error}</AlertDescription>
        </Alert>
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
  const size = small ? "sm" : "default";
  return (
    <div className={small ? "mt-2.5" : "mt-4"}>
      <div className="flex flex-wrap items-center gap-2">
        {/* aria-disabled, not disabled: a disabled button drops the focus the click put there. */}
        <Button
          type="button"
          variant="outline"
          size={size}
          className="max-w-full aria-disabled:opacity-50"
          aria-disabled={writer.running}
          aria-busy={writer.running}
          onClick={() => {
            if (!writer.running) onWrite();
          }}
        >
          {writer.running ? <Spinner aria-hidden /> : <PenLine aria-hidden />}
          <span className="min-w-0 truncate">{label}</span>
        </Button>
        {writer.running ? (
          <Button type="button" variant="ghost" size={size} onClick={writer.cancel}>
            Cancel
          </Button>
        ) : null}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        <span role="status">{writer.running ? "Writing. This can take a minute. " : ""}</span>
        Sends the bad items with your labels and comments, the system prompts of their chats, where the prompt lives,
        and your notes and comments on up to 5 good items (not their text), from this page to {recipientOf(provider)}.
      </p>
    </div>
  );
}
