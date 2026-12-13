import { Kbd } from "@/components/ui/kbd";

/**
 * A key shown beside a control. It is hidden from assistive technology so the control's
 * accessible name stays exactly its label; the control carries aria-keyshortcuts instead.
 * review.css hides it on touch layouts.
 */
export function KeyHint({ children }: { children: string }) {
  return (
    <span aria-hidden="true" className="key-hint inline-flex">
      <Kbd>{children}</Kbd>
    </span>
  );
}
