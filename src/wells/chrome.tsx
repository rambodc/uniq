import type { ReactNode } from "react";
import { PageShell } from "../auth/Shell";
import { ThemeToggle } from "../auth/Theme";
import TempPage from "../portal/TempPage";
import FloatingBack from "./FloatingBack";
import { segmentOf } from "./data";

/** Every Wells sub-page (report, 3D view): the shared top bar, logo and Back, plus a floating round Back once that Back
 *  scrolls away (only where it fits in the side margin). */
export function WellsPage({ title, eyebrow = "Wells", backTo = "/wells", children }: { title: string; eyebrow?: string; backTo?: string; children: ReactNode }) {
  return <PageShell title={title} eyebrow={eyebrow} appId="wells" back backTo={backTo}>
    <FloatingBack to={backTo} mode="wide" />
    <div className="wx">{children}</div>
  </PageShell>;
}

/** The well page opened from the map: a temporary page with Close (back to the exact map) instead of Back.
 *  Opened directly by URL, Close goes to the Wells map. */
export function WellTempPage({ title, status, head, children }: { title: string; status?: string; head?: ReactNode; children: ReactNode }) {
  return <TempPage fallbackTo="/wells" fallbackLabel="Wells map" title={title} status={status ? <StatusPill status={status} /> : undefined} note="Your map is saved" actions={<ThemeToggle />}>
    <PageShell title={title} eyebrow="Wells · Well" appId="wells" hideHead={!!head}><div className="wx">{head}{children}</div></PageShell>
  </TempPage>;
}

export function StatusPill({ status }: { status: string }) {
  const segment = segmentOf(status);
  return <span className={`wx-pill${segment === "active" ? " on" : ""}`}>{status || "—"}</span>;
}
