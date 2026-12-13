import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { toast as sonner } from "sonner";

import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";

export interface ToastSpec {
  message: string;
  /** One follow-up, such as Undo. */
  action?: { label: string; run(): void };
}

const ToastContext = createContext<(toast: ToastSpec) => void>(() => undefined);

const SHOWN_MS = 4500;

/** Where the toasts sit above the bottom edge. A screen with a bar along the bottom sets
 * `--toast-bottom` on an ancestor, such as body, to lift them above it. */
const BOTTOM = "var(--toast-bottom, 20px)";

export function ToastHost({ children }: { children: ReactNode }) {
  const shown = useRef<string | number | null>(null);

  const show = useCallback((spec: ToastSpec) => {
    if (shown.current !== null) sonner.dismiss(shown.current);
    // Sonner's own timer pauses on hover but not on focus, so each toast keeps its own.
    shown.current = sonner.custom((id) => <ToastView toast={spec} onDone={() => sonner.dismiss(id)} />, {
      duration: Infinity,
    });
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <Toaster
        position="bottom-center"
        offset={{ bottom: BOTTOM }}
        mobileOffset={{ bottom: BOTTOM }}
        visibleToasts={1}
        // The default Alt+T jumps focus into the toasts, which would take it from a field mid-typing.
        hotkey={[]}
        customAriaLabel="Notifications"
        // Sonner sizes a custom toast's <li> to its content and pins it to the left of a 356px
        // column, which put the toast over the review footer's position counter. A full-width,
        // click-through <li> centres the toast and leaves the footer clickable beside it.
        toastOptions={{ classNames: { toast: "cn-toast w-full! flex justify-center pointer-events-none" } }}
      />
    </ToastContext.Provider>
  );
}

/** One toast. The timer waits while the pointer or the focus is on it, so Undo cannot vanish
 * under the hand that is reaching for it. */
function ToastView({ toast, onDone }: { toast: ToastSpec; onDone(): void }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (hovered || focused) return;
    const timer = setTimeout(onDone, SHOWN_MS);
    return () => clearTimeout(timer);
  }, [hovered, focused, onDone]);

  useEffect(() => {
    const own = ref.current;
    if (!own) return;
    // Sonner wraps the toast in a focusable <li>, one Tab stop before Undo; focus resting there
    // must hold the timer too.
    const root = own.closest<HTMLElement>("[data-sonner-toast]") ?? own;
    const onFocusIn = () => setFocused(true);
    const onFocusOut = (event: FocusEvent) => {
      if (!(event.relatedTarget instanceof Node && root.contains(event.relatedTarget))) setFocused(false);
    };
    root.addEventListener("focusin", onFocusIn);
    root.addEventListener("focusout", onFocusOut);
    return () => {
      root.removeEventListener("focusin", onFocusIn);
      root.removeEventListener("focusout", onFocusOut);
    };
  }, []);

  return (
    <div
      ref={ref}
      className="toast pointer-events-auto flex w-fit max-w-full items-center gap-3 rounded-lg border bg-popover px-4 py-3 text-sm text-popover-foreground shadow-lg"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <span className="min-w-0 flex-1">{toast.message}</span>
      {toast.action ? (
        <Button
          type="button"
          size="sm"
          onClick={() => {
            toast.action?.run();
            onDone();
          }}
        >
          {toast.action.label}
        </Button>
      ) : null}
    </div>
  );
}

export function useToast(): (toast: ToastSpec) => void {
  return useContext(ToastContext);
}
