import { useEffect, useRef, useState } from "react";
import { Droplets, Eye, Orbit, RotateCcw, Tag } from "lucide-react";
import { focusIconFor } from "./icons";
import type { DockContext } from "./types";

export function ExploreOverlay({ ctx }: { ctx: DockContext }) {
  const {
    model,
    scene,
    ready,
    status,
    info,
    settings,
    flip,
    wholeOrbit,
    setWholeOrbit,
    activeFocus,
    setActiveFocus,
    isMobile,
  } = ctx;

  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [activeCam, setActiveCam] = useState(model.views[0]?.camera ?? "");
  const viewWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!viewMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (viewWrapRef.current && target && !viewWrapRef.current.contains(target)) {
        setViewMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setViewMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [viewMenuOpen]);

  const orbitOn = status.orbit;
  const toggleOrbit = () => {
    const next = !orbitOn;
    setWholeOrbit(next);
    scene?.setOrbit(next, true);
  };

  const resetCamera = () => {
    const defCam = model.views[0]?.camera ?? "";
    setWholeOrbit(false);
    setActiveFocus(null);
    setActiveCam(defCam);
    if (defCam) scene?.setView(defCam);
    else scene?.resetView();
  };

  const pickCamera = (camera: string) => {
    setWholeOrbit(false);
    setActiveFocus(null);
    setActiveCam(camera);
    scene?.setView(camera);
    setViewMenuOpen(false);
  };

  const focusItems = info.focus;

  const viewPopoverContent = (
    <div className={isMobile ? "v3d-pop-card is-down-right" : "v3d-pop-card is-up-right"} role="dialog" aria-label="Explore view options">
      {model.views.length > 0 && (
        <div className="v3d-pop-sec">
          <span className="v3d-pop-label">Camera views</span>
          <div className="v3d-pop-chips">
            {model.views.map((v) => (
              <button
                key={v.camera}
                type="button"
                className={activeCam === v.camera && !status.orbit && !activeFocus ? "v3d-mchip is-on" : "v3d-mchip"}
                disabled={!ready}
                onClick={() => pickCamera(v.camera)}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="v3d-pop-sec">
        <span className="v3d-pop-label">Quick options</span>
        <div className="v3d-pop-chips">
          <button
            type="button"
            className={!wholeOrbit && status.orbit ? "v3d-mchip is-on" : "v3d-mchip"}
            disabled={!ready || status.follow.active}
            onClick={() => {
              setWholeOrbit(false);
              scene?.setOrbit(!status.orbit);
            }}
          >
            <Orbit size={12} aria-hidden="true" />
            {status.orbit && !wholeOrbit ? "Orbiting here" : "Orbit here"}
          </button>
          <button
            type="button"
            className={settings.labels ? "v3d-mchip is-on" : "v3d-mchip"}
            onClick={() => flip("labels")}
          >
            <Tag size={12} aria-hidden="true" />
            Labels
          </button>
        </div>
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <>
        <div className="v3d-m-explore-toggles" aria-label="Explore quick toggles">
          <button
            type="button"
            className={orbitOn ? "v3d-toggle-pill is-on" : "v3d-toggle-pill"}
            role="switch"
            aria-checked={orbitOn}
            disabled={!ready}
            onClick={toggleOrbit}
          >
            <Orbit size={14} aria-hidden="true" />
            <span>Orbit</span>
            <span className="v3d-switch" aria-hidden="true"><i /></span>
          </button>
          <button
            type="button"
            className={settings.flow ? "v3d-toggle-pill is-on" : "v3d-toggle-pill"}
            role="switch"
            aria-checked={settings.flow}
            disabled={!ready}
            onClick={() => flip("flow")}
          >
            <Droplets size={14} aria-hidden="true" />
            <span>Mud flow</span>
            <span className="v3d-switch" aria-hidden="true"><i /></span>
          </button>
          <div className="v3d-m-quickrow">
            <button
              type="button"
              className="v3d-toggle-pill v3d-compact-pill"
              aria-label="Reset camera view"
              title="Reset view"
              disabled={!ready}
              onClick={resetCamera}
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>Reset</span>
            </button>
            <div className="v3d-pop-wrap" ref={viewWrapRef}>
              <button
                type="button"
                className={viewMenuOpen ? "v3d-toggle-pill v3d-compact-pill is-active" : "v3d-toggle-pill v3d-compact-pill"}
                aria-expanded={viewMenuOpen}
                aria-label="Camera views and labels"
                onClick={() => setViewMenuOpen((o) => !o)}
              >
                <Eye size={13} aria-hidden="true" />
                <span>View</span>
              </button>
              {viewMenuOpen && viewPopoverContent}
            </div>
          </div>
        </div>

        {focusItems.length > 0 && (
          <div className="v3d-m-flystrip" role="group" aria-label="Fly to equipment">
            {focusItems.map((f) => {
              const isOn = activeFocus === f.name;
              return (
                <button
                  key={f.name}
                  type="button"
                  className={isOn ? "v3d-fly-chip is-on" : "v3d-fly-chip"}
                  disabled={!ready}
                  onClick={() => {
                    setWholeOrbit(false);
                    setActiveFocus(f.name);
                    scene?.focusOn(f.name);
                  }}
                >
                  {focusIconFor(f.name, f.label)}
                  <span>{f.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="v3d-explore-bar" role="group" aria-label="Explore controls">
      {focusItems.length > 0 && (
        <div className="v3d-fly-section">
          <span className="v3d-bar-kicker">FLY TO</span>
          <div className="v3d-fly-row">
            {focusItems.map((f) => {
              const isOn = activeFocus === f.name;
              return (
                <button
                  key={f.name}
                  type="button"
                  className={isOn ? "v3d-fly-tile is-on" : "v3d-fly-tile"}
                  disabled={!ready}
                  onClick={() => {
                    setWholeOrbit(false);
                    setActiveFocus(f.name);
                    scene?.focusOn(f.name);
                  }}
                >
                  {focusIconFor(f.name, f.label)}
                  <span>{f.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="v3d-bar-divider" aria-hidden="true" />

      <div className="v3d-explore-switches">
        <button
          type="button"
          className={orbitOn ? "v3d-switch-col is-on" : "v3d-switch-col"}
          role="switch"
          aria-checked={orbitOn}
          disabled={!ready}
          onClick={toggleOrbit}
        >
          <Orbit size={14} aria-hidden="true" />
          <span>Orbit</span>
          <span className="v3d-switch" aria-hidden="true"><i /></span>
        </button>

        <button
          type="button"
          className={settings.flow ? "v3d-switch-col is-on" : "v3d-switch-col"}
          role="switch"
          aria-checked={settings.flow}
          disabled={!ready}
          onClick={() => flip("flow")}
        >
          <Droplets size={14} aria-hidden="true" />
          <span>Mud flow</span>
          <span className="v3d-switch" aria-hidden="true"><i /></span>
        </button>

        <div className="v3d-bar-mini-actions">
          <button
            type="button"
            className="v3d-mini-act-btn"
            aria-label="Reset camera view"
            title="Reset view"
            disabled={!ready}
            onClick={resetCamera}
          >
            <RotateCcw size={14} aria-hidden="true" />
            <span>Reset</span>
          </button>

          <div className="v3d-pop-wrap" ref={viewWrapRef}>
            <button
              type="button"
              className={viewMenuOpen ? "v3d-mini-act-btn is-on" : "v3d-mini-act-btn"}
              aria-expanded={viewMenuOpen}
              aria-label="Camera views and labels"
              title="Views & labels"
              onClick={() => setViewMenuOpen((o) => !o)}
            >
              <Eye size={14} aria-hidden="true" />
              <span>View</span>
            </button>
            {viewMenuOpen && viewPopoverContent}
          </div>
        </div>
      </div>
    </div>
  );
}
