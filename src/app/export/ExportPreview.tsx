import { Card } from "@/components/ui/card";

import { sizeLine } from "./wording";

/** Exactly the Markdown that "Copy for my agent" copies, as selectable text. */
export function ExportPreview({ markdown }: { markdown: string }) {
  return (
    <div className="flex w-full max-w-[920px] flex-1 flex-col gap-2 px-6 py-4 lg:min-h-0">
      {/* Focusable, so the preview scrolls from the keyboard too. Below lg the page is one
          column that scrolls as a whole; the cap keeps the preview and the sticky actions on screen together.
          The region itself is the scroll container: the e2e tests measure its scroll height. */}
      <Card
        role="region"
        aria-label="Export preview"
        tabIndex={0}
        className="min-h-60 flex-1 gap-0 overflow-auto py-0 [scrollbar-width:thin] outline-none focus-visible:ring-2 focus-visible:ring-ring max-lg:max-h-[60dvh] lg:min-h-0"
      >
        <pre className="px-5 py-4 font-mono text-sm leading-relaxed whitespace-pre-wrap text-foreground wrap-anywhere">
          {markdown}
        </pre>
      </Card>
      <div className="shrink-0 text-xs text-muted-foreground tabular-nums">{sizeLine(markdown.length)}</div>
    </div>
  );
}
