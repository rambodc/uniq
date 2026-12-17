import type { ReactNode } from "react";

export function Chip({ on, onClick, disabled, children, title }: { on?: boolean; onClick: () => void; disabled?: boolean; children: ReactNode; title?: string }) {
  return <button type="button" className={on ? "v3d-chip is-on" : "v3d-chip"} aria-pressed={on} onClick={onClick} disabled={disabled} title={title}>{children}</button>;
}
export function Group({ title, children, extra }: { title: string; children: ReactNode; extra?: ReactNode }) {
  return <div className="v3d-group"><h3>{title}{extra}</h3><div className="v3d-chips">{children}</div></div>;
}
