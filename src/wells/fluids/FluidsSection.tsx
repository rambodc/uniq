import ReportsTab from "../reports/ReportsTab";
import FluidsOverview from "./FluidsOverview";
import { Documents, Notes, ProductsInventoryPane, Safety, Volumes } from "./panes";
import PricingTab from "../pricing/PricingTab";
import type { Section, SectionCtx } from "../sections/types";

const derivedOf = (c: SectionCtx) => (c.well?.derived || {}) as Record<string, unknown>;

/** Fluids: everything that comes from the mud man app's daily reports. */
const fluids: Section = {
  key: "fluids",
  label: "Fluids",
  needsDetail: true,
  subs: [
    { key: "overview", label: "Overview", render: (c) => (c.well ? <FluidsOverview well={c.well} model={c.model} busy={c.busy} refresh={c.refresh} /> : null) },
    { key: "reports", label: "Reports", count: (c) => Number(derivedOf(c).reportCount) || c.row?.reports || undefined, render: (c) => <ReportsTab id={c.id} version={c.version} /> },
    { key: "products", label: "Products & Inventory", render: (c) => <ProductsInventoryPane id={c.id} version={c.version} /> },
    { key: "safety", label: "Safety", render: (c) => <Safety id={c.id} version={c.version} /> },
    { key: "notes", label: "Notes", render: (c) => <Notes id={c.id} version={c.version} /> },
    { key: "volumes", label: "Volume tracking", render: (c) => <Volumes id={c.id} version={c.version} /> },
    { key: "documents", label: "Documents", count: (c) => Number(derivedOf(c).documents) || undefined, render: (c) => <Documents id={c.id} version={c.version} /> },
    // Everything about money for this well. Only for people whose Show pricing switch is on; everyone else never sees the tab.
    { key: "pricing", label: "Pricing", exists: (c) => c.showPricing, render: (c) => <PricingTab id={c.id} version={c.version} /> },
  ],
};
export default fluids;
