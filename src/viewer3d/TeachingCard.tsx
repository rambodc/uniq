// Equipment info card for a clicked/orbited rig part (Rambod, Dec 18, 2026): docked away from the 3D subject.
// Desktop: compact translucent card at the bottom-left of the stage. Mobile (< 640 px): slim translucent sheet
// pinned to the bottom. Only a small dot marks the part itself; no connector line across the scene.
import { X } from "lucide-react";
import type { EquipmentInfo } from "./rigEducation";

export interface TeachingCardData {
  info: EquipmentInfo;
  /** 2D stage pixel coordinates of the 3D anchor point on the part. */
  anchorX: number;
  anchorY: number;
  /** Stage dimensions for smooth viewport clamping. */
  stageW: number;
  stageH: number;
  /** True when the 3D anchor is in front of the camera. */
  visible: boolean;
  /** Extra lift (px) so the docked card clears bottom HUD badges (ray tracing, sequence, walk controls, well strip). */
  bottomOffset?: number;
}

export function TeachingCard({
  card,
  onClose,
}: {
  card: TeachingCardData | null;
  onClose: () => void;
}) {
  if (!card || !card.visible) return null;

  const { info, anchorX, anchorY, stageW, stageH } = card;
  const showDot = anchorX > 0 && anchorX < stageW && anchorY > 0 && anchorY < stageH;

  return <div className="v3d-teach-layer" aria-live="polite" style={{ ["--v3d-teach-lift" as string]: (card.bottomOffset ?? 0) + "px" }}>
    {showDot && (
      <svg className="v3d-teach-svg" width={stageW} height={stageH} aria-hidden="true">
        <circle cx={anchorX} cy={anchorY} r="7" className="v3d-teach-halo" />
        <circle cx={anchorX} cy={anchorY} r="3.5" className="v3d-teach-dot" />
      </svg>
    )}
    <article className="v3d-teach-card" onPointerDown={(e) => e.stopPropagation()}>
      <div className="v3d-teach-head">
        <span className="v3d-teach-cat">{info.category}</span>
        <button type="button" className="v3d-teach-x" aria-label="Close equipment card" onClick={onClose}>
          <X size={14} aria-hidden="true" />
        </button>
      </div>
      <h4>{info.title}</h4>
      <p>{info.summary}</p>
      <div className="v3d-teach-role">{info.role}</div>
    </article>
  </div>;
}
