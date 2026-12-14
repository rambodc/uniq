import type { ReactNode } from "react";
import type { DetailRequest, WellRow } from "../data";
import type { OverviewModel } from "../overview/model";
import type { WellAer } from "../aer/model";
import type { Well } from "./shared";

/** Everything a section needs to draw itself. WellView loads it once; sections only read it. */
export type SectionCtx = {
  id: string;
  row: WellRow | null;
  rows: WellRow[];
  well: Well | null | undefined;
  model: OverviewModel | null;
  /** The well's detailSyncedAt; changes when the box refreshes the copy. */
  version: string;
  request: DetailRequest | null;
  busy: boolean;
  refresh: () => void;
  aer: { loaded: boolean; doc: WellAer | null };
  /** This person's Show pricing switch (User Access). The Pricing tab exists only when it is on. */
  showPricing: boolean;
};

export type SubSection = {
  /** URL part after the section: /wells/:id/<section>/<sub>. The first sub is the default. */
  key: string;
  label: string;
  count?: (ctx: SectionCtx) => number | undefined;
  /** Sub-tab is hidden (and not reachable) when this says no. Missing = always shown. */
  exists?: (ctx: SectionCtx) => boolean;
  render: (ctx: SectionCtx) => ReactNode;
};

/** One data source or topic on the well page (Well Info, Fluids, AER, Nearby, and whatever comes next).
 *  Give it either `render` or `subs` (a second row of tabs). Add it to SECTIONS in ./registry. */
export type Section = {
  /** URL part: /wells/:id/<key> */
  key: string;
  label: string;
  /** Tab is hidden when this says no (e.g. AER only when AER data exists for the well). Missing = always shown. */
  exists?: (ctx: SectionCtx) => boolean;
  /** True when the section reads the well's copied detail, so it waits for it on a first open. */
  needsDetail?: boolean;
  subs?: SubSection[];
  render?: (ctx: SectionCtx) => ReactNode;
};
