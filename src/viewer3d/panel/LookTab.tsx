import { Moon, Sparkles, Sun, Sunrise, Sunset, Lightbulb } from "lucide-react";
import { Chip, Group } from "./ui";
import type { TabContext } from "./types";
import { GROUND_LABELS, TIMES, TIME_LABELS, type GroundStyle, type TimeOfDay } from "../settings";

const TIME_ICONS: Record<TimeOfDay, typeof Sun> = {
  dawn: Sunrise,
  day: Sun,
  sunset: Sunset,
  night: Moon,
  studio: Lightbulb,
};

export default function LookTab({ model, settings: s, set, flip }: TabContext) {
  return <>
    <Group title="Time of day &amp; lighting">
      {TIMES.map((t) => {
        const Icon = TIME_ICONS[t];
        return (
          <Chip key={t} on={s.time === t} onClick={() => set("time", t)}>
            <Icon size={14} aria-hidden="true" />
            {TIME_LABELS[t]}
          </Chip>
        );
      })}
    </Group>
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
      {s.dof && (
        <label className="v3d-dofrow">
          <span>Depth of field strength</span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(s.dofStrength)}
            aria-label="Depth of field strength"
            aria-valuetext={Math.round(s.dofStrength) + "%"}
            onChange={(e) => set("dofStrength", Number(e.target.value))}
          />
          <b>{Math.round(s.dofStrength)}%</b>
        </label>
      )}
      <Chip on={s.pathTrace} onClick={() => flip("pathTrace")}><Sparkles size={14} aria-hidden="true" />Ray-traced</Chip>
    </Group>
    {model.ground && <Group title="Ground">
      {(Object.keys(GROUND_LABELS) as GroundStyle[]).map((g) => <Chip key={g} on={s.ground === g} onClick={() => set("ground", g)}>{GROUND_LABELS[g]}</Chip>)}
    </Group>}
  </>;
}
