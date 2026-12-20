import { ChevronUp } from "lucide-react";
import { ModeIcon } from "./icons";
import type { DockMode } from "./types";

const MODE_LABELS: Record<DockMode, string> = {
  explore: "Explore",
  walk: "Walk",
  downhole: "Downhole",
  map: "Map",
};

export function ModeDock({
  modes,
  activeMode,
  controlsHidden,
  onSelectMode,
  onShowControls,
}: {
  modes: DockMode[];
  activeMode: DockMode;
  controlsHidden: boolean;
  onSelectMode: (m: DockMode) => void;
  onShowControls: () => void;
}) {
  return (
    <div className="v3d-dock-stack">
      {controlsHidden && (
        <button
          type="button"
          className="v3d-show-pill"
          onClick={onShowControls}
          aria-label={"Show " + MODE_LABELS[activeMode] + " controls"}
        >
          <ChevronUp size={14} aria-hidden="true" />
          <span>Show {MODE_LABELS[activeMode]} controls</span>
        </button>
      )}
      <div className="v3d-dock" role="tablist" aria-label="3D viewer modes">
        {modes.map((m) => {
          const isOn = m === activeMode;
          return (
            <button
              key={m}
              type="button"
              role="tab"
              id={"v3d-mode-" + m}
              aria-selected={isOn}
              className={isOn ? "v3d-dock-btn is-on" : "v3d-dock-btn"}
              onClick={() => onSelectMode(m)}
            >
              <ModeIcon mode={m} size={18} />
              <span>{MODE_LABELS[m]}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
