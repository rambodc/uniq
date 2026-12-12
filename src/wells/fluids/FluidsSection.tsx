import ReportsTab from "../reports/ReportsTab";
import FluidsOverview from "./FluidsOverview";
import { Documents, InventoryPane, Notes, ProductsPane, Safety, Volumes } from "./panes";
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
    { key: "products", label: "Products", render: (c) => <ProductsPane id={c.id} version={c.version} /> },
    { key: "inventory", label: "Inventory", render: (c) => <InventoryPane id={c.id} version={c.version} /> },
    { key: "safety", label: "Safety", render: (c) => <Safety id={c.id} version={c.version} /> },
    { key: "notes", label: "Notes", render: (c) => <Notes id={c.id} version={c.version} /> },
    { key: "volumes", label: "Volume tracking", render: (c) => <Volumes id={c.id} version={c.version} /> },
    { key: "documents", label: "Documents", count: (c) => Number(derivedOf(c).documents) || undefined, render: (c) => <Documents id={c.id} version={c.version} /> },
  ],
};
export default fluids;
