import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Footprints, LogOut, Zap } from "lucide-react";
import { WALK_SPAWNS, type WalkSpawnId } from "../walkController";
import { walkSpawnIcon } from "./icons";
import type { DockContext } from "./types";

const ORDERED_SPAWN_IDS: WalkSpawnId[] = ["rigfloor", "tanks", "trailers", "lease"];

function WalkJoystick({
  onMove,
  size = "desktop",
}: {
  onMove: (x: number, z: number) => void;
  size?: "desktop" | "mobile";
}) {
  const padRef = useRef<HTMLDivElement>(null);
  const pidRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [activeDir, setActiveDir] = useState<string | null>(null);

  useEffect(() => () => onMove(0, 0), [onMove]);

  const updateFromPoint = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const maxR = r.width * 0.34;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    setKnob({ x: dx, y: dy });
    onMove(dx / maxR, -dy / maxR);
  };

  const resetStick = () => {
    pidRef.current = null;
    setKnob({ x: 0, y: 0 });
    setActiveDir(null);
    onMove(0, 0);
  };

  const startDir = (e: React.PointerEvent, dir: string, x: number, z: number) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setActiveDir(dir);
    const maxShift = size === "mobile" ? 20 : 22;
    setKnob({ x: x * maxShift, y: -z * maxShift });
    onMove(x, z);
  };

  const endDir = (e: React.PointerEvent) => {
    e.stopPropagation();
    setKnob({ x: 0, y: 0 });
    setActiveDir(null);
    onMove(0, 0);
  };

  return (
    <div
      ref={padRef}
      className={size === "mobile" ? "v3d-c2-joy is-mobile" : "v3d-c2-joy"}
      role="group"
      aria-label="Walk movement joystick"
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        pidRef.current = e.pointerId;
        updateFromPoint(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (pidRef.current === e.pointerId) {
          e.stopPropagation();
          updateFromPoint(e.clientX, e.clientY);
        }
      }}
      onPointerUp={(e) => {
        if (pidRef.current === e.pointerId) {
          e.stopPropagation();
          resetStick();
        }
      }}
      onPointerCancel={(e) => {
        if (pidRef.current === e.pointerId) resetStick();
      }}
    >
      <button
        type="button"
        className={activeDir === "up" ? "v3d-joy-dir is-up is-on" : "v3d-joy-dir is-up"}
        aria-label="Walk forward"
        onPointerDown={(e) => startDir(e, "up", 0, 1)}
        onPointerUp={endDir}
        onPointerCancel={endDir}
      >
        <ChevronUp size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={activeDir === "down" ? "v3d-joy-dir is-down is-on" : "v3d-joy-dir is-down"}
        aria-label="Walk backward"
        onPointerDown={(e) => startDir(e, "down", 0, -1)}
        onPointerUp={endDir}
        onPointerCancel={endDir}
      >
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={activeDir === "left" ? "v3d-joy-dir is-left is-on" : "v3d-joy-dir is-left"}
        aria-label="Turn left"
        onPointerDown={(e) => startDir(e, "left", -1, 0)}
        onPointerUp={endDir}
        onPointerCancel={endDir}
      >
        <ChevronLeft size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={activeDir === "right" ? "v3d-joy-dir is-right is-on" : "v3d-joy-dir is-right"}
        aria-label="Turn right"
        onPointerDown={(e) => startDir(e, "right", 1, 0)}
        onPointerUp={endDir}
        onPointerCancel={endDir}
      >
        <ChevronRight size={15} aria-hidden="true" />
      </button>
      <span className="v3d-c2-joy-knob" style={{ transform: "translate(" + knob.x + "px, " + knob.y + "px)" }}>
        <Footprints size={18} aria-hidden="true" />
      </span>
    </div>
  );
}

