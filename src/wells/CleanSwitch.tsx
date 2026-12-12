import type { CleanMode } from "./cleanMode";

/** Small segmented switch: Clean (default) | Reported. */
export default function CleanSwitch({ mode, onChange, note }: { mode: CleanMode; onChange: (m: CleanMode) => void; note?: string }) {
  return <div className="wo-clean">
    <span className="wo-cleanseg" role="group" aria-label="Clean or reported well path">
      <button type="button" className={mode === "clean" ? "on" : ""} aria-pressed={mode === "clean"} onClick={() => onChange("clean")}>Clean</button>
      <button type="button" className={mode === "reported" ? "on" : ""} aria-pressed={mode === "reported"} onClick={() => onChange("reported")}>Reported</button>
    </span>
    {note && <small className="wo-cleannote">{mode === "clean" ? note : "Reported: the daily reports exactly as entered"}</small>}
  </div>;
}
