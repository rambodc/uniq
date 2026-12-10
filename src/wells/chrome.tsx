import type { ReactNode } from "react";
import { PageShell } from "../auth/Shell";
import FloatingBack from "./FloatingBack";

/** Every Wells page: the shared top bar, logo and Back, plus a floating round Back once that Back scrolls away.
 *  `bare` drops the Back link and the title block (the full-page map draws its own toolbar). */
export function WellsPage({ title, eyebrow = "Wells", backTo = "/dashboard", floatingBack = "wide", bare, children }: { title: string; eyebrow?: string; backTo?: string; floatingBack?: "always" | "wide"; bare?: boolean; children: ReactNode }) {
  return <PageShell title={title} eyebrow={eyebrow} appId="wells" back={!bare} hideHead={bare} backTo={backTo}>
    {!bare && <FloatingBack to={backTo} mode={floatingBack} />}
    <div className="wx">{children}</div>
  </PageShell>;
}
