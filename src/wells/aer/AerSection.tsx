import { SkelCard } from "../../core/loaders";
import AerTab from "./AerTab";
import type { Section } from "../sections/types";

/** AER: from BigQuery aer.* and wells.* only, never mixed into the other sections. The tab shows only when the well has AER production or injection data. */
const aer: Section = {
  key: "aer",
  label: "AER",
  exists: (c) => !!c.aer.doc?.hasData,
  render: (c) => (c.aer.doc?.hasData ? <AerTab aer={c.aer.doc} /> : c.aer.loaded ? <p className="wx-note">No AER production or injection data for this well.</p> : <SkelCard label="Loading AER data…" cards={2} lines={4} />),
};
export default aer;
