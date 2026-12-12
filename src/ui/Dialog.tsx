import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";

interface DialogProps {
  open: boolean;
  title: string;
  onClose(): void;
  children: ReactNode;
  /** Buttons, right-aligned under the body. */
  footer?: ReactNode;
  wide?: boolean;
}

/** A modal on the native <dialog>, which brings the focus trap, Escape and the backdrop. */
export function Dialog({ open, title, onClose, children, footer, wide }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedOnBackdrop = useRef(false);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      // Tailwind's reset sets margin 0 on every element, which pins a modal to the corner.
      className="dialog m-auto"
      style={wide ? { width: "min(760px, calc(100vw - 32px))" } : undefined}
      aria-labelledby={titleId}
      onClose={onClose}
      onMouseDown={(event) => {
        pressedOnBackdrop.current = event.target === ref.current;
      }}
      onClick={(event) => {
        // A click on the backdrop lands on the dialog element itself. So does a text
        // selection dragged out of a field, which must not close the form and lose its input.
        if (event.target === ref.current && pressedOnBackdrop.current) onClose();
        pressedOnBackdrop.current = false;
      }}
    >
      <div className="flex max-h-[calc(100vh-48px)] flex-col">
        <header className="flex items-center justify-between gap-4 px-5 pt-4 pb-3">
          {/* tokens.css sizes h2 outside any cascade layer, so the size needs the important flag. */}
          <h2 id={titleId} className="title text-lg!">
            {title}
          </h2>
          <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label="Close" onClick={onClose}>
            <X />
          </button>
        </header>
        <div className="scroll px-5 pb-5">{children}</div>
        {footer ? (
          <footer className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">{footer}</footer>
        ) : null}
      </div>
    </dialog>
  );
}
