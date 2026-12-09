import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useAuth } from "./AuthContext";
import { AppIcon } from "./AppIcon";
import { ICONS, miniAppById, type MiniAppId } from "./miniApps";
import { ThemeToggle } from "./Theme";

/** Shared chrome for every mini app: the same top bar, logo, and Back button as Profile. */
export function PageShell({ title, eyebrow, appId, back, backTo = "/dashboard", watermark, hideHead, children }: {
  title: string;
  eyebrow?: string;
  appId?: MiniAppId;
  back?: boolean;
  backTo?: string;
  watermark?: boolean;
  /** The page draws its own title block (e.g. a hero with the h1). */
  hideHead?: boolean;
  children: ReactNode;
}) {
  const { profile } = useAuth();
  const app = appId ? miniAppById(appId) : null;
  const Icon = app ? ICONS[app.icon] : null;
  return <div className={watermark ? "portal-shell portal-shell-mark" : "portal-shell"} style={app ? { "--accent": app.accent } as CSSProperties : undefined}>
    {watermark && <div className="portal-watermark" aria-hidden="true" />}
    <header className="portal-bar">
      <Link to="/dashboard" className="portal-brand">
        <img src="/brand/uniqenergy-mark-64.png" alt="" width={32} height={32} />
        <span>UniqEnergy</span>
      </Link>
      <div className="portal-bar-actions">
        <ThemeToggle />
        {profile?.firstName && <span className="portal-firstname">{profile.firstName}</span>}
      </div>
    </header>
    <main className="portal-main">
      {back && <Link className="portal-back-link" to={backTo}><ArrowLeft size={18} aria-hidden="true" /> Back</Link>}
      {!hideHead && <div className="portal-page-head">
        {Icon && <AppIcon icon={Icon} />}
        <div>
          {eyebrow && <p className="portal-eyebrow">{eyebrow}</p>}
          <h1>{title}</h1>
        </div>
      </div>}
      {children}
    </main>
  </div>;
}

export default PageShell;
