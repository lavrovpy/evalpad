import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";

const COPIED_MS = 2000;

interface CopyButtonProps {
  label: string;
  className: string;
  /** Resolves true when the text reached the clipboard. */
  onCopy(): Promise<boolean>;
}

/** A button that reads "Copied" for two seconds after a copy that worked. */
export function CopyButton({ label, className, onCopy }: CopyButtonProps) {
  // A counter rather than a flag, so a second copy restarts the two seconds.
  const [copies, setCopies] = useState(0);
  const copied = copies > 0;

  useEffect(() => {
    if (copies === 0) return;
    const timer = setTimeout(() => setCopies(0), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copies]);

  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        void onCopy().then((ok) => {
          if (ok) setCopies((n) => n + 1);
        });
      }}
    >
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
      {/* Both labels share one cell, so the button keeps its width; the hidden one is not read. */}
      <span className="grid">
        <span className={copied ? "col-start-1 row-start-1 invisible" : "col-start-1 row-start-1"}>{label}</span>
        <span className={copied ? "col-start-1 row-start-1" : "col-start-1 row-start-1 invisible"}>Copied</span>
      </span>
    </button>
  );
}
