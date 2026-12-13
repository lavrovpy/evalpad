import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

/** A closed-by-default section with a one-line label, for context the reviewer opens on demand. */
export function Disclosure({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <Collapsible className={cn("rounded-lg border border-border", className)}>
      <CollapsibleTrigger className="group flex w-full items-center gap-1.5 rounded-lg px-3 py-2 text-left text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
        <ChevronRight aria-hidden className="size-3.5 shrink-0 transition-transform group-data-panel-open:rotate-90" />
        {label}
      </CollapsibleTrigger>
      {/* Hidden until found: find-in-page reaches text in a closed panel and opens it. */}
      <CollapsibleContent hiddenUntilFound className="px-3 pt-1 pb-3">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}
