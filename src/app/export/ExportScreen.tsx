// The export: what the Markdown and the JSON are built from on the left, where the visitor
// can still improve it, and the preview with the copy and download actions on the right.

import { useCallback, useMemo, useState } from "react";

import { DEFAULT_MARKDOWN_OPTIONS, type ModelInstructions } from "../../contracts/export";
import { buildBundle } from "../../core/export/bundle";
import { buildEvidence, evidenceHash } from "../../core/export/evidence";
import { buildMarkdown } from "../../core/export/markdown";
import { useToast } from "../../ui/Toast";
import { useApp } from "../AppContext";
import { now } from "../ids";
import { hrefFor } from "../route";
import { useSessionApi } from "../SessionContext";
import { ActionBar } from "./ActionBar";
import { browserCopyEnv, copyText } from "./clipboard";
import { exportContent, exportStats, failureRows, pickSource, type SourceChoice } from "./derive";
import { EvalCasesOption } from "./EvalCasesOption";
import { ExportPreview } from "./ExportPreview";
import { FailurePatterns } from "./FailurePatterns";
import { bundleText, downloadText, exportFileNames } from "./files";
import { InstructionsSource } from "./InstructionsSource";
import { StatTiles } from "./StatTiles";
import { TargetField } from "./TargetField";
import { useWriteInstructions } from "./useWriteInstructions";

const JSON_TOO_LARGE =
  "The JSON of this review is too large for this browser to build: each eval case repeats the turns before it. The Markdown is not affected.";

export function ExportScreen() {
  const { session, dispatch } = useSessionApi();
  const { provider, openSettings } = useApp();
  const toast = useToast();

  // Once per visit, so the preview does not change under the visitor while they read it.
  const [exportedAt] = useState(now);
  const [includeEvalCases, setIncludeEvalCases] = useState(DEFAULT_MARKDOWN_OPTIONS.includeEvalCases);
  const [choice, setChoice] = useState<SourceChoice | null>(null);
  const [copyProblem, setCopyProblem] = useState<string | null>(null);

  const evidence = useMemo(() => buildEvidence(session), [session]);
  const currentHash = useMemo(() => evidenceHash(evidence), [evidence]);
  const rows = useMemo(() => failureRows(session, evidence), [session, evidence]);
  const stats = useMemo(() => exportStats(session, evidence), [session, evidence]);

  const model = session.state.modelInstructions;
  const modelRuleHash = useMemo(
    () => (model ? evidenceHash(evidence, model.evidenceHashVersion ?? 1) : undefined),
    [evidence, model],
  );
  const { source, stale } = pickSource({ model, currentHash, ...(modelRuleHash ? { modelRuleHash } : {}), choice });
  const content = useMemo(() => exportContent({ evidence, model, source, stale }), [evidence, model, source, stale]);

  const markdown = useMemo(
    () =>
      buildMarkdown({
        evidence,
        instructions: content.instructions,
        evalCases: content.evalCases,
        options: { ...DEFAULT_MARKDOWN_OPTIONS, includeEvalCases },
        written: content.written,
      }),
    [evidence, content, includeEvalCases],
  );
  // Built when a JSON button asks for it, not on every render: each eval case repeats the
  // turns before its input, so for a long chat this text runs to many megabytes.
  const jsonText = () => {
    const text = bundleText(
      buildBundle({
        session,
        evidence,
        instructions: content.instructions,
        evalCases: content.evalCases,
        exportedAt,
        labelsChangedAfterInstructions: content.written?.recheck !== undefined,
      }),
    );
    if (text === undefined) setCopyProblem(JSON_TOO_LARGE);
    else if (copyProblem === JSON_TOO_LARGE) setCopyProblem(null);
    return text;
  };

  const onWritten = useCallback(
    (value: ModelInstructions) => {
      dispatch({ type: "setModelInstructions", value });
      setChoice(null);
    },
    [dispatch],
  );
  const writer = useWriteInstructions(onWritten);

  const reviewHref = hrefFor({ screen: "review", sessionId: session.meta.id });
  const files = exportFileNames(session.meta.name);

  const copy = async (text: string, done: string, failed: string) => {
    const ok = await copyText(text, browserCopyEnv());
    setCopyProblem(ok ? null : failed);
    if (ok) toast({ message: done });
    return ok;
  };

  const openUntagged = () => {
    dispatch({ type: "setView", view: { status: "bad", tag: null, search: "" } });
    const first = evidence.bad.find((b) => b.n === evidence.untagged[0]);
    if (first) dispatch({ type: "setCursor", itemId: first.id });
  };

  return (
    <main className="min-h-0 flex-1 overflow-auto [scrollbar-width:thin] lg:flex">
      <h1 className="sr-only">Export {session.meta.name}</h1>

      <div className="overflow-auto border-border [scrollbar-width:thin] lg:w-[440px] lg:shrink-0 lg:border-r">
        <div className="flex flex-col gap-8 px-6 py-6">
          <StatTiles stats={stats} />
          {evidence.bad.length === 0 ? <NothingToChange reviewHref={reviewHref} /> : null}
          <TargetField
            value={session.state.target ?? ""}
            onChange={(target) => dispatch({ type: "setTarget", target })}
          />
          <FailurePatterns
            rows={rows}
            untagged={evidence.untagged}
            reviewHref={reviewHref}
            onOpenUntagged={openUntagged}
            onFixChange={(tagId, fix) => dispatch({ type: "setTagFix", tagId, fix, at: now() })}
          />
          <InstructionsSource
            model={model}
            source={source}
            stale={stale}
            recheck={content.written?.recheck}
            onChoose={(picked) => setChoice({ source: picked, atHash: currentHash })}
            provider={provider}
            hasBad={evidence.bad.length > 0}
            writer={writer}
            onWrite={() => {
              if (provider) writer.write(evidence, provider);
            }}
            onOpenSettings={openSettings}
          />
          <EvalCasesOption checked={includeEvalCases} onChange={setIncludeEvalCases} />
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <ActionBar
          onCopyMarkdown={() =>
            copy(
              markdown,
              "Copied. Paste it into your agent.",
              "This browser blocked copying. Select the text in the preview and copy it by hand.",
            )
          }
          onDownloadMarkdown={() => downloadText(markdown, files.markdown, "text/markdown;charset=utf-8")}
          onCopyJson={async () => {
            const json = jsonText();
            if (json === undefined) return false;
            return copy(json, "Copied the JSON.", "This browser blocked copying. Use Download JSON instead.");
          }}
          onDownloadJson={() => {
            const json = jsonText();
            if (json !== undefined) downloadText(json, files.json, "application/json;charset=utf-8");
          }}
          copyProblem={copyProblem}
        />
        <ExportPreview markdown={markdown} />
      </div>
    </main>
  );
}

function NothingToChange({ reviewHref }: { reviewHref: string }) {
  return (
    <div className="rounded-lg border border-border bg-muted px-4 py-3 text-sm text-muted-foreground">
      No item is marked bad, so the export has nothing to change yet.{" "}
      <a className="font-medium text-primary underline underline-offset-4" href={reviewHref}>
        Back to the review
      </a>
    </div>
  );
}
