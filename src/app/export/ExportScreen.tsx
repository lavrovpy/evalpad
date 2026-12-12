// The export: what the Markdown and the JSON are built from on the left, where the visitor
// can still improve it, and the preview with the copy and download actions on the right.

import { useCallback, useMemo, useState } from "react";

import { DEFAULT_MARKDOWN_OPTIONS, type ModelInstructions } from "../../contracts/export";
import { buildBundle } from "../../core/export/bundle";
import { buildEvidence, evidenceHash } from "../../core/export/evidence";
import { buildMarkdown } from "../../core/export/markdown";
import { templateEvalCases, templateInstructions } from "../../core/export/template";
import { useToast } from "../../ui/Toast";
import { useApp } from "../AppContext";
import { now } from "../ids";
import { hrefFor } from "../route";
import { useSessionApi } from "../SessionContext";
import { ActionBar } from "./ActionBar";
import { browserCopyEnv, copyText } from "./clipboard";
import { exportStats, failureRows, pickSource, type SourceChoice } from "./derive";
import { EvalCasesOption } from "./EvalCasesOption";
import { ExportPreview } from "./ExportPreview";
import { FailurePatterns } from "./FailurePatterns";
import { downloadText, exportFileNames } from "./files";
import { InstructionsSource } from "./InstructionsSource";
import { StatTiles } from "./StatTiles";
import { TargetField } from "./TargetField";
import { useWriteInstructions } from "./useWriteInstructions";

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
  const fromWords = useMemo(
    () => ({ instructions: templateInstructions(evidence), evalCases: templateEvalCases(evidence) }),
    [evidence],
  );
  const rows = useMemo(() => failureRows(session, evidence), [session, evidence]);
  const stats = useMemo(() => exportStats(session, evidence), [session, evidence]);

  const model = session.state.modelInstructions;
  const { source, stale } = pickSource({ model, currentHash, choice });
  const written = source === "model" ? model : undefined;
  const instructions = written ? written.instructions : fromWords.instructions;
  const evalCases = written ? written.evalCases : fromWords.evalCases;

  const markdown = useMemo(
    () =>
      buildMarkdown({
        evidence,
        instructions,
        evalCases,
        options: { ...DEFAULT_MARKDOWN_OPTIONS, includeEvalCases, exportedAt },
        written: written ? { model: written.model, check: written.check } : undefined,
      }),
    [evidence, instructions, evalCases, includeEvalCases, exportedAt, written],
  );
  const json = useMemo(
    () => JSON.stringify(buildBundle({ session, evidence, instructions, evalCases, exportedAt }), null, 2),
    [session, evidence, instructions, evalCases, exportedAt],
  );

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
    <main className="scroll min-h-0 flex-1 lg:flex">
      <h1 className="sr-only">Export {session.meta.name}</h1>

      <div className="scroll border-border lg:w-[440px] lg:shrink-0 lg:border-r">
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
          onCopyJson={() =>
            copy(json, "Copied the JSON.", "This browser blocked copying. Use Download JSON instead.")
          }
          onDownloadJson={() => downloadText(json, files.json, "application/json;charset=utf-8")}
          copyProblem={copyProblem}
        />
        <ExportPreview markdown={markdown} />
      </div>
    </main>
  );
}

function NothingToChange({ reviewHref }: { reviewHref: string }) {
  return (
    <div className="rounded-md border border-border bg-bg-subtle px-4 py-3 text-sm text-fg-2">
      No item is marked bad, so the export has nothing to change yet.{" "}
      <a className="link" href={reviewHref}>
        Back to the review
      </a>
    </div>
  );
}
