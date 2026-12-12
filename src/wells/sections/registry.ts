import type { Section, SubSection } from "./types";
import info from "./InfoSection";
import fluids from "../fluids/FluidsSection";
import aer from "../aer/AerSection";
import nearby from "../tabs/NearbySection";

/** The well page's top tabs, in order. To add a data source: write a Section module and list it here. */
export const SECTIONS: Section[] = [info, fluids, aer, nearby];

export type Located = { section: Section; sub: SubSection | null; path: string };

/** "fluids/reports" -> the Fluids section and its Reports sub-tab; "fluids" -> its first sub-tab; anything unknown -> Well Info. */
export function locate(path: string): Located {
  const [key, subKey] = path.split("/");
  const section = SECTIONS.find((s) => s.key === key) || SECTIONS[0];
  const sub = section.subs ? section.subs.find((s) => s.key === subKey) || section.subs[0] : null;
  return { section, sub, path: sub ? `${section.key}/${sub.key}` : section.key };
}
