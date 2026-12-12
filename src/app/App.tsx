import { useCallback, useMemo, useState } from "react";

import type { ProviderConfig } from "../contracts/llm";
import { createIdbStore } from "../core/storage/idbStore";
import { clearProvider, loadProvider, saveProvider } from "../core/storage/settings";
import { ToastHost } from "../ui/Toast";
import { AppProvider, useApp, type AppServices } from "./AppContext";
import { ExportScreen } from "./export/ExportScreen";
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
            <p className="muted text-sm">Loading…</p>
          ) : (
            <div>
              <h1 className="title text-xl">
                {handle.status === "missing" ? "This session is not in this browser" : "The session could not be read"}
              </h1>
              <p className="mt-2 text-sm">
                Sessions are stored in the browser that made them.{" "}
                <a className="link" href={hrefFor({ screen: "home" })}>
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
    <SessionProvider value={{ session, dispatch: handle.dispatch, rename: handle.rename }}>
      <TopBar route={route} session={{ name: session.meta.name, counts: session.meta.counts }} />
      {handle.saveError ? (
        <p role="alert" className="border-b border-border bg-bad-soft px-4 py-2 text-sm text-fg">
          Your last change is not saved: {handle.saveError}
        </p>
      ) : null}
      {route.screen === "export" ? <ExportScreen /> : <ReviewScreen />}
    </SessionProvider>
  );
}
