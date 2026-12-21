import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { isPartnerEmbedApp, parseReturnUrl, type PartnerEmbedAppId } from "./embedConfig";

const STORAGE_KEY = "uniqenergy.embedSession";

type StoredEmbed = {
  app: PartnerEmbedAppId;
  hideBack: boolean;
  returnUrl: string | null;
};

export type EmbedState = {
  active: boolean;
  app: PartnerEmbedAppId | null;
  hideBack: boolean;
  returnUrl: string | null;
  activate: (cfg: StoredEmbed) => void;
  clear: () => void;
  close: () => void;
};

function readStored(): StoredEmbed | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredEmbed>;
    if (!isPartnerEmbedApp(parsed.app)) return null;
    return {
      app: parsed.app,
      hideBack: parsed.hideBack === true,
      returnUrl: parseReturnUrl(parsed.returnUrl),
    };
  } catch {
    return null;
  }
}

const DEFAULT_EMBED: EmbedState = {
  active: false,
  app: null,
  hideBack: false,
  returnUrl: null,
  activate: () => {},
  clear: () => {},
  close: () => {},
};

const EmbedContext = createContext<EmbedState>(DEFAULT_EMBED);

export function EmbedProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<StoredEmbed | null>(() => {
    if (typeof window === "undefined") return null;
    return readStored();
  });

  const activate = useCallback((cfg: StoredEmbed) => {
    setState(cfg);
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    } catch {
      /* private mode / blocked third-party storage */
    }
  }, []);

  const clear = useCallback(() => {
    setState(null);
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }, []);

  const close = useCallback(() => {
    const app = state?.app ?? null;
    if (typeof window !== "undefined") {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: "uniqenergy:embed:close", app }, "*");
      }
      if (state?.returnUrl) {
        window.location.assign(state.returnUrl);
        return;
      }
      if (window.opener && !window.opener.closed) {
        window.close();
      }
    }
  }, [state]);

  const value = useMemo<EmbedState>(() => ({
    active: state !== null,
    app: state?.app ?? null,
    hideBack: state?.hideBack === true,
    returnUrl: state?.returnUrl ?? null,
    activate,
    clear,
    close,
  }), [state, activate, clear, close]);

  return <EmbedContext.Provider value={value}>{children}</EmbedContext.Provider>;
}

export function useEmbed(): EmbedState {
  return useContext(EmbedContext);
}
