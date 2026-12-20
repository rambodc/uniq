import { useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  CircleDot,
  Columns2,
  Eye,
  Layers,
  MoreHorizontal,
  Pause,
  Play,
  RefreshCw,
  Waves,
} from "lucide-react";
import { SEQUENCE_STAGES, type SequenceCameraPreset } from "../downholeSequence";
import type { DockContext } from "./types";

const SPEEDS = [0.5, 1, 2, 4];

const SHORT_STAGE_NAMES: Record<number, { desk: string; mob: string }> = {
  0: { desk: "Surface", mob: "Surface" },
  1: { desk: "Surf. Csg", mob: "S. Csg" },
  2: { desk: "Interm.", mob: "Interm." },
  3: { desk: "Int. Csg", mob: "I. Csg" },
  4: { desk: "Main Hole", mob: "Main" },
  5: { desk: "Liner", mob: "Liner" },
};

export function DownholeOverlay({ ctx }: { ctx: DockContext }) {
  const { scene, ready, status, info, settings, flip, setWholeOrbit, isMobile } = ctx;
  const seq = status.seq;
  const [moreOpen, setMoreOpen] = useState(false);
  const moreWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (moreWrapRef.current && target && !moreWrapRef.current.contains(target)) {
        setMoreOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [moreOpen]);

  const togglePlay = () => {
    setWholeOrbit(false);
    if (!seq.active) {
      scene?.setSeqActive(true);
      scene?.setSeqCamera("half-pipe");
    }
    scene?.setSeqPlaying(!seq.playing);
  };

  const toggleCutaway = () => {
    if (!seq.active) scene?.setSeqActive(true);
    scene?.setSeqHalfPipe(!seq.halfPipe);
  };

  const cycleSpeed = () => {
    const idx = SPEEDS.indexOf(seq.speed);
    const next = SPEEDS[(idx + 1) % SPEEDS.length];
    scene?.setSeqSpeed(next);
  };

  const pickCam = (preset: SequenceCameraPreset) => {
    setWholeOrbit(false);
    if (!seq.active) scene?.setSeqActive(true);
    scene?.setSeqCamera(preset);
    setMoreOpen(false);
  };

  const jumpStage = (id: number, kind: "drill" | "casing") => {
    setWholeOrbit(false);
    scene?.jumpToSeqStage(id);
    if (kind !== "casing") scene?.setSeqCamera("follow-bit");
  };

  const currentStageName = SHORT_STAGE_NAMES[seq.stageIndex]?.desk ?? seq.stageLabel;

  const morePopover = (
    <div className="v3d-pop-card is-up-right" role="dialog" aria-label="More downhole view options">
      <div className="v3d-pop-sec">
        <span className="v3d-pop-label">Downhole views</span>
        <div className="v3d-pop-chips">
          <button type="button" className="v3d-mchip" disabled={!ready} onClick={() => pickCam("follow-bit")}>
            <CircleDot size={12} aria-hidden="true" />Follow bit
          </button>
          <button type="button" className="v3d-mchip" disabled={!ready} onClick={() => pickCam("half-pipe")}>
            <Columns2 size={12} aria-hidden="true" />Half-pipe
          </button>
          <button type="button" className="v3d-mchip" disabled={!ready} onClick={() => pickCam("rig-floor")}>
            <Layers size={12} aria-hidden="true" />Rig floor &amp; top drive
          </button>
          <button type="button" className="v3d-mchip" disabled={!ready} onClick={() => pickCam("full-wellbore")}>
            <Eye size={12} aria-hidden="true" />Full wellbore
          </button>
        </div>
      </div>

      <div className="v3d-pop-sec">
        <span className="v3d-pop-label">Show</span>
        <div className="v3d-pop-chips">
          <button type="button" className={settings.flow ? "v3d-mchip is-on" : "v3d-mchip"} onClick={() => flip("flow")}>
            <Waves size={12} aria-hidden="true" />Mud flow
          </button>
          {info.bit && (
            <button type="button" className={settings.spin ? "v3d-mchip is-on" : "v3d-mchip"} onClick={() => flip("spin")}>
              <RefreshCw size={12} aria-hidden="true" />Spin bit &amp; MWD
            </button>
          )}
          <button type="button" className={settings.markers ? "v3d-mchip is-on" : "v3d-mchip"} onClick={() => flip("markers")}>
            <ArrowDownToLine size={12} aria-hidden="true" />Depth markers
          </button>
        </div>
      </div>

      <div className="v3d-pop-sec">
        <span className="v3d-pop-label">Playback speed</span>
        <div className="v3d-pop-chips">
          {SPEEDS.map((sp) => (
            <button
              key={sp}
              type="button"
              className={seq.speed === sp ? "v3d-mchip is-on" : "v3d-mchip"}
              disabled={!ready}
              onClick={() => scene?.setSeqSpeed(sp)}
            >
              {sp}×
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <section className="v3d-m-dh-card" aria-label="Downhole drilling sequence controls">
        <div className="v3d-m-dh-top">
          <button
            type="button"
            className="v3d-play-btn"
            aria-label={seq.playing ? "Pause drilling sequence" : "Play drilling sequence"}
            disabled={!ready}
            onClick={togglePlay}
          >
            {seq.playing ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
          </button>

          <div className="v3d-m-dh-depth">
            <div className="v3d-m-dh-meta">
              <b>{seq.depthM.toLocaleString()} m</b>
              <span>{currentStageName} · TD 2,800 m</span>
            </div>
            <input
              type="range"
              className="v3d-dh-range"
              min={0}
              max={1000}
              step={1}
              value={Math.round(seq.progress * 1000)}
              disabled={!ready}
              aria-label="Drilling and casing sequence depth"
              onChange={(e) => {
                setWholeOrbit(false);
                scene?.setSeqProgress(Number(e.target.value) / 1000);
              }}
            />
          </div>

          <button
            type="button"
            className="v3d-m-cutaway"
            aria-label="Follow drill bit"
            disabled={!ready}
            onClick={() => pickCam("follow-bit")}
          >
            <CircleDot size={15} aria-hidden="true" />
            <span>Follow</span>
          </button>

          <button
            type="button"
            className={seq.halfPipe ? "v3d-m-cutaway is-on" : "v3d-m-cutaway"}
            aria-pressed={seq.halfPipe}
            disabled={!ready}
            onClick={toggleCutaway}
          >
            <Columns2 size={15} aria-hidden="true" />
            <span>Cutaway</span>
          </button>

          <div className="v3d-pop-wrap" ref={moreWrapRef}>
            <button
              type="button"
              className={moreOpen ? "v3d-m-morebtn is-on" : "v3d-m-morebtn"}
              aria-label="More downhole view options"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((o) => !o)}
            >
              <MoreHorizontal size={16} aria-hidden="true" />
            </button>
            {moreOpen && morePopover}
          </div>
        </div>

        <div className="v3d-m-dh-stages" role="group" aria-label="Drilling stages">
          {SEQUENCE_STAGES.map((st) => {
            const isOn = seq.active && seq.stageIndex === st.id;
            return (
              <button
                key={st.id}
                type="button"
                className={isOn ? "v3d-dh-step is-on" : "v3d-dh-step"}
                disabled={!ready}
                onClick={() => jumpStage(st.id, st.kind)}
              >
                <b>{SHORT_STAGE_NAMES[st.id]?.mob ?? st.short}</b>
                <span>{st.toDepthM.toLocaleString()} m</span>
              </button>
            );
          })}
        </div>
      </section>
    );
  }

  return (
    <section className="v3d-dh-bar" aria-label="Downhole drilling sequence controls">
      <button
        type="button"
        className="v3d-play-btn"
        aria-label={seq.playing ? "Pause drilling sequence" : "Play drilling sequence"}
        disabled={!ready}
        onClick={togglePlay}
      >
        {seq.playing ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
      </button>

      <div className="v3d-dh-stages" role="group" aria-label="Drilling stages">
        {SEQUENCE_STAGES.map((st) => {
          const isOn = seq.active && seq.stageIndex === st.id;
          return (
            <button
              key={st.id}
              type="button"
              className={isOn ? "v3d-dh-step is-on" : "v3d-dh-step"}
              disabled={!ready}
              onClick={() => jumpStage(st.id, st.kind)}
            >
              <b>{SHORT_STAGE_NAMES[st.id]?.desk ?? st.short}</b>
              <span>{st.toDepthM.toLocaleString()} m</span>
            </button>
          );
        })}
      </div>

      <div className="v3d-dh-scrub">
        <div className="v3d-dh-readout">
          <b>{seq.depthM.toLocaleString()} m</b>
          <span>TD 2,800 m</span>
        </div>
        <input
          type="range"
          className="v3d-dh-range"
          min={0}
          max={1000}
          step={1}
          value={Math.round(seq.progress * 1000)}
          disabled={!ready}
          aria-label="Drilling and casing sequence depth"
          onChange={(e) => {
            setWholeOrbit(false);
            scene?.setSeqProgress(Number(e.target.value) / 1000);
          }}
        />
      </div>

      <div className="v3d-dh-actions">
        <button
          type="button"
          className="v3d-dh-chip"
          title="Cycle playback speed"
          disabled={!ready}
          onClick={cycleSpeed}
        >
          {seq.speed}×
        </button>
        <button
          type="button"
          className="v3d-dh-chip"
          title="Follow the drill bit"
          disabled={!ready}
          onClick={() => pickCam("follow-bit")}
        >
          <CircleDot size={13} aria-hidden="true" />
          <span>Follow bit</span>
        </button>
        <button
          type="button"
          className={seq.halfPipe ? "v3d-dh-cutaway is-on" : "v3d-dh-cutaway"}
          role="switch"
          aria-checked={seq.halfPipe}
          disabled={!ready}
          onClick={toggleCutaway}
        >
          <Columns2 size={14} aria-hidden="true" />
          <span className="v3d-dh-cuttxt">
            <b>Cutaway</b>
            <small>Half-pipe</small>
          </span>
          <span className="v3d-switch" aria-hidden="true"><i /></span>
        </button>
        <div className="v3d-pop-wrap" ref={moreWrapRef}>
          <button
            type="button"
            className={moreOpen ? "v3d-dh-chip is-on" : "v3d-dh-chip"}
            aria-label="More downhole view options"
            aria-expanded={moreOpen}
            title="More views & show options"
            onClick={() => setMoreOpen((o) => !o)}
          >
            <MoreHorizontal size={15} aria-hidden="true" />
          </button>
          {moreOpen && morePopover}
        </div>
      </div>
    </section>
  );
}
