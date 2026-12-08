import type { ReactNode } from "react";
import { PageShell } from "../auth/Shell";

export function WellsPage({ title, eyebrow = "Wells", backTo = "/dashboard", children }: { title: string; eyebrow?: string; backTo?: string; children: ReactNode }) {
  return <PageShell title={title} eyebrow={eyebrow} appId="wells" back backTo={backTo}>
    <div className="wx">{children}</div>
  </PageShell>;
}
