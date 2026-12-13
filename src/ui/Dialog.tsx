import { XIcon } from "lucide-react";
import { useRef, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog as DialogRoot,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

interface DialogProps {
  open: boolean;
  title: string;
  onClose(): void;
  children: ReactNode;
  /** Buttons, right-aligned under the body. */
  footer?: ReactNode;
  wide?: boolean;
}

/**
 * A modal with a focus trap, Escape and a backdrop. A press that starts inside and ends on the
 * backdrop, such as a text selection dragged out of a field, does not close it.
 */
export function Dialog({ open, title, onClose, children, footer, wide }: DialogProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  return (
    <DialogRoot
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        // Close first, so an arrow key pressed on opening cannot change a radio choice in the body.
        initialFocus={closeRef}
        className={cn(
          "flex max-h-[calc(100vh-48px)] flex-col gap-0 p-0",
          wide ? "sm:max-w-[760px]" : "sm:max-w-[560px]",
        )}
      >
        <DialogHeader className="flex-row items-center justify-between gap-4 px-4 pt-4 pb-3">
          <DialogTitle className="text-lg">{title}</DialogTitle>
          <DialogClose
            ref={closeRef}
            render={<Button type="button" variant="ghost" size="icon-sm" aria-label="Close" />}
          >
            <XIcon aria-hidden />
          </DialogClose>
        </DialogHeader>
        <div className="min-h-0 overflow-auto px-4 pb-4">{children}</div>
        {footer ? <DialogFooter className="m-0">{footer}</DialogFooter> : null}
      </DialogContent>
    </DialogRoot>
  );
}
