import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "./AuthContext";
import LoadingScreen from "./LoadingScreen";
import { NOT_AUTHORIZED } from "./signInMessages";
import type { MiniAppId } from "./miniApps";
import { useEmbed } from "../embed/EmbedContext";

/** Route guard. Without `app` it only needs an account with access (the dashboard). The server enforces access again on every call. */
export default function RequireMiniApp({ app }: { app?: MiniAppId }) {
  const { user, loading, type, accessLoading, accessError, can, isExternal, logout } = useAuth();
  const embed = useEmbed();
  const location = useLocation();
  if (loading || accessLoading) return <LoadingScreen />;
  if (isExternal) {
    if (!app || !can(app)) {
      return (
        <main className="portal-center">
          <div>
            <h1 style={{ fontSize: "1.25rem", marginBottom: "0.5rem" }}>Access restricted</h1>
            <p>This embedded session is locked to its assigned mini app and cannot open other UniqEnergy pages.</p>
            {embed.active && !embed.hideBack && (
              <button type="button" className="button-primary" onClick={embed.close}>Back</button>
            )}
          </div>
        </main>
      );
    }
    return <Outlet />;
  }
  if (!user || !user.emailVerified) return <Navigate to={`/signin?next=${encodeURIComponent(location.pathname)}`} replace />;
  if (!type && accessError) return <main className="portal-center"><div><p>{accessError}</p><button type="button" className="button-primary" onClick={() => window.location.reload()}>Retry</button></div></main>;
  if (!type) return <main className="portal-center"><div><p>{NOT_AUTHORIZED}</p><button type="button" className="portal-text-button" onClick={() => void logout()}>Sign out</button></div></main>;
  if (app && !can(app)) return <Navigate to="/dashboard" replace />;
  return <Outlet />;
}
