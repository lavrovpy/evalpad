import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

export interface ToastSpec {
  message: string;
  /** One follow-up, such as Undo. */
  action?: { label: string; run(): void };
}

const ToastContext = createContext<(toast: ToastSpec) => void>(() => undefined);

const SHOWN_MS = 4500;

export function ToastHost({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<(ToastSpec & { key: number }) | null>(null);
  const counter = useRef(0);

  const show = useCallback((spec: ToastSpec) => {
    counter.current += 1;
    setToast({ ...spec, key: counter.current });
  }, []);

  const dismiss = useCallback(() => setToast(null), []);

  const value = useMemo(() => show, [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* The live region stays mounted so a screen reader announces each new message. */}
      <div role="status" aria-live="polite">
        {toast ? <ToastView key={toast.key} toast={toast} onDone={dismiss} /> : null}
      </div>
    </ToastContext.Provider>
  );
}

/** One toast. Keyed by the host, so a new toast starts with its own timer and hover state. */
function ToastView({ toast, onDone }: { toast: ToastSpec; onDone(): void }) {
  // The timer waits while the pointer or the focus is on the toast, so Undo cannot vanish
  // under the hand that is reaching for it.
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (hovered || focused) return;
    const timer = setTimeout(onDone, SHOWN_MS);
    return () => clearTimeout(timer);
  }, [hovered, focused, onDone]);

  return (
    <div
      className="toast"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
          setFocused(false);
        }
      }}
    >
      <span>{toast.message}</span>
      {toast.action ? (
        <button
          type="button"
          onClick={() => {
            toast.action?.run();
            onDone();
          }}
        >
          {toast.action.label}
        </button>
      ) : null}
    </div>
  );
}

export function useToast(): (toast: ToastSpec) => void {
  return useContext(ToastContext);
}
