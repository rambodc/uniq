import type { CSSProperties, ReactNode } from "react";
export function Card({ title, icon, color, hint, span, children }: { title: string; icon: ReactNode; color: string; hint?: ReactNode; span: string; children: ReactNode }) {
  return <section className={`wo-card ${span}`} style={{ "--c": color } as CSSProperties}><div className="wo-hd"><h2><span className="wo-ic">{icon}</span>{title}</h2>{hint && <span className="wo-hint">{hint}</span>}</div>{children}</section>;
}
export function Fact({ label, value, sub, color, icon }: { label: string; value: ReactNode; sub?: ReactNode; color: string; icon?: ReactNode }) {
  return <div className="wo-fact wt-fact" style={{ "--c": color } as CSSProperties}><div><small>{label}</small><b>{value}</b>{sub && <span className="wo-sub">{sub}</span>}</div>{icon && <span className="wt-fico">{icon}</span>}</div>;
}
export const PALETTE = ["#1ce7be", "#f5b942", "#a78bfa", "#6f8dff", "#fb7185", "#5ec8ff"];
export const OTHER = "#7f93a0";
