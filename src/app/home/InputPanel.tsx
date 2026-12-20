// The centre of the home screen: paste, a file or a drop, the parse result, and the way into
// a review. A text too long for the textarea is kept in memory and shown as a compact row.

import { FileText, FileUp } from "lucide-react";
import {
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type ReactNode,
} from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldLabel, FieldTitle } from "@/components/ui/field";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

import type { ParseResult } from "../../contracts/items";
import { createSession, suggestName } from "../../core/session/create";
import { parseInput } from "../../core/parse/index";
import {
  SAMPLE_FILE_NAME,
  SAMPLE_NAME,
  SCORING_SAMPLE_FILE_NAME,
  SCORING_SAMPLE_NAME,
  sampleText,
  scoringSampleText,
} from "../../sample/index";
import { useApp } from "../AppContext";
import { newId, now } from "../ids";
import { navigate } from "../route";
import { formatBytes, plural } from "./format";
import { ModelFinder } from "./ModelFinder";
import { StartReview, Warnings } from "./StartReview";
import { useMarking } from "./useMarking";
import { useParse, type Source } from "./useParse";

/** Longer texts stay out of the textarea: a controlled textarea that size makes typing lag. */
const LARGE_INPUT = 200_000;
const FILE_TYPES = ".json,.jsonl,.csv,.tsv,.txt,.md,.log";

const byteSize = (text: string) => new Blob([text]).size;
const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");

