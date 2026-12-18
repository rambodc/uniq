import { Footprints, LogOut, MapPin } from "lucide-react";
import { Chip, Group } from "./ui";
import type { TabContext } from "./types";
import { WALK_SPAWNS, type WalkSpawnId } from "../walkController";

export default function WalkTab({ scene, ready, status, setWholeOrbit }: TabContext) {
  const active = status.walk;
  const startAt = (id: WalkSpawnId) => {
    setWholeOrbit(false);
    if (active) scene?.walkJumpTo(id);
    else scene?.enterWalk(id);
  };

  return <>
    <Group title="Walkthrough">
      {active ? (
        <Chip on onClick={() => scene?.exitWalk()} disabled={!ready}><LogOut size={14} aria-hidden="true" />Exit Walk</Chip>
      ) : (
        <Chip onClick={() => startAt("lease")} disabled={!ready}><Footprints size={14} aria-hidden="true" />Start walking</Chip>
      )}
    </Group>
    <div className="v3d-group">
      <h3>Jump to area</h3>
      <div className="v3d-focus">
        {WALK_SPAWNS.map((sp) => (
          <button key={sp.id} type="button" className="v3d-focusbtn" disabled={!ready} onClick={() => startAt(sp.id)}>
            <MapPin size={14} aria-hidden="true" /><span>{sp.label}</span>
          </button>
        ))}
      </div>
    </div>
    <div className="v3d-group">
      <h3>Controls</h3>
      <ul className="v3d-keys">
        <li><span><kbd>W</kbd><kbd>S</kbd> or <kbd>↑</kbd><kbd>↓</kbd></span><b>Walk forward / back</b></li>
        <li><span><kbd>A</kbd><kbd>D</kbd> or <kbd>←</kbd><kbd>→</kbd></span><b>Turn left / right</b></li>
        <li><span><kbd>Shift</kbd> / <kbd>Space</kbd></span><b>Sprint / Step</b></li>
        <li><span>Drag or <kbd>Q</kbd><kbd>E</kbd></span><b>Look around</b></li>
        <li><span><kbd>Esc</kbd></span><b>Exit Walk</b></li>
      </ul>
    </div>
    <p className="v3d-hint">Walk smoothly up any staircase onto the mud tanks, inside the open camp trailers, or up to the rig floor. On phones, use the thumbstick to walk and turn.</p>
  </>;
}
