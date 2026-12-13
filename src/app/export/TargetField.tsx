import { useId } from "react";

import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export function TargetField({ value, onChange }: { value: string; onChange(target: string): void }) {
  const id = useId();
  const helpId = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>Where does this prompt live?</FieldLabel>
      <Input
        id={id}
        type="text"
        value={value}
        placeholder="src/prompts/support.ts, the system prompt"
        autoComplete="off"
        spellCheck={false}
        aria-describedby={helpId}
        onChange={(event) => onChange(event.target.value)}
      />
      <FieldDescription id={helpId}>
        A file path, a repository or a description, so the agent knows where to make the change.
      </FieldDescription>
    </Field>
  );
}