export function InputPanel() {
  const { store, provider, openSettings } = useApp();
  const [source, setSource] = useState<Source>({ seq: 0, text: "", debounce: false });
  const { outcome, reading } = useParse(source);
  const { marking, start: startMarking, cancel: cancelMarking } = useMarking();
  const [readingFile, setReadingFile] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [openingSample, setOpeningSample] = useState(false);
  const samples = {
    review: { text: sampleText, fileName: SAMPLE_FILE_NAME, name: SAMPLE_NAME },
    scoring: { text: scoringSampleText, fileName: SCORING_SAMPLE_FILE_NAME, name: SCORING_SAMPLE_NAME },
  };
  const textarea = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // Set by a paste and read by the change event that follows it.
  const pasted = useRef<{ replacedAll: boolean } | null>(null);
  const textareaId = useId();

  const mark = marking?.seq === source.seq ? marking : null;
  const recognised = outcome?.ok === true || (mark?.status === "done" && mark.result.items.length > 0);

  const replace = (next: Omit<Source, "seq">) => {
    cancelMarking();
    setProblem(null);
    setSource((previous) => ({ ...next, seq: previous.seq + 1 }));
  };

  const take = (text: string, fileName: string | undefined, label: string, size: number, debounce: boolean) => {
    if (text.length > LARGE_INPUT) replace({ text, fileName, large: { label, size }, debounce: false });
    else replace({ text, fileName, debounce });
  };

  const readFile = async (file: File) => {
    setProblem(null);
    setReadingFile(file.name);
    try {
      const text = await file.text();
      take(text, file.name, file.name, file.size, false);
    } catch {
      setProblem(`${file.name} could not be read as text.`);
    } finally {
      setReadingFile(null);
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const field = event.currentTarget;
    const text = event.clipboardData.getData("text/plain");
    if (text === "") return;
    const replacedAll = field.selectionStart === 0 && field.selectionEnd === field.value.length;
    const next = field.value.slice(0, field.selectionStart) + text + field.value.slice(field.selectionEnd);
    if (next.length > LARGE_INPUT) {
      event.preventDefault();
      take(next, replacedAll ? undefined : source.fileName, "pasted text", byteSize(next), false);
      return;
    }
    pasted.current = { replacedAll };
  };

  const onChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const paste = pasted.current;
    pasted.current = null;
    const text = event.target.value;
    // A file's name stays while its text is edited: it is the parser's best clue to the format.
    const fileName = paste?.replacedAll || text === "" ? undefined : source.fileName;
    take(text, fileName, "pasted text", text.length > LARGE_INPUT ? byteSize(text) : 0, paste === null);
  };

  const clear = () => {
    replace({ text: "", debounce: false });
    requestAnimationFrame(() => textarea.current?.focus());
  };

  const onFileChosen = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    // Cleared so that choosing the same file again still fires a change.
    event.currentTarget.value = "";
    if (file) void readFile(file);
  };

  const openSession = async (
    result: ParseResult,
    name: string,
    extra: { markedBy?: string; sample?: boolean },
    tagNames: string[] = [],
  ) => {
    const at = now();
    const tags = tagNames.map((tagName) => ({ id: newId(), name: tagName, createdAt: at }));
    const session = createSession({ id: newId(), name, now: at, result, tags, ...extra });
    await store.create(session);
    navigate({ screen: "review", sessionId: session.meta.id });
  };

  const openSample = async (kind: keyof typeof samples) => {
    setOpeningSample(true);
    setProblem(null);
    try {
      // A returning visitor finds the sample with the labels they gave it.
      const scoring = kind === "scoring";
      const existing = (await store.list()).find(
        (meta) => meta.sample === true && (meta.format === "scoring-round") === scoring,
      );
      if (existing) {
        navigate({ screen: "review", sessionId: existing.id });
        return;
      }
      const { text, fileName, name } = samples[kind];
      const sample = parseInput(text, fileName);
      if (!sample.ok) throw new Error(sample.hint);
      await openSession(sample.result, name, { sample: true });
    } catch (error) {
      setProblem(`The sample could not be opened${error instanceof Error ? `: ${error.message}` : "."}`);
      setOpeningSample(false);
    }
  };

  return (
    <Card
      className="relative gap-0 p-4 data-[dragging=true]:ring-primary sm:p-5"
      data-dragging={dragging ? "true" : undefined}
      onDragEnter={(event) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragOver={(event) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        if (!dragging) setDragging(true);
      }}
      onDragLeave={(event) => {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
        setDragging(false);
      }}
      onDrop={(event) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        setDragging(false);
        const file = event.dataTransfer.files[0];
        if (file) void readFile(file);
      }}
    >
      {source.large ? (
        <div className="flex flex-col gap-2">
          <FieldTitle>Chat history</FieldTitle>
          <div
            role="group"
            aria-label="Chat history"
            className="flex items-center gap-3 rounded-lg border border-input bg-muted px-3 py-2.5"
          >
            <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-foreground [overflow-wrap:anywhere]">{source.large.label}</div>
              <div className="text-xs text-muted-foreground">
                <span className="tabular-nums">{formatBytes(source.large.size)}</span> · too long to show here, read
                in full
              </div>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={clear}>
              Clear
            </Button>
          </div>
        </div>
      ) : (
        <Field>
          <FieldLabel htmlFor={textareaId}>Chat history</FieldLabel>
          <Textarea
            ref={textarea}
            id={textareaId}
            className="min-h-[120px] resize-y font-mono text-xs leading-[1.6] field-sizing-fixed md:text-xs"
            rows={10}
            spellCheck={false}
            value={source.text}
            onPaste={onPaste}
            onChange={onChange}
            placeholder={
              "Paste a Claude Code session (.jsonl), a ChatGPT export (conversations.json), OpenAI-style messages, " +
              "a CSV with prompt and response columns, a transcript with User: and Assistant: labels, " +
              "or an evalpad scoring round."
            }
          />
        </Field>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button
          type="button"
          variant={recognised ? "outline" : "default"}
          disabled={openingSample}
          aria-busy={openingSample}
          onClick={() => void openSample("review")}
        >
          Try a sample
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={openingSample}
          aria-busy={openingSample}
          onClick={() => void openSample("scoring")}
        >
          Try a scoring round
        </Button>
        <Button type="button" variant="outline" onClick={() => fileInput.current?.click()}>
          <FileUp aria-hidden />
          Choose a file
        </Button>
        <input ref={fileInput} type="file" hidden accept={FILE_TYPES} onChange={onFileChosen} />
        <div className="text-xs text-muted-foreground">or drop a file anywhere on this panel</div>
      </div>

      {problem ? (
        <Alert variant="destructive" className="mt-3">
          <AlertDescription className="[overflow-wrap:anywhere]">{problem}</AlertDescription>
        </Alert>
      ) : null}

      <Result>
        {readingFile !== null ? (
          <ReadingLine label={`reading ${readingFile}…`} />
        ) : reading ? (
          <ReadingLine label="reading…" />
        ) : outcome?.ok ? (
          <div className="flex flex-col gap-3">
            <div data-testid="parse-summary" role="status" className="text-sm font-medium text-foreground">
              {outcome.parserLabel} ·{" "}
              <span className="tabular-nums">{plural(outcome.result.items.length, "item", "items")}</span>
            </div>
            <Warnings warnings={outcome.result.warnings} />
            <StartReview
              key={source.seq}
              items={outcome.result.items}
              defaultName={suggestName(outcome.result, source.fileName)}
              scoring={outcome.result.scoring !== undefined}
              onStart={(name, tags) => openSession(outcome.result, name, {}, tags)}
            />
          </div>
        ) : outcome ? (
          <ModelFinder
            key={source.seq}
            hint={outcome.hint}
            mark={mark}
            provider={provider}
            defaultName={(done) => suggestName(done.result, source.fileName)}
            onFind={(chosen) => void startMarking(source.seq, source.text, chosen)}
            onCancel={cancelMarking}
            onAddKey={openSettings}
            onStart={(done, name, tags) => openSession(done.result, name, { markedBy: done.model }, tags)}
          />
        ) : null}
      </Result>

      {dragging ? (
        <div
          className="pointer-events-none absolute inset-0 grid place-items-center rounded-[inherit] border-2 border-dashed border-primary bg-card/85 text-sm font-medium text-foreground"
          aria-hidden
        >
          Drop to read the file
        </div>
      ) : null}
    </Card>
  );
}

function Result({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <>
      <Separator className="my-5" />
      {children}
    </>
  );
}

function ReadingLine({ label }: { label: string }) {
  return (
    <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground [overflow-wrap:anywhere]">
      <Spinner className="shrink-0" aria-hidden />
      {label}
    </div>
  );
}
