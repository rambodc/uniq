/** Summary docs written weekly by the box precompute (aer/_insights/summaries/{doc}). */
export type Pair = [string, number];
export type Cust = { s: "active" | "past" | "none" | "unknown"; wells?: number; last?: string };
export type Op = { op: string; k: string | null; name: string; full: string; ini: string; c: string; n: number; hz: number; depth: number | null; zones: Pair[]; areas: Pair[]; last2w: number; prev: number; cust: Cust };
export type Zone = { z: string; n: number; hz: number; depth: number | null; ops: Pair[]; areas: Pair[]; prev: number };
export type Area = { fc: string; n: number; ops: Pair[]; zs: Pair[]; prev: number };
export type Point = { d: string; lic: string; op: string; k: string | null; z: string; dop: string; sub: string; depth: number | null; fc: string; dls: string; lat: number | null; lon: number | null; cust: Cust["s"] };
export type Tower = { twp: string; n: number; z: string; poly: [number, number, number, number] };
export type Week = { wk: string; n: number; hz: number; oil: number; gas: number; depth: number | null };
export type Month = { m: string; n: number; hz: number; depth: number | null; deep: number; hzdepth: number | null };
export type SpudWeek = { wk: string; n: number; gap: boolean };
export type Spud = { d: string; name: string; c: string; rig: string; op: string | null; z: string | null; depth: number | null; lat: number | null; lon: number | null };
export type Contractor = { c: string; n: number; rigs: number };
export type Meta = { asof: string; spudAsof: string; spudFrom: string; win: [string, string]; prevWin: [string, string]; towerFrom: string; prodMonth: string | null; gaps: [string, string][]; builtAt: string; caveats: string[] };
export type Insights = {
  meta: Meta;
  ops: Op[]; zones: Zone[]; areas: Area[]; weekly: Week[]; month: Month[]; zm: Record<string, Record<string, number>>; prevTotal: number;
  status: Record<string, number>; prodMonth: { m: string; wells: number }[];
  pts: Point[]; twps: Tower[]; spw: SpudWeek[]; contr: Contractor[]; spuds: Spud[];
  /** Customer tags and our wells come from wells.* — only for people who also have the Wells mini app. */
  hasCustomers: boolean; our: [number, number][];
};
