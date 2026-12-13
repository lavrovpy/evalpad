// The lower half of the home screen: the three steps, what happens to the visitor's text,
// and what can be pasted without a key.

import { useId, type ReactNode } from "react";

import { Kbd } from "@/components/ui/kbd";

const FORMATS: { name: string; shape: ReactNode }[] = [
  {
    name: "Claude Code session",
    shape: (
      <>
        A <code>.jsonl</code> file from <code>~/.claude/projects</code>, one event per line.
      </>
    ),
  },
  {
    name: "ChatGPT export",
    shape: (
      <>
        <code>conversations.json</code> from a ChatGPT data export.
      </>
    ),
  },
  {
    name: "OpenAI-style messages",
    shape: (
      <>
        JSON or JSONL with <code>role</code> and <code>content</code>: one conversation per line, or one array.
      </>
    ),
  },
  {
    name: "CSV",
    shape: <>A prompt column and a response column. Semicolons and tabs work as separators too.</>,
  },
  {
    name: "Text with speaker labels",
    shape: (
      <>
        Each turn starts with a label such as <code>User:</code> or <code>Assistant:</code>.
      </>
    ),
  },
];

export function HowItWorks() {
  return (
    <div className="flex flex-col gap-14">
      <Steps />
      <Privacy />
      <Formats />
    </div>
  );
}

function Steps() {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <h2 id={id} className="home-eyebrow">
        How it works
      </h2>
      <ol className="home-steps grid gap-8 md:grid-cols-3">
        <li className="flex flex-col gap-1.5">
          <h3 className="text-base leading-snug font-semibold text-foreground">Paste or drop history</h3>
          <p className="home-prose">A session log, an export or a transcript. It is read here, in your browser.</p>
        </li>
        <li className="flex flex-col gap-1.5">
          <h3 className="text-base leading-snug font-semibold text-foreground">Review with one key per answer</h3>
          <p className="home-prose">
            <Kbd>g</Kbd> good, <Kbd>b</Kbd> bad. Tag failures in your own words and comment on the exact passage
            that went wrong.
          </p>
        </li>
        <li className="flex flex-col gap-1.5">
          <h3 className="text-base leading-snug font-semibold text-foreground">Copy instructions for your agent</h3>
          <p className="home-prose">
            What to change and where, with the evidence for each point and proposed eval cases.
          </p>
        </li>
      </ol>
    </section>
  );
}

function Privacy() {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <h2 id={id} className="home-eyebrow">
        Where your text goes
      </h2>
      <div className="flex flex-col gap-3">
        <p className="home-prose">
          What you paste is stored in this browser, in IndexedDB, and nowhere else. There is no server and no
          analytics. Without a key, the page sends your text nowhere.
        </p>
        <p className="home-prose">
          With a key, three features send text from this page straight to the provider you chose: finding prompts in a
          layout the app does not know sends the pasted text; ranking sends the first 300 items, shortened; writing
          instructions sends the bad items with your labels and comments, the system prompts of their chats, where the
          prompt lives, and your notes and comments on up to 5 good items. The key is kept in this browser’s local
          storage.
        </p>
      </div>
    </section>
  );
}

function Formats() {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <h2 id={id} className="home-eyebrow">
        Reads without a key
      </h2>
      <dl className="grid max-w-[720px] gap-x-6 gap-y-2 text-sm sm:grid-cols-[13rem_minmax(0,1fr)]">
        {FORMATS.map((format) => (
          <div key={format.name} className="contents">
            <dt className="font-medium text-foreground">{format.name}</dt>
            <dd className="mb-2 text-muted-foreground [overflow-wrap:anywhere] sm:mb-0">{format.shape}</dd>
          </div>
        ))}
      </dl>
      <p className="home-prose">
        Anything else needs a key: a model finds the prompts and responses, and the app checks each one against your
        text before you see it.
      </p>
    </section>
  );
}
