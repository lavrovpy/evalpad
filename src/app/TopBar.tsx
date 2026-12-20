import { KeyRound, Lock, Moon, Sun } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { APP_NAME, REPO_URL } from "../brand";
import type { ReviewCounts } from "../contracts/review";
import { useApp } from "./AppContext";
import { hrefFor, type Route } from "./route";
import { useTheme } from "./theme";

interface TopBarProps {
  route: Route;
  /** The open session, when a session screen is showing. */
  session?: { name: string; counts: ReviewCounts; scoring: boolean };
}

export function TopBar({ route, session }: TopBarProps) {
  const { provider, openSettings } = useApp();
  const [theme, toggleTheme] = useTheme();
  const sessionId = route.screen === "home" ? null : route.sessionId;

  return (
    <header
      className="flex shrink-0 items-center gap-2 border-b border-border bg-background px-3 min-[900px]:gap-4 min-[900px]:px-4"
      style={{ height: "var(--topbar-h)" }}
    >
      <a
        href={hrefFor({ screen: "home" })}
        className="shrink-0 font-heading text-lg font-semibold no-underline"
        aria-label={`${APP_NAME} home`}
      >
        {APP_NAME}
      </a>

      {session && sessionId ? (
        <>
          <span className="min-w-0 max-w-[28ch] truncate text-sm text-muted-foreground" title={session.name}>
            {session.name}
          </span>
          <nav className="flex shrink-0 items-center gap-1" aria-label="Session">
            <TabLink href={hrefFor({ screen: "review", sessionId })} active={route.screen === "review"}>
              review
            </TabLink>
            <TabLink href={hrefFor({ screen: "export", sessionId })} active={route.screen === "export"}>
              export
            </TabLink>
          </nav>
          {/* Below 900px the review screen's own bar carries the position instead. */}
          <span className="hidden text-xs text-muted-foreground tabular-nums min-[900px]:inline" data-testid="progress">
            <span className="font-medium text-foreground">{session.counts.reviewed}</span> of {session.counts.total}{" "}
            {session.scoring ? "scored" : "reviewed"}
            {session.counts.bad > 0 ? <> · {session.counts.bad} bad</> : null}
            {session.counts.parked > 0 ? <> · {session.counts.parked} not sure</> : null}
          </span>
        </>
      ) : null}

      <div className="flex-1" />

      <span
        className="hidden items-center gap-1.5 text-xs text-muted-foreground min-[900px]:inline-flex"
        title="Your chat history is stored in this browser only. Nothing is uploaded. Model calls, if you add a key, go straight from this page to the provider."
      >
        <Lock size={13} strokeWidth={1.5} aria-hidden />
        stays in this browser
      </span>

      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="max-[899px]:w-7 max-[899px]:px-0"
        aria-label={provider ? provider.model : "add a key"}
        onClick={openSettings}
      >
        <KeyRound aria-hidden />
        <span className="hidden min-[900px]:inline">{provider ? provider.model : "add a key"}</span>
      </Button>

      <a
        className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "hidden min-[900px]:inline-flex")}
        href={REPO_URL}
        target="_blank"
        rel="noreferrer"
      >
        source
      </a>

      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={toggleTheme}
        aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      >
        {theme === "dark" ? <Sun aria-hidden /> : <Moon aria-hidden />}
      </Button>
    </header>
  );
}

function TabLink({ href, active, children }: { href: string; active: boolean; children: string }) {
  return (
    <a
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        buttonVariants({ variant: active ? "secondary" : "ghost", size: "sm" }),
        active ? "text-foreground" : "font-normal text-muted-foreground",
      )}
    >
      {children}
    </a>
  );
}
