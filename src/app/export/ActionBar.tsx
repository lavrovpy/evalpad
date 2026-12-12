import { Download } from "lucide-react";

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
    <div className="sticky top-0 z-10 shrink-0 border-b border-border bg-bg px-6 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton className="btn btn-primary" label="Copy for my agent" onCopy={props.onCopyMarkdown} />
        <button type="button" className="btn btn-secondary" onClick={props.onDownloadMarkdown}>
          <Download aria-hidden />
          Download Markdown
        </button>
        <span aria-hidden className="mx-1 hidden h-5 w-px bg-border sm:block" />
        <CopyButton className="btn btn-ghost" label="Copy JSON" onCopy={props.onCopyJson} />
        <button type="button" className="btn btn-ghost" onClick={props.onDownloadJson}>
          <Download aria-hidden />
          Download JSON
        </button>
      </div>
      <div className="mt-2.5 text-xs text-fg-3">
        Paste it into Claude Code, Cursor or another coding agent, in the repository that holds the prompt.
      </div>
      {props.copyProblem ? (
        <div role="alert" className="mt-2 rounded-md bg-bad-soft px-3 py-2 text-sm text-fg">
          {props.copyProblem}
        </div>
      ) : null}
    </div>
  );
}
