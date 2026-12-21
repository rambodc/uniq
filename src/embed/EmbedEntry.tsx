import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { inMemoryPersistence, setPersistence, signInWithCustomToken } from "firebase/auth";
import { auth } from "../core/firebase";
import { useAuth } from "../auth/AuthContext";
import { previewActive } from "../auth/preview";
import { BrandLoader } from "../core/loaders";
import {
  extractEmbedParams,
  isAllowedEmbedOrigin,
  isPartnerEmbedApp,
  PARTNER_EMBED_AUTH_URL,
  PARTNER_EMBED_META,
  type PartnerEmbedAppId,
} from "./embedConfig";
import { useEmbed } from "./EmbedContext";

type Status =
  | { kind: "loading"; label: string }
  | { kind: "waiting" }
  | { kind: "error"; title: string; message: string };

export default function EmbedEntry() {
  const { appId } = useParams<{ appId?: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { isExternal, allowedPartnerApps, loading: authLoading } = useAuth();
  const embed = useEmbed();
  const { activate: activateEmbed } = embed;
  const validApp: PartnerEmbedAppId | null = isPartnerEmbedApp(appId) ? appId : null;
  const [status, setStatus] = useState<Status>(() => ({
    kind: "loading",
    label: validApp ? `Opening ${PARTNER_EMBED_META[validApp].label}…` : "Signing in…",
  }));
  const exchangingRef = useRef(false);

  const exchangeToken = useCallback(async (signedToken: string, targetApp: PartnerEmbedAppId) => {
    if (exchangingRef.current) return;
    exchangingRef.current = true;
    try {
      const response = await fetch(PARTNER_EMBED_AUTH_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: signedToken }),
      });
      const body = (await response.json().catch(() => ({}))) as { customToken?: string; app?: string; error?: string };
      if (!response.ok || !body.customToken) {
        setStatus({
          kind: "error",
          title: "Could not open mini app",
          message: body.error || "The sign-in handoff token was rejected or has expired.",
        });
        exchangingRef.current = false;
        return;
      }
      if (body.app && body.app !== targetApp) {
        setStatus({
          kind: "error",
          title: "Access restricted",
          message: "This handoff token is scoped to a different mini app.",
        });
        exchangingRef.current = false;
        return;
      }
      await setPersistence(auth, inMemoryPersistence);
      await signInWithCustomToken(auth, body.customToken);
      navigate(PARTNER_EMBED_META[targetApp].route, { replace: true });
    } catch {
      setStatus({
        kind: "error",
        title: "Connection error",
        message: "Could not reach UniqEnergy sign-in. Please close and reopen this mini app.",
      });
      exchangingRef.current = false;
    }
  }, [navigate]);

  useEffect(() => {
    if (!validApp) return;
    let cancelled = false;
    const params = extractEmbedParams(location.search, location.hash);

    // Strip any token from the browser URL immediately so it never lingers in history.
    if (params.token && typeof window !== "undefined") {
      const cleanUrl = `${location.pathname}${params.cleanedSearch}${params.cleanedHash}`;
      window.history.replaceState(window.history.state, "", cleanUrl);
    }

    activateEmbed({
      app: validApp,
      hideBack: params.hideBack,
      returnUrl: params.returnUrl,
    });

    if (previewActive()) {
      navigate(PARTNER_EMBED_META[validApp].route, { replace: true });
      return;
    }

    if (params.token) {
      const tok = params.token;
      queueMicrotask(() => { if (!cancelled) void exchangeToken(tok, validApp); });
      return;
    }

    if (!authLoading && isExternal && allowedPartnerApps?.includes(validApp)) {
      navigate(PARTNER_EMBED_META[validApp].route, { replace: true });
      return;
    }

    const inIframe = typeof window !== "undefined" && window.parent !== window;
    if (inIframe) {
      window.parent.postMessage({ type: "uniqenergy:embed:ready", app: validApp }, "*");
      queueMicrotask(() => { if (!cancelled) setStatus({ kind: "waiting" }); });
    } else if (!authLoading) {
      queueMicrotask(() => {
        if (!cancelled) {
          setStatus({
            kind: "error",
            title: "Sign-in token required",
            message: "Open this mini app from your partner dashboard so a fresh handoff token can be provided.",
          });
        }
      });
    }
    return () => { cancelled = true; };
  }, [validApp, location.pathname, location.search, location.hash, authLoading, isExternal, allowedPartnerApps, activateEmbed, exchangeToken, navigate]);

  useEffect(() => {
    if (!validApp) return;
    const onMessage = (event: MessageEvent) => {
      if (!isAllowedEmbedOrigin(event.origin)) return;
      const data = event.data as { type?: unknown; token?: unknown } | null;
      if (!data || data.type !== "uniqenergy:embed:auth" || typeof data.token !== "string" || !data.token.trim()) return;
      setStatus({ kind: "loading", label: `Opening ${PARTNER_EMBED_META[validApp].label}…` });
      void exchangeToken(data.token.trim(), validApp);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [validApp, exchangeToken]);

  if (!validApp) {
    return (
      <main className="portal-center">
        <div>
          <h1 style={{ fontSize: "1.25rem", marginBottom: "0.5rem" }}>Mini app not available</h1>
          <p>This mini app is not enabled for partner embed access.</p>
          {embed.active && !embed.hideBack && (
            <button type="button" className="button-primary" onClick={embed.close}>Back</button>
          )}
        </div>
      </main>
    );
  }

  if (status.kind === "loading") {
    return <BrandLoader page label={status.label} />;
  }

  if (status.kind === "waiting") {
    return <BrandLoader page label={`Connecting to ${PARTNER_EMBED_META[validApp].label}…`} />;
  }

  return (
    <main className="portal-center">
      <div>
        <h1 style={{ fontSize: "1.25rem", marginBottom: "0.5rem" }}>{status.title}</h1>
        <p>{status.message}</p>
        {!embed.hideBack && (embed.returnUrl || (typeof window !== "undefined" && window.parent !== window)) && (
          <button type="button" className="button-primary" onClick={embed.close}>Back</button>
        )}
      </div>
    </main>
  );
}
