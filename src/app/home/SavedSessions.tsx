// The sessions stored in this browser, newest change first, each with a delete that asks
// in place before it removes anything.

import { Trash2 } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import type { SessionMeta } from "../../contracts/session";
import { useApp } from "../AppContext";
import { hrefFor } from "../route";
import { discardDrafts } from "../review/drafts";
import { discardUnsaved } from "../useSession";
import { formatDay, formatWords } from "./format";

export function SavedSessions() {
  const { store } = useApp();
  const [sessions, setSessions] = useState<SessionMeta[]>([]);
  const [version, setVersion] = useState(0);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();

  useEffect(() => {
    let cancelled = false;
    store.list().then(
      (list) => {
        if (!cancelled) setSessions(list);
      },
      () => {
        if (!cancelled) setProblem("Your saved sessions could not be read from this browser.");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [store, version]);

  const newestFirst = useMemo(
    () => [...sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [sessions],
  );

  const remove = async (meta: SessionMeta) => {
    try {
      await store.remove(meta.id);
      discardUnsaved(meta.id);
      discardDrafts(() => localStorage, meta.id);
      setProblem(null);
    } catch {
      setProblem(`${meta.name} could not be deleted.`);
    }
    setConfirming(null);
    setVersion((current) => current + 1);
    heading.current?.focus();
  };

  if (newestFirst.length === 0 && !problem) return null;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 ref={heading} id={headingId} tabIndex={-1} className="title home-heading">
        Your sessions
      </h2>
      {problem ? (
        <div role="alert" className="text-sm text-fg">
          {problem}
        </div>
      ) : null}
      {newestFirst.length > 0 ? (
        <ul aria-labelledby={headingId} className="panel divide-y divide-border">
          {newestFirst.map((meta) => (
            <SessionRow
              key={meta.id}
              meta={meta}
              confirming={confirming === meta.id}
              onAsk={() => setConfirming(meta.id)}
              onKeep={() => setConfirming(null)}
              onDelete={() => void remove(meta)}
            />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function SessionRow({
  meta,
  confirming,
  onAsk,
  onKeep,
  onDelete,
}: {
  meta: SessionMeta;
  confirming: boolean;
  onAsk(): void;
  onKeep(): void;
  onDelete(): void;
}) {
  const askButton = useRef<HTMLButtonElement>(null);
  // Focus goes back to the row's delete button after "Keep", not after another row asks.
  const returnFocus = useRef(false);
  const { counts } = meta;

  useEffect(() => {
    if (confirming || !returnFocus.current) return;
    returnFocus.current = false;
    askButton.current?.focus();
  }, [confirming]);

  const keep = () => {
    returnFocus.current = true;
    onKeep();
  };

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1 basis-64">
        <a
          className="link-quiet text-base font-medium [overflow-wrap:anywhere]"
          href={hrefFor({ screen: "review", sessionId: meta.id })}
        >
          {meta.name}
        </a>
        <div className="mt-1 text-xs leading-normal text-fg-3">
          {formatWords(meta.format, meta.markedBy)} ·{" "}
          <span className="tnum">
            {counts.reviewed} of {counts.total} reviewed
          </span>
          {counts.bad > 0 ? (
            <>
              {" "}
              · <span className="tnum">{counts.bad} bad</span>
            </>
          ) : null}{" "}
          · changed <time dateTime={meta.updatedAt}>{formatDay(meta.updatedAt)}</time>
        </div>
      </div>
      {confirming ? (
        <div
          className="flex flex-wrap items-center gap-2"
          onKeyDown={(event) => {
            if (event.key === "Escape") keep();
          }}
        >
          <span className="text-xs text-fg-3">its labels and comments go too</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onDelete}>
            Delete
          </button>
          <button type="button" className="btn btn-ghost btn-sm" autoFocus onClick={keep}>
            Keep
          </button>
        </div>
      ) : (
        <button
          ref={askButton}
          type="button"
          className="btn btn-ghost btn-sm btn-icon"
          aria-label={`Delete ${meta.name}`}
          onClick={onAsk}
        >
          <Trash2 aria-hidden />
        </button>
      )}
    </li>
  );
}
