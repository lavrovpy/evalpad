// The model-key dialog: provider, key, model and endpoint, a one-request test, save and forget.

import { Eye, EyeOff, Loader2 } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import {
  ANTHROPIC_MODEL_CHOICES,
  DEFAULT_ANTHROPIC_MODEL,
  LlmError,
  type JsonRequest,
  type ProviderKind,
} from "../../contracts/llm";
import { createClient } from "../../core/llm/client";
import { Dialog } from "../../ui/Dialog";
import { useApp } from "../AppContext";
import { baseUrlProblem, configFrom, formFor, switchKind, type ProviderForm } from "./form";
import "./settings.css";

const PING: Omit<JsonRequest, "signal"> = {
  system: 'Reply with the JSON object {"ok": true} and nothing else.',
  user: "ping",
  schema: {
    type: "object",
    properties: { ok: { type: "boolean" } },
    required: ["ok"],
    additionalProperties: false,
  },
  schemaName: "ping",
  effort: "low",
  maxTokens: 1024,
};

type TestState =
  | { status: "idle" }
  | { status: "running" }
  | { status: "passed"; model: string }
  | { status: "failed"; message: string }
  | { status: "forgotten" };

export function SettingsDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  // The form mounts on each opening, so it always starts from the saved provider.
  return (
    <Dialog open={open} title="Model key" onClose={onClose}>
      {open ? <ModelKeyForm onDone={onClose} /> : null}
    </Dialog>
  );
}

