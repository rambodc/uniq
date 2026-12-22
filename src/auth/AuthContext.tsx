import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { auth, authReady } from "../core/firebase";
import { getAccess, getAccessWithRetry, type Access, type Profile } from "../core/api";
import type { MiniAppId, UserType } from "./miniApps";
import { clearWellsListState } from "../wells/listState";
import { accessErrorMessage } from "./signInMessages";
import { partnerAppToMiniApp } from "../embed/embedConfig";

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
  /** Per-super-admin Builder option: show the floating Report button at the bottom right of portal pages. */
  showReportButton: boolean;
  /** True when signed in via a partner embed Custom Auth Token (external: true claim). */
  isExternal?: boolean;
  /** Partner app IDs granted on the external token (e.g. ["uniq-wells"] or ["inventory"]). */
  allowedPartnerApps?: string[];
  logout: () => Promise<void>;
};
const NO_ACCESS: Access = { type: null, miniApps: [], profile: null };
const Context = createContext<AuthState | null>(null);

type ExternalAccess = { uid: string; allowedPartnerApps: string[]; miniApps: MiniAppId[] };

function AuthProviderLive({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [access, setAccess] = useState<{ uid: string; value: Access } | null>(null);
  const [externalAccess, setExternalAccess] = useState<ExternalAccess | null>(null);
  const [claimsCheckedUid, setClaimsCheckedUid] = useState<string | null>(null);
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
        if (!next) {
          setExternalAccess(null);
          setClaimsCheckedUid(null);
        }
        setLoading(false);
      });
    });
    return () => { active = false; window.clearTimeout(fallback); stop?.(); };
  }, []);

  const uid = user?.uid;
  const verified = user?.emailVerified === true;
  const [accessAttempt, setAccessAttempt] = useState(0);

  // Inspect custom claims first so external partner SSO tokens resolve without a users/{uid} doc or emailVerified.
  useEffect(() => {
    let active = true;
    if (!user || !uid) return () => { active = false; };
    user.getIdTokenResult().then((tokenResult) => {
      if (!active) return;
      const claims = tokenResult.claims as { external?: unknown; allowedApps?: unknown };
      if (claims.external === true && Array.isArray(claims.allowedApps)) {
        const partnerApps = claims.allowedApps.filter((a): a is string => typeof a === "string");
        const mapped = partnerApps.map(partnerAppToMiniApp).filter((id): id is MiniAppId => id !== null);
        setExternalAccess({ uid, allowedPartnerApps: partnerApps, miniApps: mapped });
      } else {
        setExternalAccess(null);
      }
      setClaimsCheckedUid(uid);
    }).catch(() => {
      if (!active) return;
      setExternalAccess(null);
      setClaimsCheckedUid(uid);
    });
    return () => { active = false; };
  }, [user, uid]);

  const isExternalForUid = Boolean(uid && externalAccess && externalAccess.uid === uid);
  const claimsReady = !uid || claimsCheckedUid === uid;

  useEffect(() => {
    let active = true;
    if (!uid || !verified || !claimsReady || isExternalForUid) return () => { active = false; };
    getAccessWithRetry().then((result) => {
      if (active) { setAccess({ uid, value: result }); setAccessError(null); }
    }, (cause: unknown) => {
      if (active) { setAccess({ uid, value: NO_ACCESS }); setAccessError(accessErrorMessage(cause)); }
    });
    return () => { active = false; };
  }, [uid, verified, claimsReady, isExternalForUid, accessAttempt]);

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
    if (isExternalForUid && externalAccess) {
      return {
        user,
        loading,
        type: null,
        miniApps: externalAccess.miniApps,
        profile: null,
        refreshAccess: async () => {},
        accessError: null,
        accessLoading: false,
        can: (app) => externalAccess.miniApps.includes(app),
        showPricing: false,
        showReportButton: false,
        isExternal: true,
        allowedPartnerApps: externalAccess.allowedPartnerApps,
        logout: () => { clearWellsListState(); return signOut(auth); },
      };
    }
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
      accessLoading: Boolean(user && (!claimsReady || (verified && !ready))),
      can: (app) => miniApps.includes(app),
      showPricing: ready?.showPricing === true,
      showReportButton: ready?.showReportButton === true,
      isExternal: false,
      allowedPartnerApps: [],
      logout: () => { clearWellsListState(); return signOut(auth); },
    };
  }, [user, loading, uid, verified, claimsReady, isExternalForUid, externalAccess, access, accessError]);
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