export function WalkOverlay({ ctx }: { ctx: DockContext }) {
  const { scene, ready, status, setWholeOrbit, walkSpawn, setWalkSpawn, sprinting, setSprinting, goMode, isMobile } = ctx;

  const orderedSpawns = ORDERED_SPAWN_IDS
    .map((id) => WALK_SPAWNS.find((s) => s.id === id))
    .filter((s): s is NonNullable<typeof s> => Boolean(s));

  const currentSpawnObj = orderedSpawns.find((s) => s.id === walkSpawn) ?? orderedSpawns[0];

  const jumpTo = (id: WalkSpawnId) => {
    setWholeOrbit(false);
    setWalkSpawn(id);
    if (status.walk) scene?.walkJumpTo(id);
    else scene?.enterWalk(id);
  };

  const setSprint = (on: boolean) => {
    setSprinting(on);
    scene?.setWalkSprint(on);
  };

  const exitWalk = () => {
    setSprinting(false);
    scene?.setWalkSprint(false);
    scene?.exitWalk();
    goMode("explore");
  };

  if (isMobile) {
    return (
      <>
        <div className="v3d-m-walk-left">
          <WalkJoystick size="mobile" onMove={(x, z) => scene?.setWalkTouchMove(x, z)} />
        </div>
        <div className="v3d-m-walk-right">
          <div className="v3d-m-speed-stack" role="group" aria-label="Walk speed">
            <button
              type="button"
              className={!sprinting ? "v3d-m-speed-btn is-on" : "v3d-m-speed-btn"}
              aria-pressed={!sprinting}
              onClick={() => setSprint(false)}
            >
              <Footprints size={15} aria-hidden="true" />
              <span>Walk</span>
            </button>
            <button
              type="button"
              className={sprinting ? "v3d-m-speed-btn is-on" : "v3d-m-speed-btn"}
              aria-pressed={sprinting}
              onClick={() => setSprint(true)}
            >
              <Zap size={15} aria-hidden="true" />
              <span>Sprint</span>
            </button>
          </div>
          <button type="button" className="v3d-exit-walk-btn is-mobile" onClick={exitWalk}>
            <LogOut size={14} aria-hidden="true" />
            <span>Exit Walk</span>
          </button>
        </div>
      </>
    );
  }

  return (
    <section className="v3d-walk-card" aria-label="Walk mode controls">
      <header className="v3d-walk-head">
        <div className="v3d-walk-brand">
          <span className="v3d-walk-badge"><Footprints size={16} aria-hidden="true" /></span>
          <h2>Walk</h2>
        </div>
        <span className="v3d-walk-loc">{currentSpawnObj.label}</span>
      </header>

      <div className="v3d-walk-sec">
        <span className="v3d-bar-kicker">START / GO TO</span>
        <div className="v3d-spawn-grid">
          {orderedSpawns.map((sp) => {
            const isOn = walkSpawn === sp.id;
            return (
              <button
                key={sp.id}
                type="button"
                className={isOn ? "v3d-spawn-tile is-on" : "v3d-spawn-tile"}
                disabled={!ready}
                onClick={() => jumpTo(sp.id)}
              >
                {walkSpawnIcon(sp.id)}
                <span>{sp.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="v3d-walk-sec v3d-walk-move">
        <span className="v3d-bar-kicker">MOVE</span>
        <WalkJoystick size="desktop" onMove={(x, z) => scene?.setWalkTouchMove(x, z)} />
      </div>

      <div className="v3d-walk-speed" role="group" aria-label="Walk speed">
        <button
          type="button"
          className={!sprinting ? "v3d-speed-seg is-on" : "v3d-speed-seg"}
          aria-pressed={!sprinting}
          onClick={() => setSprint(false)}
        >
          <Footprints size={14} aria-hidden="true" />
          <span>Walk</span>
        </button>
        <button
          type="button"
          className={sprinting ? "v3d-speed-seg is-on" : "v3d-speed-seg"}
          aria-pressed={sprinting}
          onClick={() => setSprint(true)}
        >
          <Zap size={14} aria-hidden="true" />
          <span>Sprint</span>
        </button>
      </div>

      <button type="button" className="v3d-exit-walk-btn" onClick={exitWalk}>
        <LogOut size={14} aria-hidden="true" />
        <span>Exit Walk</span>
      </button>
    </section>
  );
}
