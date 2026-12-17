import { Box, CircleDot, Cog, Container, Crosshair, Filter, House, Layers, Orbit, RotateCcw, Tag, Waves } from "lucide-react";
import type { ReactNode } from "react";
import { Chip, Group } from "./ui";
import type { TabContext } from "./types";

const FOCUS_ICONS: [RegExp, ReactNode][] = [
  [/Pump/i, <Cog key="p" size={14} aria-hidden="true" />], [/Tank/i, <Container key="t" size={14} aria-hidden="true" />],
  [/Shaker/i, <Filter key="s" size={14} aria-hidden="true" />], [/Trailer/i, <House key="h" size={14} aria-hidden="true" />],
  [/Floor/i, <Layers key="f" size={14} aria-hidden="true" />], [/Bit/i, <CircleDot key="b" size={14} aria-hidden="true" />],
];
const iconFor = (name: string) => FOCUS_ICONS.find(([re]) => re.test(name))?.[1] ?? <Box size={14} aria-hidden="true" />;

export default function ExploreTab({ model, scene, ready, status, info, settings, flip, view, pickView, wholeOrbit, setWholeOrbit }: TabContext) {
  const following = status.follow.active;
  return <>
    {info.focus.length > 0 && <div className="v3d-group">
      <h3>Fly to</h3>
      <div className="v3d-focus">
        {info.focus.map((f) => <button key={f.name} type="button" className="v3d-focusbtn" disabled={!ready} onClick={() => { setWholeOrbit(false); scene?.focusOn(f.name); }}>
          {iconFor(f.name)}<span>{f.label}</span>
        </button>)}
      </div>
    </div>}
    <Group title="Orbit">
      <Chip on={wholeOrbit && status.orbit} disabled={!ready} onClick={() => { const on = !(wholeOrbit && status.orbit); setWholeOrbit(on); scene?.setOrbit(on, true); }}><Orbit size={14} aria-hidden="true" />Whole rig orbit</Chip>
      <Chip on={!wholeOrbit && status.orbit} disabled={!ready || following} onClick={() => { setWholeOrbit(false); scene?.setOrbit(!status.orbit); }}><RotateCcw size={14} aria-hidden="true" />{status.orbit && !wholeOrbit ? "Orbiting" : "Orbit here"}</Chip>
    </Group>
    <Group title="Camera">
      {model.views.map((v) => <Chip key={v.camera} on={view === v.camera && !following && !status.orbit} onClick={() => { setWholeOrbit(false); pickView(v.camera); }} disabled={!ready}>{v.label}</Chip>)}
      <Chip onClick={() => { setWholeOrbit(false); pickView(model.views[0]?.camera ?? ""); }} disabled={!ready}><RotateCcw size={14} aria-hidden="true" />Reset</Chip>
    </Group>
    <Group title="Show">
      <Chip on={settings.labels} onClick={() => flip("labels")}><Tag size={14} aria-hidden="true" />Labels</Chip>
      <Chip on={settings.flow} onClick={() => flip("flow")}><Waves size={14} aria-hidden="true" />Mud flow</Chip>
    </Group>
    <p className="v3d-hint"><Crosshair size={14} aria-hidden="true" /><span>Click or tap any part to fly in and circle it; drag or scroll to take over. <kbd>↑</kbd> <kbd>↓</kbd> raise or lower the camera, down through the ground to the well.</span></p>
  </>;
}
