import { useEffect, useState } from "react";
import { loadGroup, type DocMap } from "../data";
import { buildModel, type OverviewModel } from "./model";

const GROUPS = ["reports", "products", "documents", "safety", "tracking", "notes"] as const;
/** Everything the Overview, the top cards and the 3D page draw. One-doc wells are served from memory (one read for the whole
 *  well); wells still on the old layout read their subcollections once. `version` is the well's detailSyncedAt. */
export function useOverview(id: string, well: Record<string, unknown> | null | undefined, version: string) {
  const [pack, setPack] = useState<{ key: string; model: OverviewModel } | null>(null);
  const key = `${id}:${version}`;
  useEffect(() => {
    if (!version || !well) return;
    let active = true;
    Promise.all(GROUPS.map((group) => loadGroup(id, group).catch(() => ({}) as DocMap))).then((docs) => {
      if (!active) return;
      const groups = Object.fromEntries(GROUPS.map((group, i) => [group, docs[i]])) as Record<(typeof GROUPS)[number], DocMap>;
      setPack({ key, model: buildModel(well, groups) });
    });
    return () => { active = false; };
  }, [id, version, well, key]);
  return pack?.key === key ? pack.model : null;
}