function ModelKeyForm({ onDone }: { onDone(): void }) {
  const { provider, setProvider } = useApp();
  const [form, setForm] = useState<ProviderForm>(() => formFor(provider));
  const [showKey, setShowKey] = useState(false);
  const [test, setTest] = useState<TestState>({ status: "idle" });
  const pending = useRef<{ controller: AbortController | null }>({ controller: null });
  const keyInput = useRef<HTMLInputElement>(null);
  const ids = { provider: useId(), key: useId(), model: useId(), models: useId(), url: useId(), urlHelp: useId() };

  useEffect(() => {
    const holder = pending.current;
    return () => holder.controller?.abort();
  }, []);

  const config = configFrom(form);
  const urlProblem = form.kind === "openai-compatible" ? baseUrlProblem(form.baseUrl) : null;

  const stopTest = () => {
    pending.current.controller?.abort();
    pending.current.controller = null;
  };

  const edit = (next: ProviderForm) => {
    stopTest();
    setForm(next);
    setTest({ status: "idle" });
  };

  const runTest = async () => {
    if (!config) return;
    stopTest();
    const controller = new AbortController();
    pending.current.controller = controller;
    setTest({ status: "running" });
    try {
      const reply = await createClient(config).json({ ...PING, signal: controller.signal });
      if (!controller.signal.aborted) setTest({ status: "passed", model: reply.model });
    } catch (error) {
      if (controller.signal.aborted) return;
      setTest({ status: "failed", message: error instanceof LlmError ? error.message : "The test request failed." });
    }
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!config) return;
    stopTest();
    setProvider(config);
    onDone();
  };

  const forget = () => {
    stopTest();
    setProvider(null);
    setForm(formFor(null));
    setShowKey(false);
    setTest({ status: "forgotten" });
    keyInput.current?.focus();
  };

  return (
    <form onSubmit={save} noValidate>
      <p>
        A key is optional. It adds three things: finding prompts and responses in a layout the app cannot read on its
        own, ranking answers by likely problems, and instructions written by a model. Everything else works without
        one.
      </p>

      <div className="mt-5">
        <p id={ids.provider} className="field-label">
          Provider
        </p>
        <div role="radiogroup" aria-labelledby={ids.provider} className="grid gap-2 sm:grid-cols-2">
          <ProviderOption
            kind="anthropic"
            name="Anthropic"
            detail="Claude models, with an Anthropic API key"
            form={form}
            onPick={(kind) => edit(switchKind(form, kind, provider))}
          />
          <ProviderOption
            kind="openai-compatible"
            name="OpenAI-compatible"
            detail="OpenAI, OpenRouter, a local server: any /v1/chat/completions"
            form={form}
            onPick={(kind) => edit(switchKind(form, kind, provider))}
          />
        </div>
      </div>

      <div className="mt-4">
        <label className="field-label" htmlFor={ids.key}>
          API key
        </label>
        <div className="flex gap-2">
          <input
            ref={keyInput}
            id={ids.key}
            className="field mono-field min-w-0 flex-1"
            type={showKey ? "text" : "password"}
            value={form.apiKey}
            onChange={(event) => edit({ ...form, apiKey: event.target.value })}
            autoComplete="off"
            spellCheck={false}
            placeholder={form.kind === "anthropic" ? "sk-ant-…" : "sk-…"}
          />
          <button
            type="button"
            className="btn btn-secondary key-toggle"
            aria-label="Show key"
            aria-pressed={showKey}
            onClick={() => setShowKey((shown) => !shown)}
          >
            {showKey ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
          </button>
        </div>
      </div>

      <div className="mt-4">
        <label className="field-label" htmlFor={ids.model}>
          Model
        </label>
        <input
          id={ids.model}
          className="field mono-field"
          value={form.model}
          onChange={(event) => edit({ ...form, model: event.target.value })}
          list={form.kind === "anthropic" ? ids.models : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder={form.kind === "anthropic" ? DEFAULT_ANTHROPIC_MODEL : "the model id your endpoint serves"}
        />
        {form.kind === "anthropic" ? (
          <datalist id={ids.models}>
            {ANTHROPIC_MODEL_CHOICES.map((model) => (
              <option key={model} value={model} />
            ))}
          </datalist>
        ) : null}
      </div>

      {form.kind === "openai-compatible" ? (
        <div className="mt-4">
          <label className="field-label" htmlFor={ids.url}>
            Base URL
          </label>
          <input
            id={ids.url}
            className="field mono-field"
            inputMode="url"
            value={form.baseUrl}
            onChange={(event) => edit({ ...form, baseUrl: event.target.value })}
            autoComplete="off"
            spellCheck={false}
            placeholder="https://api.openai.com/v1"
            aria-describedby={ids.urlHelp}
            aria-invalid={urlProblem ? true : undefined}
          />
          <p id={ids.urlHelp} className="field-help">
            {urlProblem ??
              "The address that ends in /v1. The endpoint must allow requests from a browser page (CORS); some local servers need that switched on."}
          </p>
        </div>
      ) : null}

      <div role="status" className="mt-4 min-h-5 text-sm text-fg-2 [overflow-wrap:anywhere]">
        <TestOutcome test={test} />
      </div>

      <div className="mt-3 text-xs leading-normal text-fg-3">
        The key is stored in this browser’s local storage and is sent only to the provider chosen above, straight from
        this page. Usage is billed to your own account.
      </div>

      <div className="-mx-5 mt-4 flex flex-wrap items-center gap-2 border-t border-border px-5 pt-4">
        {provider ? (
          <button type="button" className="btn btn-ghost" onClick={forget}>
            Forget key
          </button>
        ) : null}
        <div className="flex-1" />
        <button
          type="button"
          className="btn btn-secondary"
          disabled={!config || test.status === "running"}
          aria-busy={test.status === "running"}
          onClick={() => void runTest()}
        >
          {test.status === "running" ? <Loader2 className="animate-spin" aria-hidden /> : null}
          Test
        </button>
        <button type="submit" className="btn btn-primary" disabled={!config}>
          Save
        </button>
      </div>
    </form>
  );
}

function ProviderOption({
  kind,
  name,
  detail,
  form,
  onPick,
}: {
  kind: ProviderKind;
  name: string;
  detail: string;
  form: ProviderForm;
  onPick(kind: ProviderKind): void;
}) {
  const detailId = useId();
  return (
    <label className="provider-option">
      <input
        type="radio"
        name="provider-kind"
        value={kind}
        checked={form.kind === kind}
        onChange={() => onPick(kind)}
        aria-label={name}
        aria-describedby={detailId}
      />
      <span className="min-w-0">
        <span className="block text-sm font-medium text-fg">{name}</span>
        <span id={detailId} className="block text-xs text-fg-3 [overflow-wrap:anywhere]">
          {detail}
        </span>
      </span>
    </label>
  );
}

function TestOutcome({ test }: { test: TestState }) {
  switch (test.status) {
    case "idle":
      return null;
    case "running":
      return <>Sending one short request…</>;
    case "passed":
      return (
        <>
          <span className="font-mono text-fg">{test.model}</span> answered. The key works.
        </>
      );
    case "failed":
      return <>Test failed: {test.message}</>;
    case "forgotten":
      return <>The key is forgotten. Model features are off until you add one.</>;
  }
}
