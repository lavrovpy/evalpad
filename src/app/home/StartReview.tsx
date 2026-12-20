import { ArrowRight } from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import type { ItemDraft, ParseWarning } from "../../contracts/items";
import { parseTagList } from "../../core/session/create";
import { useApp } from "../AppContext";
import { clipPreview } from "./format";

/**
 * The first two items, the session name, the failure tags, and the button that creates the
 * session. A scoring round has no failure tags, and its items are a context and a sentence.
 */
export function StartReview({
  items,
  defaultName,
  scoring = false,
  onStart,
}: {
  items: ItemDraft[];
  defaultName: string;
  scoring?: boolean;
  /** Saves the session and opens it; rejects when the browser refuses to save. */
  onStart(name: string, tags: string[]): Promise<void>;
}) {
  const { store } = useApp();
  const [name, setName] = useState(defaultName);
  // Null until the reviewer types: until then the field shows the last session's tags.
  const [tags, setTags] = useState<string | null>(null);
  const [lastTags, setLastTags] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameId = useId();
  const tagsId = useId();

  useEffect(() => {
    let live = true;
    store
      .list()
      .then((metas) => {
        const last = metas.find((meta) => (meta.tagNames?.length ?? 0) > 0);
        if (live && last?.tagNames) setLastTags(last.tagNames.join("\n"));
      })
      .catch(() => {
        /* no saved sessions to read: the field starts empty */
      });
    return () => {
      live = false;
    };
  }, [store]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onStart(name.trim() || defaultName, scoring ? [] : parseTagList(tags ?? lastTags));
    } catch (reason) {
      setError(
        `This browser did not save the session${reason instanceof Error && reason.message ? `: ${reason.message}` : "."}`,
      );
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Preview items={items.slice(0, 2)} scoring={scoring} />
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
              {scoring ? "Start scoring" : "Start review"}
              <ArrowRight data-icon="inline-end" aria-hidden />
            </Button>
          </div>
        </Field>
        {scoring ? null : (
          <Field className="mt-4">
            <FieldLabel htmlFor={tagsId}>Failure tags</FieldLabel>
            <Textarea
              id={tagsId}
              className="min-h-20 font-normal"
              value={tags ?? lastTags}
              placeholder={"wrong fact\ntoo long"}
              onChange={(event) => setTags(event.target.value)}
            />
            <FieldDescription className="text-xs">
              Optional, one per line. Keys 1 to 9 apply the first nine in this order, so reviewers who share a list
              share their keys.{lastTags !== "" && tags === null ? " Filled in from your last session with tags." : ""}
            </FieldDescription>
          </Field>
        )}
      </form>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription className="[overflow-wrap:anywhere]">{error}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}

function Preview({ items, scoring }: { items: ItemDraft[]; scoring: boolean }) {
  return (
    <ol aria-label="First items" className="flex flex-col gap-2">
      {items.map((item, index) => (
        <li
          key={index}
          className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 rounded-lg bg-muted px-3 py-2.5 text-sm leading-normal"
        >
          <span className="text-xs leading-5 text-muted-foreground">{scoring ? "context" : "prompt"}</span>
          <div className="line-clamp-2 whitespace-pre-wrap text-foreground [overflow-wrap:anywhere]">
            {clipPreview(item.prompt)}
          </div>
          <span className="text-xs leading-5 text-muted-foreground">{scoring ? "sentence" : "response"}</span>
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
