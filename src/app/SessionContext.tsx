import { createContext, useContext } from "react";

import type { ReviewAction } from "../contracts/review";
import type { Session } from "../contracts/session";

/** A loaded session and the one way to change it. The review and export screens read this. */
export interface SessionApi {
  session: Session;
  dispatch(action: ReviewAction): void;
  rename(name: string): void;
}

const SessionContext = createContext<SessionApi | null>(null);

export const SessionProvider = SessionContext.Provider;

export function useSessionApi(): SessionApi {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSessionApi is used outside <SessionProvider>");
  return value;
}
