import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { AppIcon } from "./AppIcon";
import { ICONS, miniAppById, type MiniAppId } from "./miniApps";
import { ThemeToggle } from "./Theme";
import BarAvatar from "./BarAvatar";
import { useEmbed } from "../embed/EmbedContext";
import { PARTNER_EMBED_META } from "../embed/embedConfig";

/** Shared chrome for every mini app: the same top bar, logo, and Back button as Profile. */
export function PageShell({ title, eyebrow, appId, back, backTo = "/dashboard", onBack, watermark, hideHead, children }: {
  title: string;
  eyebrow?: string;
  appId?: MiniAppId;
  back?: boolean;
  backTo?: string;
  /** Replaces the Back link's default navigation (e.g. step back through history). */
  onBack?: (e: MouseEvent<HTMLAnchorElement>) => void;
  watermark?: boolean;
  /** The page draws its own title block (e.g. a hero with the h1). */
  hideHead?: boolean;
  children: ReactNode;
}) {
  const app = appId ? miniAppById(appId) : null;
  const Icon = app ? ICONS[app.icon] : null;
  const embed = useEmbed();
  const isTopLevelBack = back && backTo === "/dashboard";
  const brandTarget = embed.active && embed.app ? PARTNER_EMBED_META[embed.app].route : "/dashboard";

  return <div className={watermark ? "portal-shell portal-shell-mark" : "portal-shell"} style={app ? { "--accent": app.accent } as CSSProperties : undefined}>
    {watermark && <div className="portal-watermark" aria-hidden="true" />}
    <header className="portal-bar">
      <Link to={brandTarget} className="portal-brand">
        <img src="/brand/uniqenergy-mark-64.png" alt="" width={32} height={32} />
        <span>UniqEnergy</span>
      </Link>
      <div className="portal-bar-actions">
        <ThemeToggle />
        {!embed.active && <BarAvatar />}
      </div>
    </header>
    <main className="portal-main">
      {back && (embed.active && isTopLevelBack
        ? (embed.hideBack ? null : <button type="button" className="portal-back-link" onClick={embed.close}><ArrowLeft size={18} aria-hidden="true" /> Back</button>)
        : <Link className="portal-back-link" to={backTo} onClick={onBack}><ArrowLeft size={18} aria-hidden="true" /> Back</Link>)}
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
