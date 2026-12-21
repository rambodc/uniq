import type { DocMap } from "./data";

/** Mud system checkboxes the mud man app stores in the well summary (notes > summaryData > well_notesAndSummaryData > <section>.tags). */
const MUD_SYSTEMS: [string, string][] = [
  ["polymer", "Polymer"], ["gelChem", "Gel Chem"], ["floc", "Floc Water"], ["amine", "Amine"], ["kcl", "KCl"], ["nacl", "NaCl"],
  ["cacl2", "CaCl2"], ["phpaInhibited", "PHPA Inhibited"], ["silicate", "Silicate"], ["invert", "Invert"], ["baseOil", "Base Oil"],
  ["wbm", "WBM"], ["producedWater", "Produced Water"], ["nitrogenFoam", "Nitrogen Foam"], ["underbalancedMPD", "Underbalanced MPD"],
];
const SECTIONS = ["surfaceNotes", "topHoleIntermediateNotes", "mainNotes", "stratNotes"];
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** The mud systems ticked for this well, in a fixed order, e.g. ["Polymer", "Gel Chem", "Amine"]. Empty when none are recorded. */
export function mudSystems(notes: DocMap | null | undefined): string[] {
  const on = new Set<string>();
  for (const doc of Object.values(notes || {})) {
    const summary = obj(obj(doc).well_notesAndSummaryData);
    for (const sec of SECTIONS) {
      const s = obj(summary[sec]);
      const tags = obj(s.tags);
      for (const [key] of MUD_SYSTEMS) if (tags[key] === true || s[key] === true) on.add(key);
    }
  }
  return MUD_SYSTEMS.filter(([key]) => on.has(key)).map(([, label]) => label);
}
