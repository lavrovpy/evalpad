import { createContext, useContext } from "react";

import type { ProviderConfig } from "../contracts/llm";
import type { SessionStore } from "../contracts/session";

export interface AppServices {
  store: SessionStore;
  /** The visitor's model settings, or null when no key is saved in this browser. */
  provider: ProviderConfig | null;
  setProvider(config: ProviderConfig | null): void;
  openSettings(): void;
}

const AppContext = createContext<AppServices | null>(null);

export const AppProvider = AppContext.Provider;

export function useApp(): AppServices {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp is used outside <AppProvider>");
  return value;
}
