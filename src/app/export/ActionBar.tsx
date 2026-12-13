import { Download } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";

import { CopyButton } from "./CopyButton";

interface ActionBarProps {
  onCopyMarkdown(): Promise<boolean>;
  onDownloadMarkdown(): void;
  onCopyJson(): Promise<boolean>;
  onDownloadJson(): void;
  /** Why the last copy failed and what to do instead, or why the JSON could not be built. */
  copyProblem: string | null;
}

export function ActionBar(props: ActionBarProps) {
  return (
    <div className="sticky top-0 z-10 shrink-0 border-b border-border bg-background px-6 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton variant="default" label="Copy for my agent" onCopy={props.onCopyMarkdown} />
        <Button type="button" variant="outline" onClick={props.onDownloadMarkdown}>
          <Download aria-hidden />
          Download Markdown
        </Button>
        <Separator aria-hidden orientation="vertical" className="mx-1 hidden sm:block" />
        <CopyButton variant="ghost" label="Copy JSON" onCopy={props.onCopyJson} />
        <Button type="button" variant="ghost" onClick={props.onDownloadJson}>
          <Download aria-hidden />
          Download JSON
        </Button>
      </div>
      <div className="mt-2.5 text-xs text-muted-foreground">
        Paste it into Claude Code, Cursor or another coding agent, in the repository that holds the prompt.
      </div>
      {props.copyProblem ? (
        <Alert variant="destructive" className="mt-2">
          <AlertDescription>{props.copyProblem}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}
