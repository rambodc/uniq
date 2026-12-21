import Properties from "./Properties";
import "../overview/overview.css";

type Well = Record<string, unknown>;

/** Fluids > Overview: Well, Operator and rig, and Dates cards. */
export default function FluidsOverview({ well, busy, refresh }: { well: Well; busy: boolean; refresh: () => void }) {
  return (
    <div className="wo-grid">
      <div className="wo-s12 wo-props">
        <Properties well={well} onRefresh={refresh} busy={busy} />
      </div>
    </div>
  );
}
