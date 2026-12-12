import { Kbd } from "../../ui/Kbd";

/**
 * A key shown beside a control. It is hidden from assistive technology so the control's
 * accessible name stays exactly its label; the control carries aria-keyshortcuts instead.
 */
export function KeyHint({ children }: { children: string }) {
  return (
    <span aria-hidden="true" className="inline-flex">
      <Kbd>{children}</Kbd>
    </span>
  );
}
