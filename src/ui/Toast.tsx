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

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const value = useMemo(() => show, [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* The live region stays mounted so a screen reader announces each new message. */}
      <div role="status" aria-live="polite">
        {toast ? (
          <div className="toast" key={toast.key}>
            <span>{toast.message}</span>
            {toast.action ? (
              <button
                type="button"
                onClick={() => {
                  toast.action?.run();
                  setToast(null);
                }}
              >
                {toast.action.label}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): (toast: ToastSpec) => void {
  return useContext(ToastContext);
}
