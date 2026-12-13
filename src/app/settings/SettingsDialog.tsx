// The model-key dialog: provider, key, model and endpoint, a one-request test, save and forget.

import { Eye, EyeOff } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Spinner } from "@/components/ui/spinner";
import { Toggle } from "@/components/ui/toggle";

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
  // The dialog unmounts its content once closed, so the form mounts on each opening and always
  // starts from the saved provider.
  return (
    <Dialog open={open} title="Model key" onClose={onClose}>
      <ModelKeyForm onDone={onClose} />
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

      <FieldGroup className="mt-5 gap-4">
        <Field>
          <FieldTitle id={ids.provider}>Provider</FieldTitle>
          <RadioGroup
            aria-labelledby={ids.provider}
            className="grid gap-2 sm:grid-cols-2"
            value={form.kind}
            onValueChange={(kind) => edit(switchKind(form, kind as ProviderKind, provider))}
          >
            <ProviderOption
              kind="anthropic"
              name="Anthropic"
              detail="Claude models, with an Anthropic API key"
            />
            <ProviderOption
              kind="openai-compatible"
              name="OpenAI-compatible"
              detail="OpenAI, OpenRouter, a local server: any /v1/chat/completions"
            />
          </RadioGroup>
        </Field>

        <Field>
          <FieldLabel htmlFor={ids.key}>API key</FieldLabel>
          <div className="flex gap-2">
            <Input
              ref={keyInput}
              id={ids.key}
              className="min-w-0 flex-1 font-mono"
              type={showKey ? "text" : "password"}
              value={form.apiKey}
              onChange={(event) => edit({ ...form, apiKey: event.target.value })}
              autoComplete="off"
              spellCheck={false}
              placeholder={form.kind === "anthropic" ? "sk-ant-…" : "sk-…"}
            />
            <Toggle variant="outline" aria-label="Show key" pressed={showKey} onPressedChange={setShowKey}>
              {showKey ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
            </Toggle>
          </div>
        </Field>

        <Field>
          <FieldLabel htmlFor={ids.model}>Model</FieldLabel>
          <Input
            id={ids.model}
            className="font-mono"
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
        </Field>

        {form.kind === "openai-compatible" ? (
          <Field data-invalid={urlProblem ? true : undefined}>
            <FieldLabel htmlFor={ids.url}>Base URL</FieldLabel>
            <Input
              id={ids.url}
              className="font-mono"
              inputMode="url"
              value={form.baseUrl}
              onChange={(event) => edit({ ...form, baseUrl: event.target.value })}
              autoComplete="off"
              spellCheck={false}
              placeholder="https://api.openai.com/v1"
              aria-describedby={ids.urlHelp}
              aria-invalid={urlProblem ? true : undefined}
            />
            <FieldDescription id={ids.urlHelp} className={urlProblem ? "text-destructive" : undefined}>
              {urlProblem ??
                "The address that ends in /v1. The endpoint must allow requests from a browser page (CORS); some local servers need that switched on."}
            </FieldDescription>
          </Field>
        ) : null}
      </FieldGroup>

      <div role="status" className="mt-4 min-h-5 text-sm text-muted-foreground [overflow-wrap:anywhere]">
        <TestOutcome test={test} />
      </div>

      <div className="mt-3 text-xs leading-normal text-muted-foreground">
        The key is stored in this browser’s local storage and is sent only to the provider chosen above, straight from
        this page. Usage is billed to your own account.
      </div>

      <DialogFooter className="mt-4">
        {provider ? (
          <Button type="button" variant="ghost" onClick={forget}>
            Forget key
          </Button>
        ) : null}
        <div className="flex-1" />
        <Button
          type="button"
          variant="outline"
          disabled={!config || test.status === "running"}
          aria-busy={test.status === "running"}
          onClick={() => void runTest()}
        >
          {test.status === "running" ? <Spinner aria-hidden /> : null}
          Test
        </Button>
        <Button type="submit" disabled={!config}>
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}

function ProviderOption({ kind, name, detail }: { kind: ProviderKind; name: string; detail: string }) {
  const detailId = useId();
  return (
    <FieldLabel>
      <Field orientation="horizontal">
        <RadioGroupItem value={kind} aria-label={name} aria-describedby={detailId} />
        <FieldContent className="min-w-0">
          <FieldTitle>{name}</FieldTitle>
          <FieldDescription id={detailId} className="text-xs [overflow-wrap:anywhere]">
            {detail}
          </FieldDescription>
        </FieldContent>
      </Field>
    </FieldLabel>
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
          <span className="font-mono text-foreground">{test.model}</span> answered. The key works.
        </>
      );
    case "failed":
      return <>Test failed: {test.message}</>;
    case "forgotten":
      return <>The key is forgotten. Model features are off until you add one.</>;
  }
}
