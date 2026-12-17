import { Sparkles } from "lucide-react";
import { Chip, Group } from "./ui";
import type { TabContext } from "./types";
import { GROUND_LABELS, TIMES, TIME_LABELS, type GroundStyle } from "../settings";

export default function LookTab({ model, settings: s, set, flip }: TabContext) {
  const tIndex = TIMES.indexOf(s.time);
  return <>
    <div className="v3d-group v3d-time">
      <h3>Time of day <b>{TIME_LABELS[s.time]}</b></h3>
      <input type="range" min={0} max={TIMES.length - 1} step={1} value={tIndex} aria-label="Time of day" aria-valuetext={TIME_LABELS[s.time]} onChange={(e) => set("time", TIMES[Number(e.target.value)])} />
      <div className="v3d-ticks" aria-hidden="true">{TIMES.map((t) => <span key={t}>{TIME_LABELS[t]}</span>)}</div>
    </div>
    <Group title="Lighting">
      <Chip on={s.hdri} onClick={() => flip("hdri")}>HDRI light</Chip>
      <Chip on={s.shadows} onClick={() => flip("shadows")}>Soft shadows</Chip>
      <Chip on={s.contact} onClick={() => flip("contact")}>Contact shadows</Chip>
      <Chip on={s.ao} onClick={() => flip("ao")}>Ambient occlusion</Chip>
    </Group>
    <Group title="Effects">
      <Chip on={s.bloom} onClick={() => flip("bloom")}>Bloom</Chip>
      <Chip on={s.fog} onClick={() => flip("fog")}>Fog</Chip>
      <Chip on={s.vignette} onClick={() => flip("vignette")}>Vignette</Chip>
      <Chip on={s.smaa} onClick={() => flip("smaa")}>SMAA</Chip>
      <Chip on={s.dof} onClick={() => flip("dof")} title="Softens only the far background; off by default">Depth of field</Chip>
      <Chip on={s.pathTrace} onClick={() => flip("pathTrace")}><Sparkles size={14} aria-hidden="true" />Ray-traced</Chip>
    </Group>
    {model.ground && <Group title="Ground">
      {(Object.keys(GROUND_LABELS) as GroundStyle[]).map((g) => <Chip key={g} on={s.ground === g} onClick={() => set("ground", g)}>{GROUND_LABELS[g]}</Chip>)}
    </Group>}
  </>;
}
