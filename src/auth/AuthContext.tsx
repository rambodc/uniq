import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { auth, authReady } from "../core/firebase";
import { getAccess, getAccessWithRetry, type Access, type Profile } from "../core/api";
import type { MiniAppId, UserType } from "./miniApps";
import { clearWellsListState } from "../wells/listState";
import { accessErrorMessage } from "./signInMessages";

export type AuthState = {
  user: User | null;
  loading: boolean;
  type: UserType | null;
  miniApps: MiniAppId[];
  profile: Profile | null;
  refreshAccess: () => Promise<void>;
  accessError: string | null;
  accessLoading: boolean;
  can: (app: MiniAppId) => boolean;
  /** Wells Inventory shows list prices next to quantities for this user (a per-user switch, off by default). */
  showPricing: boolean;
  logout: () => Promise<void>;
};
const NO_ACCESS: Access = { type: null, miniApps: [], profile: null };
const Context = createContext<AuthState | null>(null);

function AuthProviderLive({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [access, setAccess] = useState<{ uid: string; value: Access } | null>(null);
  const [accessError, setAccessError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let stop: (() => void) | undefined;
    const fallback = window.setTimeout(() => { if (active) setLoading(false); }, 8_000);
    void authReady.then(() => {
      if (!active) return;
      stop = onAuthStateChanged(auth, (next) => {
        if (!active) return;
        window.clearTimeout(fallback);
        setUser(next);
        setLoading(false);
      });
    });
    return () => { active = false; window.clearTimeout(fallback); stop?.(); };
  }, []);

  const uid = user?.uid;
  const verified = user?.emailVerified === true;
  const [accessAttempt, setAccessAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    if (!uid || !verified) return () => { active = false; };
    getAccessWithRetry().then((result) => {
      if (active) { setAccess({ uid, value: result }); setAccessError(null); }
    }, (cause: unknown) => {
      if (active) { setAccess({ uid, value: NO_ACCESS }); setAccessError(accessErrorMessage(cause)); }
    });
    return () => { active = false; };
  }, [uid, verified, accessAttempt]);

  // Back on screen after the app was in the background: if the access check had failed, check again instead of staying locked out.
  const accessFailed = accessError !== null;
  useEffect(() => {
    if (!accessFailed) return;
    const recheck = () => { if (document.visibilityState === "visible") setAccessAttempt((n) => n + 1); };
    document.addEventListener("visibilitychange", recheck);
    window.addEventListener("pageshow", recheck);
    window.addEventListener("online", recheck);
    return () => { document.removeEventListener("visibilitychange", recheck); window.removeEventListener("pageshow", recheck); window.removeEventListener("online", recheck); };
  }, [accessFailed]);

  const value = useMemo<AuthState>(() => {
    const ready = access && access.uid === uid ? access.value : null;
    const miniApps = ready?.miniApps ?? [];
    return {
      user,
      loading,
      type: ready?.type ?? null,
      miniApps,
      profile: ready?.profile ?? null,
      refreshAccess: async () => {
        const current = auth.currentUser?.uid;
        if (!current) return;
        setAccess({ uid: current, value: await getAccess() });
      },
      accessError,
      accessLoading: Boolean(user && verified && !ready),
      can: (app) => miniApps.includes(app),
      showPricing: ready?.showPricing === true,
      logout: () => { clearWellsListState(); return signOut(auth); },
    };
  }, [user, loading, uid, verified, access, accessError]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  if (import.meta.env.DEV) {
    const injected = (globalThis as { __UNIQ_PREVIEW_AUTH__?: AuthState }).__UNIQ_PREVIEW_AUTH__;
    if (injected) return <Context.Provider value={injected}>{children}</Context.Provider>;
  }
  return <AuthProviderLive>{children}</AuthProviderLive>;
}

export function useAuth() {
  const value = useContext(Context);
  if (!value) throw new Error("AuthProvider is missing");
  return value;
}
