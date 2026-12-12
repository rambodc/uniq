import NearbyTab from "./NearbyTab";
import type { Section } from "../sections/types";

/** Nearby: the 10 closest wells, from the Wells list's coordinates. */
const nearby: Section = { key: "nearby", label: "Nearby", render: (c) => <NearbyTab rows={c.rows} row={c.row} /> };
export default nearby;
