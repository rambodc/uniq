import { ArrowDownToLine, CircleDot, Columns2, Eye, Layers, LogOut, Pause, Play, RefreshCw, Waves } from "lucide-react";
import type { MetaDownhole } from "../modelScene";
import { SEQUENCE_STAGES, type SequenceCameraPreset } from "../downholeSequence";
import { Chip, Group } from "./ui";
import type { TabContext } from "./types";

const SPEEDS = [0.5, 1, 2, 4];

function SizesLegend({ dh }: { dh: MetaDownhole }) {
  const rows: [string, string][] = [
    ["Surface hole", Math.round(dh.surface.hole_d_mm) + ' mm (12-1/4")'],
    ["Surface casing", dh.surface.casing],
    ["Intermediate hole", Math.round(dh.intermediate.hole_d_mm) + ' mm (8-3/4")'],
    ["Intermediate casing", dh.intermediate.casing],
    ["Main hole / bit", Math.round(dh.main_hole.hole_d_mm) + ' mm (6-1/4")'],
    ["Production liner", '114.3 mm (4-1/2")'],
    ["Drill pipe", dh.drill_pipe.size],
    ["BHA / MWD", dh.bha.size],
  ];
  return <div className="v3d-group">
    <h3>Wellbore sizes <span className="v3d-scale">drawn ×20 (same as Explore)</span></h3>
    <dl className="v3d-sizes">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
  </div>;
}

export default function DownholeTab({ scene, ready, status, info, settings, flip, setWholeOrbit }: TabContext) {
  const seq = status.seq;
  const pickCam = (preset: SequenceCameraPreset) => {
    setWholeOrbit(false);
    scene?.setSeqCamera(preset);
  };

  return <>
    <div className="v3d-group v3d-depthctl">
      <h3>
        Drilling &amp; Casing
        <b className="v3d-live">{seq.active ? seq.depthM.toLocaleString() + " m · " + seq.action : "6 stages"}</b>
      </h3>
      <div className="v3d-chips">
        <Chip
          on={seq.playing}
          onClick={() => {
            setWholeOrbit(false);
            if (!seq.active) {
              scene?.setSeqActive(true);
              scene?.setSeqCamera("half-pipe");
            }
            scene?.setSeqPlaying(!seq.playing);
          }}
          disabled={!ready}
        >
          {seq.playing ? <><Pause size={14} aria-hidden="true" />Pause</> : <><Play size={14} aria-hidden="true" />{seq.active ? "Play" : "Play sequence"}</>}
        </Chip>
        {seq.active && (
          <Chip onClick={() => scene?.setSeqActive(false)} disabled={!ready}>
            <LogOut size={14} aria-hidden="true" />Exit
          </Chip>
        )}
        <Chip
          on={seq.halfPipe}
          onClick={() => {
            if (!seq.active) scene?.setSeqActive(true);
            scene?.setSeqHalfPipe(!seq.halfPipe);
          }}
          disabled={!ready}
        >
          <Columns2 size={14} aria-hidden="true" />Half-pipe view
        </Chip>
      </div>

      <div className="v3d-speedrow" aria-label="Animation speed">
        <span>Speed</span>
        <div className="v3d-chips">
          {SPEEDS.map((sp) => (
            <Chip key={sp} on={seq.speed === sp} onClick={() => scene?.setSeqSpeed(sp)} disabled={!ready}>
              {sp}×
            </Chip>
          ))}
        </div>
      </div>

      <input
        type="range"
        min={0}
        max={1000}
        step={1}
        value={Math.round(seq.progress * 1000)}
        disabled={!ready}
        aria-label="Drilling and casing sequence timeline"
        aria-valuetext={seq.stageLabel + " at " + seq.depthM + " metres"}
        onChange={(e) => {
          setWholeOrbit(false);
          scene?.setSeqProgress(Number(e.target.value) / 1000);
        }}
      />
      <div className="v3d-ticks" aria-hidden="true"><span>0 m</span><span>600 m</span><span>1,400 m</span><span>2,800 m</span></div>
    </div>

    <div className="v3d-group">
      <h3>Select stage</h3>
      <div className="v3d-stages">
        {SEQUENCE_STAGES.map((st) => (
          <button
            key={st.id}
            type="button"
            className={seq.active && seq.stageIndex === st.id ? "v3d-stagebtn is-on" : "v3d-stagebtn"}
            disabled={!ready}
            onClick={() => {
              setWholeOrbit(false);
              scene?.jumpToSeqStage(st.id);
              if (st.kind !== "casing") scene?.setSeqCamera("follow-bit");
            }}
          >
            <b>{st.short}</b>
            <span>{st.toolSizeLabel}</span>
          </button>
        ))}
      </div>
    </div>

    <Group title="Downhole views">
      <Chip onClick={() => pickCam("follow-bit")} disabled={!ready}><CircleDot size={14} aria-hidden="true" />Follow bit</Chip>
      <Chip onClick={() => pickCam("half-pipe")} disabled={!ready}><Columns2 size={14} aria-hidden="true" />Half-pipe cutaway</Chip>
      <Chip onClick={() => pickCam("rig-floor")} disabled={!ready}><Layers size={14} aria-hidden="true" />Rig floor &amp; top drive</Chip>
      <Chip onClick={() => pickCam("full-wellbore")} disabled={!ready}><Eye size={14} aria-hidden="true" />Full wellbore</Chip>
    </Group>

    <Group title="Show">
      <Chip on={settings.flow} onClick={() => flip("flow")}><Waves size={14} aria-hidden="true" />Mud flow</Chip>
      {info.bit && <Chip on={settings.spin} onClick={() => flip("spin")}><RefreshCw size={14} aria-hidden="true" />Spin bit &amp; MWD</Chip>}
      <Chip on={settings.markers} onClick={() => flip("markers")}><ArrowDownToLine size={14} aria-hidden="true" />Depth markers</Chip>
    </Group>
    {info.downhole && <SizesLegend dh={info.downhole} />}
    <div className="v3d-legend"><p><i className="is-down" />Mud down inside the drill pipe bore</p><p><i className="is-up" />Returns up the annulus (pipe to hole or casing wall)</p></div>
  </>;
}
