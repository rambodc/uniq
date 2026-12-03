import { doc, getDoc } from "firebase/firestore";
import { db } from "../core/firebase";
import { previewInventory } from "../auth/preview";

/** One MIM product line. Quantities only, in each product's own pack. */
export type MimRow = {
  key: string;
  name: string;
  pack: string;
  code: string;
  unitWeight: number | null;
  qtyPal: number | null;
  available: number;
  allocated: number;
  inTransit: number;
  shipped: number;
};

/** inventoryBot/main/mim/latest, written by /workspace/inventory-bot/mim/parse_mim.py. */
export type MimInventoryResult = {
  version: number;
  collectedAt: string;
  asOf: string;
  shippedSince: string;
  company: string;
  warehouse: string;
  allWarehouses: boolean;
  summary: { products: number; available: number; allocated: number; inTransit: number; shipped: number; negatives: number };
  rows: MimRow[];
};

export async function loadMimInventory(): Promise<MimInventoryResult | null> {
  const snap = await getDoc(doc(db, "inventoryBot", "main", "mim", "latest"));
  return snap.exists() ? (snap.data() as MimInventoryResult) : null;
}

export function mimInventoryError(cause: unknown) {
  const code = typeof cause === "object" && cause && "code" in cause ? String((cause as { code: unknown }).code) : "";
  if (code.includes("permission-denied")) return "MIM inventory is not available for this sign-in.";
  return "MIM inventory could not be loaded.";
}

export function previewMimInventory(): MimInventoryResult | null | undefined {
  const data = previewInventory() as { mimInventory?: MimInventoryResult | null } | null;
  return data ? data.mimInventory : undefined;
}
