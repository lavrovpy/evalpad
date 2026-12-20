// The export of a scoring round: the scores file (contracts/scoring) to hand back to the tool
// that wrote the round, with copy and download, and how much of the round it covers.

import { Download } from "lucide-react";
import { useMemo, useState } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import { countReviews } from "../../core/review/selectors";
import { buildScores } from "../../core/scoring/scores";
import { useToast } from "../../ui/Toast";
import { now } from "../ids";
import { hrefFor } from "../route";
import { useSessionApi } from "../SessionContext";
import { browserCopyEnv, copyText } from "./clipboard";
import { CopyButton } from "./CopyButton";
import { ExportPreview } from "./ExportPreview";
import { downloadText, scoresFileName } from "./files";
import { Tile } from "./StatTiles";

export function ScoreExportScreen() {
  const { session } = useSessionApi();
  const toast = useToast();
  // Once per visit, so the preview does not change under the visitor while they read it.
  const [scoredAt] = useState(now);
  const [copyProblem, setCopyProblem] = useState<string | null>(null);

  const { corpus, state } = session;
  const text = useMemo(() => JSON.stringify(buildScores(corpus, state, scoredAt), null, 2), [corpus, state, scoredAt]);
  const counts = useMemo(() => countReviews(corpus, state), [corpus, state]);
  const commented = useMemo(
    () =>
      corpus.items.filter((item) => {
        const review = state.reviews[item.id];
        return review?.score !== undefined && review.comments.length > 0;
      }).length,
    [corpus, state],
  );
  const unscored = counts.total - counts.reviewed;
  const reviewHref = hrefFor({ screen: "review", sessionId: session.meta.id });

  const copy = async () => {
    const ok = await copyText(text, browserCopyEnv());
    setCopyProblem(ok ? null : "This browser blocked copying. Use Download JSON instead.");
    if (ok) toast({ message: "Copied the scores. Give them to the agent that wrote the round." });
    return ok;
  };

  return (
    <main className="min-h-0 flex-1 overflow-auto [scrollbar-width:thin] lg:flex">
      <h1 className="sr-only">Export the scores of {session.meta.name}</h1>

      <div className="overflow-auto border-border [scrollbar-width:thin] lg:w-[440px] lg:shrink-0 lg:border-r">
        <div className="flex flex-col gap-6 px-6 py-6">
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border">
            <Tile label="Scored" value={counts.reviewed} of={counts.total} />
            <Tile label="With a comment" value={commented} />
          </dl>
          {unscored > 0 ? (
            <div className="rounded-lg border border-border bg-muted px-4 py-3 text-sm text-muted-foreground">
              {unscored === 1 ? "1 sentence is" : `${String(unscored)} sentences are`} not scored and left out of the
              file.{" "}
              <a className="font-medium text-primary underline underline-offset-4" href={reviewHref}>
                Back to scoring
              </a>
            </div>
          ) : null}
          <p className="text-sm leading-normal text-muted-foreground">
            The file holds each scored sentence's id from the round, its score and your comments on it. Nothing else
            from the round is in it.
          </p>
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="sticky top-0 z-10 shrink-0 border-b border-border bg-background px-6 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <CopyButton variant="default" label="Copy for my agent" onCopy={copy} />
            <Button
              type="button"
              variant="outline"
              onClick={() => downloadText(text, scoresFileName(corpus.scoring?.round ?? session.meta.name), "application/json;charset=utf-8")}
            >
              <Download aria-hidden />
              Download JSON
            </Button>
          </div>
          <div className="mt-2.5 text-xs text-muted-foreground">
            Paste it into the agent that wrote the round, or save the file where it reads scores.
          </div>
          {copyProblem ? (
            <Alert variant="destructive" className="mt-2">
              <AlertDescription>{copyProblem}</AlertDescription>
            </Alert>
          ) : null}
        </div>
        <ExportPreview markdown={text} />
      </div>
    </main>
  );
}
