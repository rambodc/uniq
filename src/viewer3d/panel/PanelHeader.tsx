import { ChevronDown } from "lucide-react";
import { QUALITIES, type Quality } from "../settings";

const SHORT: Record<Quality, string> = { low: "Low", medium: "Med", high: "High", ultra: "Ultra" };

export interface ModelChoice { id: string; name: string; description: string }

/** Compact panel header: model picker and the quality pill. */
export function PanelHeader({ choices, current, onPick, quality, auto, onQuality }: {
  choices: ModelChoice[]; current: string; onPick: (id: string) => void;
  quality?: Quality; auto?: boolean; onQuality?: (q: "auto" | Quality) => void;
}) {
  const desc = choices.find((c) => c.id === current)?.description;
  return <div className="v3d-head">
    <label className="v3d-select">
      <span className="v3d-sr">Model</span>
      <select value={current} onChange={(e) => onPick(e.target.value)} aria-label="Model">
        {choices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <ChevronDown size={16} aria-hidden="true" />
    </label>
    {onQuality && quality && <div className="v3d-pill" role="radiogroup" aria-label="Quality">
      <button type="button" role="radio" aria-checked={Boolean(auto)} className={auto ? "is-on" : ""} onClick={() => onQuality("auto")} title={auto ? "Auto · " + SHORT[quality] : "Auto"}>Auto</button>
      {QUALITIES.map((q) => <button key={q} type="button" role="radio" aria-checked={!auto && quality === q} className={(!auto && quality === q ? "is-on" : "") + (auto && quality === q ? " is-auto" : "")} onClick={() => onQuality(q)}>{SHORT[q]}</button>)}
    </div>}
    {desc && <p className="v3d-desc">{desc}</p>}
  </div>;
}
