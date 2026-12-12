import { useId } from "react";

export function EvalCasesOption({ checked, onChange }: { checked: boolean; onChange(checked: boolean): void }) {
  const headingId = useId();
  const id = useId();
  const helpId = useId();
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className="eyebrow">
        Options
      </h2>
      <div className="mt-3 flex items-start gap-2.5">
        <input
          id={id}
          type="checkbox"
          className="mt-0.5 size-4 shrink-0 accent-accent"
          checked={checked}
          aria-describedby={helpId}
          onChange={(event) => onChange(event.target.checked)}
        />
        <div>
          <label htmlFor={id} className="text-sm text-fg">
            Include proposed eval cases
          </label>
          <div id={helpId} className="mt-0.5 text-xs text-fg-3">
            One per bad item, in the Markdown: what a good answer does, and the exact strings it must not contain. The
            JSON always carries them.
          </div>
        </div>
      </div>
    </section>
  );
}
