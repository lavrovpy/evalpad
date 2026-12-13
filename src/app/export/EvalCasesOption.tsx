import { useId } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";

export function EvalCasesOption({ checked, onChange }: { checked: boolean; onChange(checked: boolean): void }) {
  const headingId = useId();
  const id = useId();
  const helpId = useId();
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        Options
      </h2>
      <Field orientation="horizontal" className="mt-3">
        <Checkbox id={id} checked={checked} aria-describedby={helpId} onCheckedChange={onChange} />
        <FieldContent>
          <FieldLabel htmlFor={id}>Include proposed eval cases</FieldLabel>
          <FieldDescription id={helpId}>
            One per bad item, in the Markdown: what a good answer does, and the exact strings it must not contain. The
            JSON always carries them.
          </FieldDescription>
        </FieldContent>
      </Field>
    </section>
  );
}
