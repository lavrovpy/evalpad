// The centre of the home screen: paste, a file or a drop, the parse result, and the way into
// a review. A text too long for the textarea is kept in memory and shown as a compact row.

import { FileText, FileUp, Loader2 } from "lucide-react";
import {
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type ReactNode,
} from "react";

import type { ParseResult } from "../../contracts/items";
import { createSession, suggestName } from "../../core/session/create";
import { parseInput } from "../../core/parse/index";
import { SAMPLE_FILE_NAME, SAMPLE_NAME, sampleText } from "../../sample/index";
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

  const openSession = async (result: ParseResult, name: string, extra: { markedBy?: string; sample?: boolean }) => {
    const session = createSession({ id: newId(), name, now: now(), result, ...extra });
    await store.create(session);
    navigate({ screen: "review", sessionId: session.meta.id });
  };

  const openSample = async () => {
    setOpeningSample(true);
    setProblem(null);
    try {
      // A returning visitor finds the sample with the labels they gave it.
      const existing = (await store.list()).find((meta) => meta.sample === true);
      if (existing) {
        navigate({ screen: "review", sessionId: existing.id });
        return;
      }
      const sample = parseInput(sampleText, SAMPLE_FILE_NAME);
      if (!sample.ok) throw new Error(sample.hint);
      await openSession(sample.result, SAMPLE_NAME, { sample: true });
    } catch (error) {
      setProblem(`The sample could not be opened${error instanceof Error ? `: ${error.message}` : "."}`);
      setOpeningSample(false);
    }
  };

  return (
    <div
      className="panel drop-panel p-4 sm:p-5"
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
        <>
          <div className="field-label">Chat history</div>
          <div
            role="group"
            aria-label="Chat history"
            className="flex items-center gap-3 rounded-md border border-border-strong bg-bg-subtle px-3 py-2.5"
          >
            <FileText size={16} strokeWidth={1.5} className="shrink-0 text-fg-3" aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-fg [overflow-wrap:anywhere]">{source.large.label}</div>
              <div className="text-xs text-fg-3">
                <span className="tnum">{formatBytes(source.large.size)}</span> · too long to show here, read in full
              </div>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={clear}>
              Clear
            </button>
          </div>
        </>
      ) : (
        <>
          <label className="field-label" htmlFor={textareaId}>
            Chat history
          </label>
          <textarea
            ref={textarea}
            id={textareaId}
            className="field chat-input"
            rows={10}
            spellCheck={false}
            value={source.text}
            onPaste={onPaste}
            onChange={onChange}
            placeholder={
              "Paste a Claude Code session (.jsonl), a ChatGPT export (conversations.json), OpenAI-style messages, " +
              "a CSV with prompt and response columns, or a transcript with User: and Assistant: labels."
            }
          />
        </>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <button
          type="button"
          className={`btn ${recognised ? "btn-secondary" : "btn-primary"}`}
          disabled={openingSample}
          aria-busy={openingSample}
          onClick={() => void openSample()}
        >
          Try a sample
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => fileInput.current?.click()}>
          <FileUp aria-hidden />
          Choose a file
        </button>
        <input ref={fileInput} type="file" hidden accept={FILE_TYPES} onChange={onFileChosen} />
        <div className="text-xs text-fg-3">or drop a file anywhere on this panel</div>
      </div>

      {problem ? (
        <div role="alert" className="mt-3 text-sm text-fg [overflow-wrap:anywhere]">
          {problem}
        </div>
      ) : null}

      <Result>
        {readingFile !== null ? (
          <ReadingLine label={`reading ${readingFile}…`} />
        ) : reading ? (
          <ReadingLine label="reading…" />
        ) : outcome?.ok ? (
          <div className="flex flex-col gap-3">
            <div data-testid="parse-summary" role="status" className="text-sm font-medium text-fg">
              {outcome.parserLabel} · <span className="tnum">{plural(outcome.result.items.length, "item", "items")}</span>
            </div>
            <Warnings warnings={outcome.result.warnings} />
            <StartReview
              key={source.seq}
              items={outcome.result.items}
              defaultName={suggestName(outcome.result, source.fileName)}
              onStart={(name) => openSession(outcome.result, name, {})}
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
            onStart={(done, name) => openSession(done.result, name, { markedBy: done.model })}
          />
        ) : null}
      </Result>

      {dragging ? (
        <div className="drop-overlay" aria-hidden>
          Drop to read the file
        </div>
      ) : null}
    </div>
  );
}

function Result({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <div className="mt-5 border-t border-border pt-5">{children}</div>;
}

function ReadingLine({ label }: { label: string }) {
  return (
    <div role="status" className="flex items-center gap-2 text-sm text-fg-3 [overflow-wrap:anywhere]">
      <Loader2 size={16} strokeWidth={1.5} className="shrink-0 animate-spin" aria-hidden />
      {label}
    </div>
  );
}
