// What the panel shows when no parser recognised the input: the hint, and model-assisted
// parsing with the visitor's key (offer, progress, result, error).

import { ChevronRight, KeyRound, ScanSearch } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";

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
  onStart(mark: Extract<Marking, { status: "done" }>, name: string, tags: string[]): Promise<void>;
}) {
  if (mark?.status === "running") return <MarkProgress mark={mark} onCancel={onCancel} />;
  if (mark?.status === "done") {
    return (
      <MarkResult mark={mark} defaultName={defaultName(mark)} onStart={(name, tags) => onStart(mark, name, tags)} />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="text-sm leading-relaxed text-foreground [overflow-wrap:anywhere]">{hint}</div>
      {mark?.status === "failed" ? (
        <Alert variant="destructive">
          <AlertDescription className="[overflow-wrap:anywhere]">{mark.message}</AlertDescription>
        </Alert>
      ) : null}
      {provider ? (
        <div className="flex flex-col items-start gap-2">
          {/* A model name can be long; the button wraps instead of running off a narrow screen. */}
          <Button
            type="button"
            variant="outline"
            className="h-auto min-h-8 max-w-full py-1.5 text-left whitespace-normal [overflow-wrap:anywhere]"
            onClick={() => onFind(provider)}
          >
            <ScanSearch aria-hidden />
            Find prompts with {provider.model}
          </Button>
          <div className="text-xs leading-normal text-muted-foreground">
            This sends the pasted text to {providerName(provider)} with your key; what the model marks is checked
            against your text before you see it.
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-start gap-2">
          <Button type="button" variant="outline" onClick={onAddKey}>
            <KeyRound aria-hidden />
            Add a key
          </Button>
          <div className="text-xs leading-normal text-muted-foreground">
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
        <Spinner className="shrink-0 text-muted-foreground" aria-hidden />
        <div role="status" className="min-w-0 text-sm text-foreground [overflow-wrap:anywhere]">
          {mark.lines > 0 ? (
            <>
              {mark.model} has read line <span className="tabular-nums">{mark.line}</span> of{" "}
              <span className="tabular-nums">{mark.lines}</span>
            </>
          ) : (
            <>Sending the text to {mark.to}…</>
          )}
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <div className="h-0.5 overflow-hidden rounded-full bg-muted" aria-hidden>
        <span className="block h-full bg-primary transition-[width] duration-200" style={{ width: `${share}%` }} />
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
  onStart(name: string, tags: string[]): Promise<void>;
}) {
  const found = mark.result.items.length;
  const refused = mark.refusals.length;
  // The summary already counts refused marks; the parser's sentence about them would repeat it.
  const warnings = mark.result.warnings.filter((warning) => warning.code !== "refused-mark");

  return (
    <div className="flex flex-col gap-3">
      <div
        data-testid="mark-summary"
        role="status"
        className="text-sm font-medium text-foreground [overflow-wrap:anywhere]"
      >
        {mark.model} found <span className="tabular-nums">{plural(found, "item", "items")}</span>
        {refused > 0 ? (
          <>
            {" "}
            · <span className="tabular-nums">{plural(refused, "mark", "marks")}</span> refused because{" "}
            {refused === 1 ? "it does" : "they do"} not match your text
          </>
        ) : null}
      </div>
      {refused > 0 ? (
        <Collapsible className="text-sm text-foreground">
          <CollapsibleTrigger
            render={<Button type="button" variant="ghost" size="sm" className="group/refused -ml-2" />}
          >
            <ChevronRight className="transition-transform group-data-[panel-open]/refused:rotate-90" aria-hidden />
            What was refused
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="mt-2 flex flex-col gap-1">
              {mark.refusals.map((refusal, index) => (
                <li key={index} className="[overflow-wrap:anywhere]">
                  {refusal.message}
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      ) : null}
      <Warnings warnings={warnings} />
      {found > 0 ? (
        <StartReview items={mark.result.items} defaultName={defaultName} onStart={onStart} />
      ) : (
        <div className="text-sm text-foreground">There is nothing to review in this text.</div>
      )}
    </div>
  );
}
