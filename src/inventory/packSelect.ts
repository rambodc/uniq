import type { CountRow, Urow } from "./usageData";

/** Pack selection on the product page (Dec 17, 2026). The page opens on the exact pack that was clicked, even when that pack
 *  has no stock and no Inventory Count row (e.g. UniCide G15 1000 L tote). It never silently falls back to another pack. */

type Sized = { v: number; u: string } | null;
/** "1000L", "1000 L", "22.68kg", "1 m3", "M3" -> number + unit. null when there is no size (blank, "unit", "TOTE"). */
export function packSize(s: string): Sized {
  const t = (s || "").toLowerCase().replace(/,/g, ".").replace(/\u00a0/g, " ").trim();
  if (/^(1\s*)?m\s*(3|³)?$/.test(t) || t === "1 m") return { v: 1, u: "m3" };
  const m = t.match(/(\d+(?:\.\d+)?)\s*(kgs?|lbs?|kg|l|ltr|litres?|liters?|ml|m3|m³|g)\b/);
  if (!m) return null;
  const v = parseFloat(m[1]); let u = m[2];
  if (u.startsWith("kg")) u = "kg";
  else if (u.startsWith("lb")) u = "lb"; // lb packs stay their own pack (Solublok 25 lb vs 11.36 kg are separate rows)
  else if (u === "m3" || u === "m³") u = "m3";
  else if (u.startsWith("l")) u = "l";
  return { v, u };
}
const plain = (s: string) => (s || "").toLowerCase().replace(/\u00a0/g, " ").replace(/[^a-z0-9.]/g, "");
const unsized = (s: string) => { const p = plain(s); return p === "" || p === "unit"; };

/** Same pack size: equal sizes, or sizes within 6 % (the Inventory Count rule: 20 L = 19 L, 22.7 kg = 22.68 kg). */
export function samePack(a: string, b: string): boolean {
  if (unsized(a) || unsized(b)) return unsized(a) && unsized(b);
  const x = packSize(a), y = packSize(b);
  if (x && y) {
    if (x.u === "m3" || y.u === "m3") return x.u === y.u && plain(a).replace(/1/g, "") === plain(b).replace(/1/g, ""); // "M3" and "1 m3" are separate packs
    return x.u === y.u && Math.abs(x.v - y.v) <= 0.06 * Math.max(x.v, y.v) + 1e-9;
  }
  if (!x && !y) return plain(a) === plain(b);
  return false;
}

export type PackRow = CountRow & { synthetic?: boolean };

const zeroRow = (key: string, name: string, pack: string, productId: string): PackRow => ({
  key, productId, name, pack, litre: false, xpress: 0, mim: 0, rigs: 0, total: 0, byWarehouse: [], byWell: [], wellCount: 0, mimRows: [], xpressNames: [], synthetic: true,
} as unknown as PackRow);

/** Packs of this product that have no Inventory Count row: Product Usage packs (zero stock), plus the clicked pack itself. */
export function withMissingPacks(crows: CountRow[], urows: Urow[], productId: string, title: string, clicked: { row: string | null; pack: string | null }): PackRow[] {
  const out: PackRow[] = [...crows];
  for (const u of urows) {
    if (out.some((c) => samePack(c.pack, u.pack))) continue;
    const st = u.stock || { xpress: 0, mim: 0, rigs: 0, total: Number(u.onHand) || 0 };
    out.push({ ...zeroRow(u.key, u.name, u.pack, productId), xpress: st.xpress, mim: st.mim, rigs: st.rigs, total: st.total, litre: !!u.litre });
  }
  if (clicked.pack !== null && !out.some((c) => samePack(c.pack, clicked.pack || ""))) {
    // Clicked pack with no stock rows at all: show it as 0 / Not stocked under the name he clicked.
    if (clicked.pack || !out.length) out.push(zeroRow("clicked|" + (clicked.pack || ""), clicked.row || title, clicked.pack || "", productId));
  }
  return out;
}

const up = (s: string) => (s || "").trim().toUpperCase();
/** The pack to show: ?pk= (picked on this page), else the clicked pack size (?pack=), else the pack the clicked name belongs to, else the first. */
export function selectPack(packs: PackRow[], pk: string | null, row: string | null, pack: string | null, src: string | null): PackRow | undefined {
  const byPk = pk ? packs.find((c) => c.key === pk) : undefined;
  if (byPk) return byPk;
  const n = row ? up(row) : "";
  const named = (c: PackRow) => !!n && (up(c.name) === n || (c.xpressNames || []).some((x) => up(x) === n) || (c.mimRows || []).some((m) => up(m.name) === n));
  if (pack !== null && (pack || row)) {
    const exact = packs.filter((c) => plain(c.pack) === plain(pack) || (unsized(c.pack) && unsized(pack)));
    const same = exact.length ? exact : packs.filter((c) => samePack(c.pack, pack));
    if (same.length === 1) return same[0];
    if (same.length > 1) {
      const pref = src === "mim" ? same.filter((c) => (c.mimRows || []).some((m) => up(m.name) === n)) : same.filter((c) => (c.xpressNames || []).some((x) => up(x) === n));
      return pref[0] || same.find(named) || same[0];
    }
  }
  if (n) {
    const hits = packs.filter(named);
    if (hits.length) return hits.slice().sort((a, b) => b.total - a.total)[0];
  }
  return packs[0];
}
