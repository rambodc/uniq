/** Pallet pictures for Inventory Bot products (mockup, Dec 14, 2026).
 *  The pictures are plain packages with no names or logos, so one picture can stand for many products.
 *  A product's package type comes from its unit (19 L, 200 L, 25 kg …) and name hints ("(Tote)", "Pails").
 *  The colour is picked by a hash of the product, so the same product always gets the same picture. */
export type PackKind = "pail" | "drum" | "tote" | "sack" | "bulk" | "cases" | "icon";

export const PALLETS: Record<Exclude<PackKind, "icon">, string[]> = {
  pail: ["pail-white", "pail-blue", "pail-black", "pail-yellow", "pail-red"],
  drum: ["drum-blue", "drum-black", "drum-green", "drum-red"],
  tote: ["tote-white", "tote-blue", "tote-black"],
  sack: ["sack-yellow", "sack-white", "sack-kraft", "sack-green", "sack-red", "polysack-white", "polysack-blue"],
  bulk: ["bulk-white", "bulk-tan"],
  cases: ["jugcase-kraft", "jugcase-white"],
};
/** Pictures offered in the picture picker. Pails, drums, IBC totes and sacks each offer exactly these 8 colours (Dec 17, 2026):
 *  Red, Green, Blue, White, Black, Yellow, Orange, Light brown. The sack "kraft" picture is the light brown one.
 *  Bulk bags and cases are unchanged. The automatic pictures (PALLETS) stay as they were, so no product changes picture by itself. */
export const PICKER: Record<Exclude<PackKind, "icon">, string[]> = {
  pail: ["pail-red", "pail-green", "pail-blue", "pail-white", "pail-black", "pail-yellow", "pail-orange", "pail-lightbrown"],
  drum: ["drum-red", "drum-green", "drum-blue", "drum-white", "drum-black", "drum-yellow", "drum-orange", "drum-lightbrown"],
  tote: ["tote-red", "tote-green", "tote-blue", "tote-white", "tote-black", "tote-yellow", "tote-orange", "tote-lightbrown"],
  sack: ["sack-red", "sack-green", "sack-blue", "sack-white", "sack-black", "sack-yellow", "sack-orange", "sack-kraft"],
  bulk: PALLETS.bulk,
  cases: PALLETS.cases,
};
/** Every picture that can be shown: the automatic ones plus the picker ones. */
export const KNOWN: Record<Exclude<PackKind, "icon">, string[]> = Object.fromEntries(
  (Object.keys(PALLETS) as Exclude<PackKind, "icon">[]).map((k) => [k, [...new Set([...PALLETS[k], ...PICKER[k]])]]),
) as Record<Exclude<PackKind, "icon">, string[]>;
/** A saved picture that is no longer offered (polysack pictures, removed Dec 17, 2026) falls back to the same kind's nearest offered colour. */
const RETIRED: Record<string, string> = { "polysack-white": "sack-white", "polysack-blue": "sack-blue" };
export const offered = (id: string) => Object.values(PICKER).some((l) => l.includes(id));
export const KIND_LABEL: Record<PackKind, string> = {
  pail: "Pails", drum: "Drums", tote: "IBC totes", sack: "Sacks", bulk: "Bulk bags", cases: "Cases", icon: "Not a chemical",
};

/** Items that are not chemicals: they get an icon instead of a pallet. */
const NOT_CHEMICAL = /recycl|shrink|stretch|^\s*pallets?\b|\bsds\b|envirobag|atp test|corrosion ring|disperser|\bbook\b/i;

const num = (s: string) => parseFloat(s.replace(",", "."));
/** Size of one package from the unit ("19 L", "22.68kg", "1 m3") or, if the unit is blank, from the name ("ELIXIR (200L)"). */
export function parsePack(unit: string, name = ""): { l?: number; kg?: number; m3?: number } {
  for (const s of [unit, name]) {
    const m = (s || "").toLowerCase().replace(/\s+/g, "").match(/(\d+(?:[.,]\d+)?)(l|kg|m3|lb)(?![a-z])/);
    if (m) return m[2] === "l" ? { l: num(m[1]) } : m[2] === "kg" ? { kg: num(m[1]) } : m[2] === "lb" ? { kg: num(m[1]) * 0.4536 } : { m3: num(m[1]) };
  }
  return {};
}

export function packKind(name: string, unit: string): PackKind {
  if (NOT_CHEMICAL.test(name)) return "icon";
  const u = (unit || "").trim().toLowerCase();
  const p = parsePack(unit, name);
  if (!p.l && !p.kg && !p.m3 && (u === "unit" || u === "each" || u === "1 each" || u === "")) {
    if (/tote/i.test(name)) return "tote";
    if (/pail/i.test(name)) return "pail";
    return "icon";
  }
  if (/(^|[\s/])m3\b|brine|heavy water/i.test(name)) return "tote"; // liquids sold by the m3 and listed in kg
  if (p.kg != null && p.kg >= 900) return "bulk";
  if (/tote/i.test(name) || (p.l != null && p.l >= 900) || p.m3 != null) return "tote";
  if (p.l != null && p.l >= 150) return "drum";
  if (/pail/i.test(name) || (p.l != null && p.l >= 5)) return "pail";
  if (p.l != null || (p.kg != null && p.kg <= 2)) return "cases";
  return "sack";
}

/** Same text, same number (FNV-1a). */
export function hashOf(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export type Pick = { kind: PackKind; id: string | null; src: string; thumb: string; colour: string };
/** The picture with this id (a saved choice), or null if it is not one of the renders. */
export function pictureById(id: string): Pick | null {
  id = RETIRED[id] || id;
  for (const [kind, list] of Object.entries(KNOWN) as [Exclude<PackKind, "icon">, string[]][]) {
    if (list.includes(id)) return { kind, id, src: "/images/inventory/pallets/" + id + ".webp", thumb: "/images/inventory/pallets/thumbs/" + id + ".webp", colour: id.replace(/^[a-z]+-/, "") };
  }
  return null;
}
const colourOf = (id: string) => id.slice(id.indexOf("-") + 1);
/** Apply a saved picture choice to a row's automatic picture.
 *  - Same package type: use the saved picture.
 *  - Different package type (e.g. the product also comes as a tote): keep that row's package and use the same colour when that
 *    package comes in it, unless the user chose a different package on purpose (whole = true), when the saved picture is used everywhere. */
export function applyChoice(auto: Pick, savedId: string, whole = false): Pick {
  const saved = pictureById(savedId);
  if (!saved || auto.kind === "icon") return auto;
  if (whole || saved.kind === auto.kind) return saved;
  const list = PICKER[auto.kind as Exclude<PackKind, "icon">];
  const same = list.find((id) => colourOf(id) === saved.colour);
  return (same && pictureById(same)) || auto;
}
/** The picture for a product. "key" is the product id when known, else its cleaned name. */
export function pickPallet(key: string, name: string, unit: string): Pick {
  const kind = packKind(name, unit);
  if (kind === "icon") return { kind, id: null, src: "", thumb: "", colour: "" };
  const list = PALLETS[kind];
  const id = list[hashOf(key) % list.length];
  return { kind, id, src: "/images/inventory/pallets/" + id + ".webp", thumb: "/images/inventory/pallets/thumbs/" + id + ".webp", colour: id.replace(/^[a-z]+-/, "") };
}
