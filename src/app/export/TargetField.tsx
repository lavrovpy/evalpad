import { useId } from "react";

export function TargetField({ value, onChange }: { value: string; onChange(target: string): void }) {
  const id = useId();
  const helpId = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-fg">
        Where does this prompt live?
      </label>
      <input
        id={id}
        type="text"
        className="field"
        value={value}
        placeholder="src/prompts/support.ts, the system prompt"
        autoComplete="off"
        spellCheck={false}
        aria-describedby={helpId}
        onChange={(event) => onChange(event.target.value)}
      />
      <p id={helpId} className="field-help">
        A file path, a repository or a description, so the agent knows where to make the change.
      </p>
    </div>
  );
}
