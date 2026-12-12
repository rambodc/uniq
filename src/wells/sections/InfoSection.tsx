import { RefreshCw } from "lucide-react";
import { dayLabel, prettyEmail, whenLabel } from "../data";
import WellboreBody, { DrillingCard, TopRow, WellStory } from "../overview/Overview";
import { DetailWaiting, Kv, type Well } from "./shared";
import type { Section, SectionCtx } from "./types";

function Properties({ well, onRefresh, busy }: { well: Well; onRefresh: () => void; busy: boolean }) {
  const imported = (well.imported || {}) as Record<string, string>;
  const exported = (well.inventoryExported || {}) as Record<string, string>;
  const derived = (well.derived || {}) as Record<string, string>;
  return <>
    <section className="wx-card"><h2>Well <span className="wt-synced">{well.detailSyncedAt ? `details synced ${whenLabel(String(well.detailSyncedAt))}` : ""}</span> <button className={`wx-refresh${busy ? " busy" : ""}`} type="button" onClick={onRefresh} disabled={busy} aria-busy={busy} aria-label={busy ? "Refreshing this well…" : "Refresh this well"} title={busy ? "Refreshing this well…" : "Refresh this well"}><RefreshCw size={15} aria-hidden="true" /></button></h2><dl className="wx-kv">
      <Kv label="Well name" value={well.name} /><Kv label="LSD / UWI" value={well.location} /><Kv label="Licence" value={well.license} />
      <Kv label="AFE" value={well.afe} /><Kv label="Field" value={well.fieldName} /><Kv label="Formation" value={well.formation} />
      <Kv label="Province" value={well.province} /><Kv label="Total depth (m)" value={well.totalDepth} /><Kv label="Status" value={well.status} />
    </dl></section>
    <section className="wx-card"><h2>Operator and rig</h2><dl className="wx-kv">
      <Kv label="Operator" value={well.operator_name} /><Kv label="Operator contact" value={well.operator_contact} /><Kv label="Operator phone" value={well.operator_phone} />
      <Kv label="Drilling contractor" value={well.contractor_name} /><Kv label="Rig" value={well.rig_name} /><Kv label="Mud men" value={Object.keys((well.MudmanAccess || {}) as object).map(prettyEmail).join(", ")} />
    </dl></section>
    <section className="wx-card"><h2>Dates</h2><dl className="wx-kv">
      <Kv label="Spud" value={derived.spudDay ? dayLabel(derived.spudDay) : dayLabel(well.spud_date)} /><Kv label="Released" value={derived.releasedDay ? dayLabel(derived.releasedDay) : "—"} /><Kv label="First report" value={dayLabel(derived.firstReportDate)} />
      <Kv label="Last report" value={`${dayLabel(derived.lastReportDate)}${derived.lastReportNumber ? ` · #${derived.lastReportNumber}` : ""}`} /><Kv label="Inventory came from" value={imported.fromWellName} /><Kv label="Inventory sent to" value={exported.toWellName} />
    </dl></section>
  </>;
}


/** Well Info: the well itself. Story, drilling company, key facts and map, the 3D wellbore with hole sections, then the well's properties. */
function InfoView({ id, row, well, model, request, busy, refresh }: SectionCtx) {
  return <>
    {well && <WellStory model={model} />}
    {well && <DrillingCard well={well} />}
    <TopRow id={id} row={row} well={well} model={model} />
    {well ? <WellboreBody id={id} model={model}><div className="wo-s12 wo-props"><Properties well={well} onRefresh={refresh} busy={busy} /></div></WellboreBody> : <DetailWaiting well={well} request={request} />}
  </>;
}

const info: Section = { key: "info", label: "Well Info", render: (c) => <InfoView {...c} /> };
export default info;
