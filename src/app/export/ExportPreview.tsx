import { sizeLine } from "./wording";

/** Exactly the Markdown that "Copy for my agent" copies, as selectable text. */
export function ExportPreview({ markdown }: { markdown: string }) {
  return (
    <div className="flex w-full max-w-[920px] flex-1 flex-col gap-2 px-6 py-4 lg:min-h-0">
      {/* Focusable, so the preview scrolls from the keyboard too. */}
      <section aria-label="Export preview" tabIndex={0} className="panel scroll min-h-60 flex-1 lg:min-h-0">
        <pre className="px-5 py-4 font-mono text-sm leading-relaxed whitespace-pre-wrap text-fg wrap-anywhere">
          {markdown}
        </pre>
      </section>
      <div className="tnum shrink-0 text-xs text-fg-3">{sizeLine(markdown.length)}</div>
    </div>
  );
}
