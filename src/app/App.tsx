import { useCallback, useMemo, useState } from "react";

import { Alert } from "@/components/ui/alert";

import type { ProviderConfig } from "../contracts/llm";
import { createIdbStore } from "../core/storage/idbStore";
import { clearProvider, loadProvider, saveProvider } from "../core/storage/settings";
import { ToastHost } from "../ui/Toast";
import { AppProvider, useApp, type AppServices } from "./AppContext";
import { ExportScreen } from "./export/ExportScreen";
import { ScoreExportScreen } from "./export/ScoreExportScreen";
import { HomeScreen } from "./home/HomeScreen";
import { ReviewScreen } from "./review/ReviewScreen";
import { hrefFor, useRoute, type Route } from "./route";
import { SessionProvider } from "./SessionContext";
import { SettingsDialog } from "./settings/SettingsDialog";
import { TopBar } from "./TopBar";
import { useSession } from "./useSession";

const readProvider = (): ProviderConfig | null => {
  try {
    return loadProvider(localStorage);
  } catch {
    return null;
  }
};

export function App() {
  const route = useRoute();
  const store = useMemo(() => createIdbStore(), []);
  const [provider, setProviderState] = useState<ProviderConfig | null>(readProvider);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const setProvider = useCallback((config: ProviderConfig | null) => {
    try {
      if (config) saveProvider(localStorage, config);
      else clearProvider(localStorage);
    } catch {
      /* storage blocked: the key lasts for this visit */
    }
    setProviderState(config);
  }, []);

  const services = useMemo<AppServices>(
    () => ({ store, provider, setProvider, openSettings: () => setSettingsOpen(true) }),
    [store, provider, setProvider],
  );

  return (
    <AppProvider value={services}>
      <ToastHost>
        <div className="flex h-full flex-col">
          {route.screen === "home" ? (
            <>
              <TopBar route={route} />
              <HomeScreen />
            </>
          ) : (
            <SessionScreens key={route.sessionId} route={route} />
          )}
        </div>
        <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      </ToastHost>
    </AppProvider>
  );
}

function SessionScreens({ route }: { route: Exclude<Route, { screen: "home" }> }) {
  const { store } = useApp();
  const handle = useSession(store, route.sessionId);
  const { session } = handle;

  if (handle.status !== "ready" || !session) {
    return (
      <>
        <TopBar route={route} />
        <main className="grid flex-1 place-items-center p-8 text-center">
          {handle.status === "loading" ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : (
            <div>
              <h1 className="font-heading text-xl font-semibold">
                {handle.status === "missing" ? "This session is not in this browser" : "The session could not be read"}
              </h1>
              <p className="mt-2 text-sm">
                Sessions are stored in the browser that made them.{" "}
                <a className="font-medium underline underline-offset-4" href={hrefFor({ screen: "home" })}>
                  Start from the home screen
                </a>
                .
              </p>
            </div>
          )}
        </main>
      </>
    );
  }

  return (
    <SessionProvider value={{ session, dispatch: handle.dispatch }}>
      <TopBar
        route={route}
        session={{ name: session.meta.name, counts: session.meta.counts, scoring: session.corpus.scoring !== undefined }}
      />
      {handle.saveError ? (
        <Alert variant="destructive" className="rounded-none border-x-0 border-t-0 px-4">
          Your last change is not saved: {handle.saveError}
        </Alert>
      ) : null}
      {route.screen === "review" ? <ReviewScreen /> : session.corpus.scoring ? <ScoreExportScreen /> : <ExportScreen />}
    </SessionProvider>
  );
}
