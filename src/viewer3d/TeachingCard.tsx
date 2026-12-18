// Floating 3D-anchored glassmorphic teaching card shown beside any clicked/orbited rig part.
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
  const compact = stageW < 640;
  const cardW = compact ? Math.min(260, stageW - 24) : 296;
  const cardH = compact ? 156 : 178;
  const pad = 14;

  // Place card cleanly beside the part (never covering the center of the part!)
  const placeRight = anchorX < stageW * 0.56;
  let left = placeRight ? anchorX + 34 : anchorX - cardW - 34;
  let top = anchorY - cardH * 0.45;

  // Smoothly clamp inside stage viewport (avoiding top bar & bottom badges)
  left = Math.max(pad, Math.min(stageW - cardW - pad, left));
  top = Math.max(62, Math.min(stageH - cardH - 58, top));

  // Connector line from glowing 3D anchor dot to nearest edge of the glass card
  const edgeX = left > anchorX ? left : left + cardW < anchorX ? left + cardW : Math.max(left + 16, Math.min(left + cardW - 16, anchorX));
  const edgeY = Math.max(top + 20, Math.min(top + cardH - 20, anchorY));
  const showLine = anchorX > 0 && anchorX < stageW && anchorY > 0 && anchorY < stageH;

  return <div className="v3d-teach-layer" aria-live="polite">
    {showLine && (
      <svg className="v3d-teach-svg" width={stageW} height={stageH} aria-hidden="true">
        <line x1={anchorX} y1={anchorY} x2={edgeX} y2={edgeY} className="v3d-teach-line" />
        <circle cx={anchorX} cy={anchorY} r="7" className="v3d-teach-halo" />
        <circle cx={anchorX} cy={anchorY} r="3.5" className="v3d-teach-dot" />
      </svg>
    )}
    <article
      className="v3d-teach-card"
      style={{ left: Math.round(left) + "px", top: Math.round(top) + "px", width: Math.round(cardW) + "px" }}
      onPointerDown={(e) => e.stopPropagation()}
    >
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
