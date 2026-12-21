import { useEffect, useState } from "react";
import {
  Aperture,
  BatteryCharging,
  ChevronDown,
  ChevronUp,
  Gauge,
  Info,
  Lightbulb,
  Moon,
  Settings,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  X,
} from "lucide-react";
import {
  GROUND_LABELS,
  QUALITIES,
  QUALITY_LABELS,
  TIME_LABELS,
  type GroundStyle,
  type TimeOfDay,
} from "../settings";
import type { DockContext } from "./types";

const PRIMARY_TIMES: { id: TimeOfDay; label: string; Icon: typeof Sun }[] = [
  { id: "day", label: "Day", Icon: Sun },
  { id: "sunset", label: "Golden", Icon: Sunset },
  { id: "night", label: "Night", Icon: Moon },
];

export function SettingsSheet({
  ctx,
  open,
  onClose,
}: {
  ctx: DockContext;
  open: boolean;
  onClose: () => void;
}) {
  const [moreLook, setMoreLook] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const { model, settings: s, set, flip, pickQuality, mapState } = ctx;
  const selectedWell = mapState.selected;

  const infoRows: { label: string; value: string }[] = [
    { label: "Rig", value: model.name },
    ...(selectedWell
      ? [
          { label: "Well", value: selectedWell.name },
          ...(selectedWell.uwi ? [{ label: "UWI", value: selectedWell.uwi }] : []),
        ]
      : model.info.slice(0, 2)),
  ];

  return (
    <div className="v3d-settings-backdrop">
      <button
        type="button"
        className="v3d-settings-outside"
        tabIndex={-1}
        aria-label="Close settings"
        onClick={onClose}
      />
      <section className="v3d-settings-card" role="dialog" aria-modal="true" aria-label="Viewer settings">
        <span className="v3d-sheet-handle" aria-hidden="true" />
        <header className="v3d-settings-head">
          <div className="v3d-settings-title">
            <Settings size={16} aria-hidden="true" />
            <h2>Settings</h2>
          </div>
          <button type="button" className="v3d-icon-close" aria-label="Close settings" onClick={onClose}>
            <X size={15} aria-hidden="true" />
          </button>
        </header>

        <div className="v3d-settings-body">
          <div className="v3d-sgroup">
            <div className="v3d-slabel">
              <Gauge size={13} aria-hidden="true" />
              <span>Quality</span>
            </div>
            <div className="v3d-qseg" role="radiogroup" aria-label="Rendering quality">
              {QUALITIES.map((q) => (
                <button
                  key={q}
                  type="button"
                  role="radio"
                  aria-checked={s.quality === q}
                  className={s.quality === q ? "v3d-qseg-btn is-on" : "v3d-qseg-btn"}
                  onClick={() => pickQuality(q)}
                >
                  {QUALITY_LABELS[q]}
                </button>
              ))}
            </div>
          </div>

          <div className="v3d-sgroup">
            <div className="v3d-slabel">
              <Sun size={13} aria-hidden="true" />
              <span>Lighting / Look</span>
            </div>
            <div className="v3d-look-grid">
              {PRIMARY_TIMES.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  className={s.time === id ? "v3d-look-tile is-on" : "v3d-look-tile"}
                  aria-pressed={s.time === id}
                  onClick={() => set("time", id)}
                >
                  <Icon size={17} aria-hidden="true" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="v3d-dof-block">
              <button
                type="button"
                className={s.dof ? "v3d-set-row is-on" : "v3d-set-row"}
                role="switch"
                aria-checked={s.dof}
                title="Softens only the far background; off by default"
                onClick={() => flip("dof")}
              >
                <Aperture size={14} aria-hidden="true" />
                <span className="v3d-set-row-label">Depth of field</span>
                <span className="v3d-switch" aria-hidden="true"><i /></span>
              </button>
              {s.dof && (
                <label className="v3d-dofrow">
                  <span>Strength</span>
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
            </div>

            <button
              type="button"
              className="v3d-more-toggle"
              aria-expanded={moreLook}
              onClick={() => setMoreLook((v) => !v)}
            >
              <span>More look &amp; ground options</span>
              {moreLook ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
            </button>

            {moreLook && (
              <div className="v3d-more-panel">
                <div className="v3d-mini-chips">
                  <button type="button" className={s.time === "dawn" ? "v3d-mchip is-on" : "v3d-mchip"} onClick={() => set("time", "dawn")}>
                    <Sunrise size={13} aria-hidden="true" />{TIME_LABELS.dawn}
                  </button>
                  <button type="button" className={s.time === "studio" ? "v3d-mchip is-on" : "v3d-mchip"} onClick={() => set("time", "studio")}>
                    <Lightbulb size={13} aria-hidden="true" />{TIME_LABELS.studio}
                  </button>
                  <button type="button" className={s.hdri ? "v3d-mchip is-on" : "v3d-mchip"} onClick={() => flip("hdri")}>HDRI</button>
                  <button type="button" className={s.shadows ? "v3d-mchip is-on" : "v3d-mchip"} onClick={() => flip("shadows")}>Shadows</button>
                  <button type="button" className={s.contact ? "v3d-mchip is-on" : "v3d-mchip"} onClick={() => flip("contact")}>Contact shadows</button>
                  <button type="button" className={s.ao ? "v3d-mchip is-on" : "v3d-mchip"} onClick={() => flip("ao")}>AO</button>
                  <button type="button" className={s.bloom ? "v3d-mchip is-on" : "v3d-mchip"} onClick={() => flip("bloom")}>Bloom</button>
                  <button type="button" className={s.fog ? "v3d-mchip is-on" : "v3d-mchip"} onClick={() => flip("fog")}>Fog</button>
                  <button type="button" className={s.vignette ? "v3d-mchip is-on" : "v3d-mchip"} onClick={() => flip("vignette")}>Vignette</button>
                  <button type="button" className={s.smaa ? "v3d-mchip is-on" : "v3d-mchip"} onClick={() => flip("smaa")}>SMAA</button>
                  <button type="button" className={s.pathTrace ? "v3d-mchip is-on" : "v3d-mchip"} onClick={() => flip("pathTrace")}>
                    <Sparkles size={12} aria-hidden="true" />Ray-traced
                  </button>
                </div>
                {model.ground && (
                  <div className="v3d-mini-chips">
                    {(Object.keys(GROUND_LABELS) as GroundStyle[]).map((g) => (
                      <button
                        key={g}
                        type="button"
                        className={s.ground === g ? "v3d-mchip is-on" : "v3d-mchip"}
                        onClick={() => set("ground", g)}
                      >
                        {GROUND_LABELS[g]}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="v3d-sgroup">
            <div className="v3d-slabel">
              <BatteryCharging size={13} aria-hidden="true" />
              <span>Battery Saver</span>
            </div>
            <div className="v3d-battery-card">
              <BatteryCharging size={16} className="v3d-bat-ico" aria-hidden="true" />
              <div className="v3d-bat-txt">
                <b>Smart pause on</b>
                <span>Rendering rests after 30 s idle</span>
              </div>
              <span className="v3d-bat-pill">Active</span>
            </div>
          </div>

          <div className="v3d-sgroup">
            <div className="v3d-slabel">
              <Info size={13} aria-hidden="true" />
              <span>Rig Info</span>
            </div>
            <dl className="v3d-riginfo">
              {infoRows.map((row) => (
                <div key={row.label}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>
    </div>
  );
}
