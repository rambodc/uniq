/** Rig labels in Uniq Wells: "<Short drilling company> <Rig number>" (e.g. "Stampede 3"), never "Rig 3". */

/** Words dropped from the end of a drilling company name, so only its core name is left. */
const SUFFIX = new Set([
  "drilling", "energy", "services", "service", "servicing", "well", "company", "co", "corp", "corporation",
  "inc", "ltd", "limited", "lp", "llc", "ulc", "plc",
]);
const PLACEHOLDER = new Set(["", "na", "n/a", "none", "unknown", "-", "—", "tbd"]);

const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
const bare = (w: string) => w.toLowerCase().replace(/[.,]/g, "");

/** "Stampede Drilling" → "Stampede", "Savanna Energy Services" → "Savanna", "Iron Hand Drilling" → "Iron Hand". "" when not recorded. */
export function shortCompany(contractor: unknown): string {
  const name = clean(contractor);
  if (PLACEHOLDER.has(name.toLowerCase())) return "";
  const words = name.split(" ");
  while (words.length > 1 && SUFFIX.has(bare(words[words.length - 1]))) words.pop();
  return words.join(" ");
}

/** The rig number on its own: strips "Rig", "#" and a leading company name/abbreviation ("PD 151", "Twilight 3"). */
export function rigNumber(rig: unknown, contractor?: unknown): string {
  let n = clean(rig);
  if (PLACEHOLDER.has(n.toLowerCase())) return "";
  n = n.replace(/^rig\b\.?\s*#?\s*/i, "").replace(/^#\s*/, "").trim();
  const company = shortCompany(contractor);
  const full = clean(contractor);
  // leading words that just repeat the company ("Savanna 439", "Precision Drilling 151") or abbreviate it ("PD 151", "PD144")
  const prefixes = [full, company].filter(Boolean).sort((a, b) => b.length - a.length);
  for (const p of prefixes) {
    const re = new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b\\s*#?\\s*`, "i");
    if (re.test(n)) { n = n.replace(re, ""); break; }
  }
  if (company && n !== company) {
    const initials = company.split(" ").map((w) => w[0]).join("");
    const abbr = [initials, company[0] + (full.split(" ")[1]?.[0] || "")].filter((a) => a && a.length >= 1);
    for (const a of abbr) {
      const re = new RegExp(`^${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*#?\\s*(?=\\d)`, "i");
      if (re.test(n)) { n = n.replace(re, ""); break; }
    }
  }
  n = n.replace(/^#\s*/, "").trim();
  // a rig "number" with no digit at all ("CWC", "Inventory tracking.") is not a rig number
  if (!/\d/.test(n)) return "";
  return n;
}

/** "Stampede 3". Falls back to the short company alone, the rig number alone, or "" when neither is recorded. */
export function rigLabel(contractor: unknown, rig: unknown): string {
  const company = shortCompany(contractor);
  const n = rigNumber(rig, contractor);
  return [company, n].filter(Boolean).join(" ");
}
