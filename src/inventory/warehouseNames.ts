/** Warehouse display names with the city first, e.g. "Lloydminster – T-1 Transport" (Rambod, Dec 14, 2026).
 *  Cities come from the Xpress warehouse name, the address on the ticket PDFs, or Rambod's note (Wozniak = Elk Point).
 *  A warehouse whose city is not known keeps its current name unchanged. */
const CITY: Record<string, string> = {
  TBAR: "Lloydminster",
  GP: "Grande Prairie",
  RD: "Blackfalds",
  BLKD: "Blackfalds", // ticket-number prefix used as the warehouse code on one stock transfer
  SBBRK: "Brooks",
  CANNK: "Nisku",
  WBFS: "Elk Point",
};
const KNOWN_NAME: Record<string, string> = {
  TBAR: "T-1 Transport",
  GP: "Formula Powell",
  RD: "Formula Powell",
  BLKD: "Formula Powell",
  SBBRK: "Smithbrook",
  CANNK: "Di-Corp",
  WBFS: "Wozniak Bulk Fuel Sales Inc.",
};
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Display name for a warehouse. "name" is the name the data gives (may be empty or the code itself). */
export function warehouseLabel(code: string | null | undefined, name?: string | null): string {
  const c = (code || "").trim();
  const raw = (name || "").trim();
  const city = CITY[c];
  if (!city) return raw || c;
  let base = raw && raw !== c ? raw : KNOWN_NAME[c] || c;
  // Drop the city where the Xpress name already carries it ("T-1 Transport - Lloydminster", "Smithbrook-Brooks").
  base = base.replace(new RegExp("^" + esc(city) + "\\s*[-–]\\s*", "i"), "").replace(new RegExp("\\s*[-–]?\\s*" + esc(city) + "\\s*$", "i"), "").replace(/[-\s]+$/, "").trim();
  return city + " – " + (base || c);
}
