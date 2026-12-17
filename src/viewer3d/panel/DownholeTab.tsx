import { ArrowDownToLine, CircleDot, LogOut, Pause, Play, RefreshCw, Waves } from "lucide-react";
import { Chip, Group } from "./ui";
import type { TabContext } from "./types";
import type { MetaDownhole } from "../modelScene";

const mm = (r: number, scale: number, dp = 0) => ((r * 2 * 1000) / scale).toFixed(dp);

/** Hole and pipe sizes, outside in, from the model's meta (drawn x20). */
function SizesLegend({ dh }: { dh: MetaDownhole }) {
  const sc = dh.scale, rows = [
    { key: "s", depth: "0–" + Math.round(-dh.surface.shoe_y) + " m", hole: mm(dh.surface.hole_r, sc), pipe: mm(dh.surface.casing_od_r, sc, 1) + " mm casing", r: dh.surface.hole_r },
    { key: "i", depth: Math.round(-dh.surface.shoe_y) + "–" + Math.round(-dh.intermediate.shoe_y) + " m", hole: mm(dh.intermediate.hole_r, sc), pipe: mm(dh.intermediate.casing_od_r, sc, 1) + " mm casing", r: dh.intermediate.hole_r },
    { key: "m", depth: "Below " + Math.round(-dh.intermediate.shoe_y) + " m", hole: mm(dh.main_hole.hole_r, sc), pipe: "main hole & bit", r: dh.main_hole.hole_r },
  ];
  const maxR = dh.surface.hole_r;
  return <div className="v3d-group">
    <h3>Hole sizes</h3>
    <ol className="v3d-sizes">
      {rows.map((row, i) => <li key={row.key}>
        <i className="v3d-ring" style={{ width: (14 + 22 * row.r / maxR) + "px", height: (14 + 22 * row.r / maxR) + "px" }} aria-hidden="true" />
        <span><b>{row.hole} mm hole</b> / {row.pipe}<small>{row.depth}</small></span>
        {i < rows.length - 1 && <em aria-hidden="true">→</em>}
      </li>)}
      <li>
        <i className="v3d-ring is-pipe" style={{ width: (14 + 22 * dh.drill_pipe.od_r / maxR) + "px", height: (14 + 22 * dh.drill_pipe.od_r / maxR) + "px" }} aria-hidden="true" />
        <span><b>{mm(dh.drill_pipe.od_r, sc, 1)} mm drill pipe</b><small>{mm(dh.drill_pipe.id_r, sc, 1)} mm bore</small></span>
      </li>
    </ol>
    <p className="v3d-hint">Diameters drawn {dh.scale}× real so they read at rig scale; depths are true.</p>
  </div>;
}

export default function DownholeTab({ scene, ready, status, info, settings, flip, setWholeOrbit }: TabContext) {
  const f = status.follow;
  return <>
    <div className="v3d-group v3d-depthctl">
      <h3>Follow the hole <b className="v3d-live">MD {Math.round(f.md)} m · TVD {Math.round(f.tvd)} m</b></h3>
      <div className="v3d-chips">
        <Chip on={f.playing} onClick={() => { setWholeOrbit(false); scene?.setFollowPlaying(!f.playing); }} disabled={!ready}>{f.playing ? <><Pause size={14} aria-hidden="true" />Pause</> : <><Play size={14} aria-hidden="true" />{f.active ? "Play" : "Follow the hole"}</>}</Chip>
        {f.active && <Chip onClick={() => scene?.stopFollow()} disabled={!ready}><LogOut size={14} aria-hidden="true" />Exit</Chip>}
        {info.bit && <Chip onClick={() => { setWholeOrbit(false); scene?.flyToBit(); }} disabled={!ready}><CircleDot size={14} aria-hidden="true" />Fly to bit</Chip>}
      </div>
      <input type="range" min={0} max={Math.max(1, Math.round(f.length))} step={1} value={Math.round(f.md)} disabled={!ready} aria-label="Measured depth along the hole" aria-valuetext={"Measured depth " + Math.round(f.md) + " metres"} onChange={(e) => { setWholeOrbit(false); scene?.setFollowDepth(Number(e.target.value)); }} />
      <div className="v3d-ticks" aria-hidden="true"><span>Surface</span><span>{Math.round(f.length)} m</span></div>
    </div>
    <Group title="Show">
      <Chip on={settings.flow} onClick={() => flip("flow")}><Waves size={14} aria-hidden="true" />Mud flow</Chip>
      {info.bit && <Chip on={settings.spin} onClick={() => flip("spin")}><RefreshCw size={14} aria-hidden="true" />Spin bit & cones</Chip>}
      <Chip on={settings.markers} onClick={() => flip("markers")}><ArrowDownToLine size={14} aria-hidden="true" />Depth markers</Chip>
    </Group>
    {info.downhole && <SizesLegend dh={info.downhole} />}
    <div className="v3d-legend"><p><i className="is-down" />Mud down inside the drill pipe bore</p><p><i className="is-up" />Returns up the annulus (pipe to hole or casing wall)</p></div>
  </>;
}
