// Compact on-screen virtual joystick + Hop/Sprint buttons for mobile/touch Walk mode.
import { useRef, useState } from "react";
import { ArrowUp, Zap } from "lucide-react";

export function WalkTouchPad({
  onMove,
  onHop,
  onSprint,
}: {
  onMove: (x: number, z: number) => void;
  onHop: () => void;
  onSprint: (on: boolean) => void;
}) {
  const padRef = useRef<HTMLDivElement>(null);
  const pidRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [sprinting, setSprinting] = useState(false);

  const updateFromPoint = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const maxR = r.width * 0.36;
    let dx = clientX - cx, dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) { dx = (dx / dist) * maxR; dy = (dy / dist) * maxR; }
    setKnob({ x: dx, y: dy });
    onMove(dx / maxR, -dy / maxR);
  };

  const reset = () => { pidRef.current = null; setKnob({ x: 0, y: 0 }); onMove(0, 0); };

  return <div className="v3d-touchwalk" aria-label="Walk movement controls">
    <div
      ref={padRef}
      className="v3d-joy"
      onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); pidRef.current = e.pointerId; updateFromPoint(e.clientX, e.clientY); }}
      onPointerMove={(e) => { if (pidRef.current === e.pointerId) { e.stopPropagation(); updateFromPoint(e.clientX, e.clientY); } }}
      onPointerUp={(e) => { if (pidRef.current === e.pointerId) { e.stopPropagation(); reset(); } }}
      onPointerCancel={(e) => { if (pidRef.current === e.pointerId) reset(); }}
    >
      <span className="v3d-joy-knob" style={{ transform: "translate(" + knob.x + "px, " + knob.y + "px)" }} />
    </div>
    <div className="v3d-touchbtns">
      <button type="button" className={sprinting ? "v3d-tbtn is-on" : "v3d-tbtn"} aria-pressed={sprinting} onPointerDown={(e) => e.stopPropagation()} onClick={() => { const next = !sprinting; setSprinting(next); onSprint(next); }}>
        <Zap size={15} aria-hidden="true" /><span>Run</span>
      </button>
      <button type="button" className="v3d-tbtn" onPointerDown={(e) => { e.stopPropagation(); onHop(); }}>
        <ArrowUp size={15} aria-hidden="true" /><span>Step</span>
      </button>
    </div>
  </div>;
}
