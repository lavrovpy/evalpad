import { ArrowRight } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

import type { ItemDraft, ParseWarning } from "../../contracts/items";
import { clipPreview } from "./format";

/** The first two items, the session name, and the button that creates the session. */
export function StartReview({
  items,
  defaultName,
  onStart,
}: {
  items: ItemDraft[];
  defaultName: string;
  /** Saves the session and opens it; rejects when the browser refuses to save. */
  onStart(name: string): Promise<void>;
}) {
  const [name, setName] = useState(defaultName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameId = useId();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onStart(name.trim() || defaultName);
    } catch (reason) {
      setError(
        `This browser did not save the session${reason instanceof Error && reason.message ? `: ${reason.message}` : "."}`,
      );
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Preview items={items.slice(0, 2)} />
      <form onSubmit={(event) => void submit(event)} className="max-w-xl">
        <Field>
          <FieldLabel htmlFor={nameId}>Session name</FieldLabel>
          <div className="flex flex-wrap gap-2">
            <Input
              id={nameId}
              className="min-w-0 flex-1 basis-56"
              value={name}
              maxLength={120}
              onChange={(event) => setName(event.target.value)}
            />
            <Button type="submit" disabled={saving} aria-busy={saving}>
              Start review
              <ArrowRight data-icon="inline-end" aria-hidden />
            </Button>
          </div>
        </Field>
      </form>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription className="[overflow-wrap:anywhere]">{error}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}

function Preview({ items }: { items: ItemDraft[] }) {
  return (
    <ol aria-label="First items" className="flex flex-col gap-2">
      {items.map((item, index) => (
        <li
          key={index}
          className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 rounded-lg bg-muted px-3 py-2.5 text-sm leading-normal"
        >
          <span className="text-xs leading-5 text-muted-foreground">prompt</span>
          <div className="line-clamp-2 whitespace-pre-wrap text-foreground [overflow-wrap:anywhere]">
            {clipPreview(item.prompt)}
          </div>
          <span className="text-xs leading-5 text-muted-foreground">response</span>
          <div className="line-clamp-2 whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
            {clipPreview(item.response)}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Warnings({ warnings }: { warnings: ParseWarning[] }) {
  if (warnings.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
      {warnings.map((warning, index) => (
        <li key={index} className="[overflow-wrap:anywhere]">
          {warning.message}
        </li>
      ))}
    </ul>
  );
}
