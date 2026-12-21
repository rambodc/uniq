import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Box, ChevronDown, ChevronLeft, LogOut, Moon, Settings, Sun } from "lucide-react";
import { WALK_SPAWNS, type WalkSpawnId } from "../walkController";
import { walkSpawnIcon } from "./icons";
import type { DockMode, ModelChoice } from "./types";

const MODE_BADGE_LABELS: Record<DockMode, string> = {
  explore: "EXPLORE MODE",
  walk: "WALK MODE",
  downhole: "DOWNHOLE MODE",
  map: "MAP MODE",
};

export function TopBar({
  mode,
  mapSubLabel,
  backToMap = false,
  onBackToMap,
  choices,
  currentModelId,
  onPickModel,
  isNight = false,
  onToggleDayNight,
  settingsOpen,
  onToggleSettings,
  isMobile = false,
  walkSpawn,
  onPickWalkSpawn,
}: {
  mode?: DockMode;
  mapSubLabel?: string;
  backToMap?: boolean;
  onBackToMap?: () => void;
  choices: ModelChoice[];
  currentModelId: string;
  onPickModel: (id: string) => void;
  isNight?: boolean;
  onToggleDayNight?: () => void;
  settingsOpen?: boolean;
  onToggleSettings?: () => void;
  isMobile?: boolean;
  walkSpawn?: WalkSpawnId;
  onPickWalkSpawn?: (id: WalkSpawnId) => void;
}) {
  const navigate = useNavigate();
  const [confirmExit, setConfirmExit] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [spotMenuOpen, setSpotMenuOpen] = useState(false);

  const cancelRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const modelWrapRef = useRef<HTMLDivElement>(null);
  const spotWrapRef = useRef<HTMLDivElement>(null);

  const closeConfirm = useCallback(() => {
    setConfirmExit(false);
    requestAnimationFrame(() => backRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!confirmExit) return;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeConfirm();
        return;
      }
      if (e.key !== "Tab") return;
      const btns = Array.from(document.querySelectorAll<HTMLButtonElement>(".v3d-exit-card button"));
      if (!btns.length) return;
      const i = btns.indexOf(document.activeElement as HTMLButtonElement);
      e.preventDefault();
      btns[(i + (e.shiftKey ? -1 : 1) + btns.length) % btns.length].focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [confirmExit, closeConfirm]);

  useEffect(() => {
    if (!modelMenuOpen && !spotMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (modelMenuOpen && modelWrapRef.current && target && !modelWrapRef.current.contains(target)) {
        setModelMenuOpen(false);
      }
      if (spotMenuOpen && spotWrapRef.current && target && !spotWrapRef.current.contains(target)) {
        setSpotMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setModelMenuOpen(false);
        setSpotMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [modelMenuOpen, spotMenuOpen]);

  const currentChoice = choices.find((c) => c.id === currentModelId) ?? choices[0];
  const shortModelLabel = currentChoice?.name === "UniqEnergy Rig" ? "Rig" : (currentChoice?.name ?? "Rig");
  const activeSpawnObj = WALK_SPAWNS.find((s) => s.id === walkSpawn) ?? WALK_SPAWNS[3];
  const showMobileWalkSpot = isMobile && mode === "walk" && Boolean(onPickWalkSpawn);

  const badgeText = mode
    ? mode === "map" && mapSubLabel
      ? MODE_BADGE_LABELS.map + " · " + mapSubLabel
      : MODE_BADGE_LABELS[mode]
    : null;

  return (
    <>
      <div className="v3d-topbar">
        <div className="v3d-top-left">
          {backToMap && onBackToMap ? (
            <button type="button" className="v3d-glass-pill v3d-back-btn" onClick={onBackToMap}>
              <ChevronLeft size={16} aria-hidden="true" />
              <span>Back to map</span>
            </button>
          ) : (
            <button ref={backRef} type="button" className="v3d-glass-pill v3d-back-btn" onClick={() => setConfirmExit(true)}>
              <ChevronLeft size={16} aria-hidden="true" />
              <span>Back</span>
            </button>
          )}
        </div>

        {badgeText && (
          <div className="v3d-top-center" aria-live="polite">
            <span className="v3d-mode-pill">
              <i className="v3d-mode-dot" aria-hidden="true" />
              <span>{badgeText}</span>
            </span>
          </div>
        )}

        <div className="v3d-top-right">
          {showMobileWalkSpot ? (
            <>
              <div className="v3d-dropdown-wrap" ref={spotWrapRef}>
                <button
                  type="button"
                  className="v3d-glass-pill v3d-spot-btn"
                  aria-expanded={spotMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => setSpotMenuOpen((o) => !o)}
                >
                  <span className="v3d-spot-ico">{walkSpawnIcon(activeSpawnObj.id)}</span>
                  <span>{activeSpawnObj.label}</span>
                  <ChevronDown size={14} aria-hidden="true" />
                </button>
                {spotMenuOpen && (
                  <div className="v3d-dropdown-menu" role="menu" aria-label="Jump to walk area">
                    {WALK_SPAWNS.map((sp) => (
                      <button
                        key={sp.id}
                        type="button"
                        role="menuitem"
                        className={sp.id === activeSpawnObj.id ? "v3d-dropdown-item is-on" : "v3d-dropdown-item"}
                        onClick={() => {
                          onPickWalkSpawn?.(sp.id);
                          setSpotMenuOpen(false);
                        }}
                      >
                        {walkSpawnIcon(sp.id)}
                        <span>{sp.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {onToggleDayNight && (
                <button
                  type="button"
                  className={isNight ? "v3d-glass-pill v3d-icon-pill is-night" : "v3d-glass-pill v3d-icon-pill"}
                  aria-label={isNight ? "Switch to Day lighting" : "Switch to Night lighting"}
                  title={isNight ? "Day lighting" : "Night lighting"}
                  onClick={onToggleDayNight}
                >
                  {isNight ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
                </button>
              )}
            </>
          ) : (
            <>
              <div className="v3d-dropdown-wrap" ref={modelWrapRef}>
                <button
                  type="button"
                  className="v3d-glass-pill v3d-model-btn"
                  aria-expanded={modelMenuOpen}
                  aria-haspopup="menu"
                  aria-label="Choose 3D model"
                  onClick={() => setModelMenuOpen((o) => !o)}
                >
                  <Box size={15} aria-hidden="true" />
                  <span>{shortModelLabel}</span>
                  <ChevronDown size={14} aria-hidden="true" />
                </button>
                {modelMenuOpen && (
                  <div className="v3d-dropdown-menu" role="menu" aria-label="3D Models">
                    {choices.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        role="menuitem"
                        className={c.id === currentModelId ? "v3d-dropdown-item is-on" : "v3d-dropdown-item"}
                        onClick={() => {
                          onPickModel(c.id);
                          setModelMenuOpen(false);
                        }}
                      >
                        <Box size={14} aria-hidden="true" />
                        <span>{c.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {onToggleDayNight && (
                <button
                  type="button"
                  className={isNight ? "v3d-glass-pill v3d-icon-pill is-night" : "v3d-glass-pill v3d-icon-pill"}
                  aria-label={isNight ? "Switch to Day lighting" : "Switch to Night lighting"}
                  title={isNight ? "Day lighting" : "Night lighting"}
                  onClick={onToggleDayNight}
                >
                  {isNight ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
                </button>
              )}

              {onToggleSettings && (
                <button
                  type="button"
                  className={settingsOpen ? "v3d-glass-pill v3d-gear-btn is-on" : "v3d-glass-pill v3d-gear-btn"}
                  aria-label={settingsOpen ? "Close settings" : "Open settings"}
                  aria-expanded={settingsOpen}
                  onClick={onToggleSettings}
                >
                  <Settings size={16} aria-hidden="true" />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {confirmExit && (
        <div className="v3d-exit-backdrop">
          <button type="button" className="v3d-exit-outside" tabIndex={-1} aria-label="Close" onClick={closeConfirm} />
          <div className="v3d-exit-card" role="alertdialog" aria-modal="true" aria-labelledby="v3d-exit-title" aria-describedby="v3d-exit-sub">
            <span className="v3d-exit-icon" aria-hidden="true"><LogOut size={22} /></span>
            <h2 id="v3d-exit-title">Are you sure you want to exit?</h2>
            <p id="v3d-exit-sub">Leaving will reset your current 3D view.</p>
            <div className="v3d-exit-actions">
              <button ref={cancelRef} type="button" className="v3d-exit-btn" onClick={closeConfirm}>Cancel</button>
              <button type="button" className="v3d-exit-btn is-exit" onClick={() => navigate("/dashboard")}>Exit</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
