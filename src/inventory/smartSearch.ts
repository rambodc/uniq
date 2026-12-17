/** Smarter Inventory Bot search (Dec 14, 2026): lower-case and ignore spaces and punctuation, match every name a product
 *  has (Xpress, MIM and app names), tolerate a one-letter typo for queries of 5+ characters, and rank exact and prefix hits first. */

/** Name groups from the Inventory Bot product list (inventoryBot/v2/products: name, xpressNames, mimNames, appNames). */
const NAME_GROUPS: string[][] = [["2K7","2K-7 WATER SOLUBLE PAK (1kg)","2K-7 WATER SOLUBLE PAK (1KG)"],["Activator","ACTIVATOR (1000L)","ACTIVATOR TOTE"],["All Lock","ALL-LOCK (22.68KG)"],["All Lock RPG","ALL-LOCK RPG (11.34KG)","ALL-LOCK RPG (25LB)"],["ArkBreak EN-1090","ARKBREAK EN-1090 (20KG) PAIL","ARKBREAK EN-1090"],["Arklube 1002","ARKLUBE 1002 (1000L)","ARKLUBE 1002  (1000L)"],["Arkpam A-1103","ARKPAM A-1103 (25KG)","A-1103 (25KG)"],["Barite","BARITE 41 (40KG)","BARITE - (40kg) 40/PALLET","BARITE 41 (40 KG)","BARITE 40KG","BARITE 40KG (UES)","BARITE 45.45KG"],["Bentonite - Regular","BENTONITE - REGULAR (40KG)","BENTONITE - WYOMING GEL (40kg)","BENTONITE - REGULAR 40KG","BENTONITE - REGULAR 40KG (UES)"],["Bitubust","BITUBUST (25KG)"],["Bleach","BLEACH 12% (20L)","BLEACH (20L)","BLEACH 20L","BLEACH 20L (UES)"],["Bleach (Tote)","BLEACH 12% (1000L) TOTE"],["C-III","C-III (25KG)","C-III (25KG) (UES)"],["Calcium Carbonate \"0\"","CAL CARB #0 (25kg)","CAL CARB 0","CALCIUM CARBONATE #0 25KG"],["Calcium Carbonate \"325\"","CAL CARB #325 (25kg)","CAL CARB 325","CALCIUM CARBONATE #325 25KG"],["Calcium Carbonate \"PG\"","CAL CARB POULTRY GRIT (25kg)","CAL CARB POULTRY GRIT (25KG)"],["CALCIUM CHLORIDE","CALCIUM CHLORIDE (40KG)","CALCIUM CHLORIDE (50LB)"],["Calcium Chloride Flake","CALCIUM CHLORIDE FLAKE (25KG)"],["Calcium Chloride Powder","CAL CHLORIDE POWDER (94-97%) 40KG","CAL CHLORIDE POWDER (36.36kg)","CAL CHLORIDE HT POWDER (40kg) 40/PALLET"],["Calcium Nitrate","ENVIROFLOC (36.28KG)","CALCIUM NITRATE (36.36KG) (UES)"],["Can-Break ECA","CAN-BREAK ECA (16KG) PAIL","CAN-BREAK ECA (16KG)","CANBREAK-ECA (16KG)"],["Canola Oil","CANOLA OIL (1000L)"],["Caustic Potash","CAUSTIC POTASH (25kg)"],["Caustic Soda","CAUSTIC SODA (22.68kg)","CAUSTIC SODA (25kg)","CAUSTIC SODA (22.68KG)","CAUSTIC SODA (25KG)","CAUSTIC SODA (25KG) (UES)","CAUSTIC SODA 25KG"],["CCL-2+","CCL-2 + (1L)","CCL-2 + (1L) (UES)"],["Cellophane","CELLOPHANE (11.34kg)","CELLOPHANE","CELLOFLAKE (25LB)"],["Chem Clean Green","CHEM CLEAN GREEN (20L)"],["Chembreak ECA","CHEMBREAK ECA (20KG)"],["Chrome Free Desco II","DESCO CF (11.34KG)","CF DESCO 11.34KG","CHROME FREE DESCO II (11.34KG)","CHROME FREE DESCO II (11.36KG) (UES)"],["Citric Acid","CITRIC ACID (25KG)","CITRIC ACID","CITRIC ACID 25KG"],["Clay-Control","CLAY CONTROL (1000L) TOTE","CLAY CONTROL (1000L)  TOTE","CLAY CONTROL (18L) PAIL","CLAY-CONTROL (1000L)","CLAY-CONTROL"],["Corhib","COR-HIB (CORROSION PREVENTION) (1L)"],["Defoamer","DEFOAM (20L)"],["Detergent L","DRILLING DETERGENT (18.93L)","DETERGENT L 20L"],["DRS-100","DRS-100 (20L)","DRS-100 (20L) (UES)"],["Earth Pro A-1103D","EARTH PRO A-1103D (25KG)","EARTHPRO A-1103D"],["Elixir","ELIXIR (200L)","ELIXIR (1000L) TOTE","ELIXIR (18L) PAIL","ELIXIR (200L DRUM) (UES)","ELIXIR(200L)"],["EpSealon","EPSEALON (11.36KG)","EPSEALON (11.34KG)","EPSEALON (11.34KG) (UES)","EPSEALON (11.3KG)"],["EZ Floc L","EZ-FLOC L (20L)","EZ-FLOC L (20L) (UES)"],["EZ Slide L","EZ-SLIDE L (1L)","EZ-SLIDE L (1L) (UES)"],["Foam Ranger","FOAM RANGER (20L) PAIL","FOAM RANGER (19 L PAILS)","FOAM RANGER"],["Foam Slayer","FOAM SLAYER (20L)"],["Fusion","FUSION (22.68KG)","FUSION","FUSION (22.68KG) (UES)"],["GAF-A245","GAF-A245 (25KG)","GAF-A245 (25KG) (UES)"],["GAF-C1280","GAF-C1280 (25KG)"],["Graphite Powder","GRAPHITE POWDER (22.68kg)","GRAPHITE POWDER (22.68KG)","GRAPHITE POWDER (22.68KG) (UES)"],["Gypsum","GYPSUM (22.68KG)","GYPSUM (25kg)","GYPSUM (22KG)"],["Helix","HELIX (208L)","HELIX (DRUMS 200L)"],["HYDROLIFT","HYDROLIFT (11.36 KG)"],["Hyperdrill AF 204RD","HYPERDRILL 204RD (25kg)","HYPERDRILL AF 204 RD 25KG"],["Hyperdrill AF 247RD","HYPERDRILL AF 247RD (25KG)","HYPERDRILL AF 247RD (25KG) (UES)"],["Hyperdrill CP 911","HYPERDRILL CP 911","HYPERDRILL CP 911 (25KG)"],["Inertia","INERTIA (20L)","INERTIA (20L) (UES)"],["Lignite / Humalite","HUMALITE (LIGNITE) (22.68kg)","HUMALITE (22.68KG)","HUMALITE (22.68KG) (UES)","LIGNITE / HUMALITE 22.68KG"],["Lime Hydrated","LIME - HYDRATED (22.68kg)","LIME (HYDRATED)","LIME - HYDRATED (22.68KG)","LIME - HYDRATED 22.68"],["Lubraglide Beads Fine","LUBRA-GLIDE BEADS (FINE)"],["Lurex","LUREX (22.68KG)"],["Megasol","MEGASOL (20L)","MEGASOL (20L) PAILS"],["Mineral Oil","MINERAL OIL (1.0L)","MINERAL OIL (1.0L) (UES)"],["Nanoflow","NANOFLOW (20L)","NANOFLOW (19L PAILS)"],["Nut Shell M","WALNUT MEDIUM (22.68kg)","NUT SHELL MEDIUM 22.68KG","NUTSHELL MEDIUM 22.68KG (UES)"],["Petrolift","PETROLIFT (19L) PAIL","PETROLIFT 19L PAILS"],["Potash","POTASH (25kg)","POTASH / KCL (25KG) (UES)","POTASH / KCL 25KG","POTASH TOTE"],["Potash (UES)","POTASH TOTES (1500kg)"],["Prima-Seal M","PRIMASEAL MEDIUM (18.14kg)"],["Ring Free","RING FREE (18.93L)","RING FREE"],["Sand Web","SANDWEB TOTE"],["SAPP","SAPP (25kg)","SAPP (22.68KG)","SAPP 22.68KG","SAPP 25KG","SAPP 25KG (UES)"],["Sawdust","SAWDUST (7.3KG)","SAWDUST 6.75KG","SAWDUST 7.3KG","SAWDUST 7.3KG (UES)","SAWDUST"],["Shrink Wrap","SHRINKWRAPS"],["Soap Sticks","SOAP STICKS (0.5 KG)","ENVIRO SPUD STIX","SOAP STICKS","SOAP STICKS (0.45KG)"],["Soda Ash","SODA ASH (25kg)","SODA ASH 25KG","SODA ASH 25KG (UES)"],["Sodium Bicarbonate","SODIUM BICARBONATE (22.68KG) (UES)","SODIUM BICARBONATE 22.68KG","SODIUM BICARBONATE 25KG"],["Soltex","SOLTEX (22.68kg)"],["Solublok","SOLUBLOK (11.34KG)","SOLUBLOK (11.36KG)"],["Spectra HD","SPECTRA HD (11.34KG)","SPECTRA HD"],["Spraycorr","SPRAYCORR (18L) PAIL"],["Stretch Wrap","STRETCHWRAPS"],["Sugar","SUGAR (10KG)"],["Sulphamic Acid","SULPHAMIC ACID (25kg)","SULPHAMIC ACID (25KG)","SULPHAMIC ACID (25KG) (UES)","SULPHAMIC ACID 25KG"],["Sun Sweep","SUNSWEEP (20L)","SUNSWEEP"],["SynStim","SYNSTIM (20L)","SYNSTIM (20L) (UES)"],["Targone","TARGONE (20L) PAIL","TARGONE (19L PAILS)"],["Terminox","TERMINOX (20L)","TERMINOX (19L)"],["Terminox S","TERMINOX S (25KG)"],["Thermavis HT","THERMAVIS HT (11.36KG)","THERMAVIS (HT)"],["TKPP","TKPP (22.7 kg)","TKPP (25kg)","TKPP 22.68KG","TKPP 25KG"],["Triox","TRIOX (19L) PAIL","TRIOX (19L)","TRIOX"],["U-Scav","U-SCAV (19L) PAIL","U-SCAV (19L PAILS)"],["UES Acid Blend","UES ACID BLEND (1000L) TOTE","UES ACID BLEND (1,000L)","UES ACID BLEND (1,000L) (UES)"],["UIC-101","UIC-101 (18L)","UIC-101 (PAILS)"],["ULA","ULA (200L)","ULA (200L) (UES)"],["Ultra Seal XP","ULTRA SEAL XP (11.34kg)","ULTRA SEAL XP","ULTRA SEAL XP (11.34KG)","ULTRA SEAL XP (11.34KG) (UES)"],["Ultra Wax","ULTRA WAX (20L)","ULTRA WAX"],["UniBreak 1","UNIBREAK 1 (19L)","UNIBREAK 1 (1L)","UNIBREAK 1 (PAILS)","UNIBREAK 1 (19L PAILS)","UNIBREAK 1 (20L)"],["UniBreak 8","UNI-BREAK 8 (19L)","UNI-BREAK 8"],["UniCide G15","UNICIDE G15 (19L)","UNICIDE G15 (19L PAILS)"],["UniCoat","UNICOAT (18L) PAIL","UNICOAT (19L)"],["UniCorr Clear","UNICORR CLEAR (19L)","UNICORR CLEAR (1000L) TOTE","UNI-CORR CLEAR (20L)","UNI-CORR CLEAR"],["UniCorr P","UNICORR P (20L)","UNICORR P"],["UniCorr X","UNI-CORR X (20L)"],["UniPAC HVD","UNIQ-PAC HVD (22.68 KG)","UNIPAC HVD (22.68KG)","UNIPAC HVD (22.7KG)","UNIPAC HVD (22.7KG) (UES)","UNIPAC HVD"],["UniPAC LVD","UNIPAC LVD (22.7 KG)","UNIPAC LVD  (22.7 KG)","UNIPAC LVD (22.7KG)","UNIPAC LVD (22.7KG) (UES)"],["UniSeal F","UNISEAL F (11.3KG)","UNISEAL F (11.3KG) (UES)","UNISEAL F"],["UniSeal G","UNISEAL G (11.3KG)","UNISEAL G (11.3KG) (UES)","UNISEAL G"],["UniSTAR","UNI-STAR (22.68KG)","UNISTAR (22.68KG)","UNISTAR (22.7KG)","UNISTAR (22.7KG) (UES)","UNISTAR"],["UniSTOP","UNISTOP (25KG)"],["UniVis","UNIVIS (25KG)","UNIVIS (22.68KG)"],["Uniwet II","UNIWET II (1000L) TOTE","UNIWET II 200L BARRELS"],["UOD","UOD (20L) PAIL","UOD (19L)","UOD (19L) (UES)"],["UOD H","UOD H (20L)"],["UOR","UOR (22.68KG)"],["USC-100","USC-100 (18L)"],["Zan HD","ZAN HD (25KG)","ZAN HD (25KG) (UES)","ZAN HD"]];

/** Lower-case, drop accents, spaces and every punctuation mark. "Uni-Break 8" -> "unibreak8". */
export const normSearch = (s: unknown) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]+/gu, "");

const index = new Map<string, number>();
NAME_GROUPS.forEach((grp, i) => grp.forEach((n) => { const k = normSearch(n); if (k && !index.has(k)) index.set(k, i); }));

/** The other names of the product(s) named by any of `names`. */
export function nameVariants(...names: (string | undefined | null)[]): string[] {
  const out = new Set<string>();
  for (const n of names) { const i = index.get(normSearch(n)); if (i != null) NAME_GROUPS[i].forEach((x) => out.add(x)); }
  return [...out];
}

/** Optimal string alignment distance (edits, swaps count once), stopped early above `max`. */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    const c = a[i - 1] === b[j - 1] ? 0 : 1;
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}

/** True when some run of `text` (about the query length) is within one edit of `q`. */
function nearSubstring(q: string, text: string): boolean {
  for (const len of [q.length, q.length - 1, q.length + 1]) {
    if (len < 1) continue;
    for (let i = 0; i + len <= text.length; i++) if (editDistance(q, text.slice(i, i + len), 1) <= 1) return true;
    if (len >= text.length && editDistance(q, text, 1) <= 1) return true;
  }
  return false;
}

/** Match score of one query against a row's names: 0 = exact, 1 = prefix, 2 = inside, 3 = typo, null = no match. */
export function matchScore(query: string, names: (string | undefined | null)[]): number | null {
  const whole = matchOne(query, names);
  if (whole != null) return whole;
  // Several words that are not next to each other ("unicide tote", "barite pallet", "rig 55"): every word must match.
  const words = String(query ?? "").split(/\s+/).filter((w) => normSearch(w));
  if (words.length < 2) return null;
  let worst = 0;
  for (const w of words) { const sc = matchOne(w, names); if (sc == null) return null; worst = Math.max(worst, sc); }
  return Math.max(2, worst);
}
function matchOne(query: string, names: (string | undefined | null)[]): number | null {
  const q = normSearch(query);
  if (!q) return 0;
  const all = new Set<string>();
  for (const n of names) if (n) all.add(String(n));
  for (const v of nameVariants(...names)) all.add(v);
  const texts = [...all].map(normSearch).filter(Boolean);
  let best: number | null = null;
  for (const t of texts) {
    const s = t === q ? 0 : t.startsWith(q) ? 1 : t.includes(q) ? 2 : null;
    if (s != null && (best == null || s < best)) best = s;
  }
  if (best == null && q.length >= 5 && texts.some((t) => nearSubstring(q, t))) best = 3;
  return best;
}

/** Filter and rank rows for a search. With no sort chosen, matches come exact/prefix first, then inside, then typos. */
export function searchRows<T>(rows: T[], query: string, namesOf: (r: T) => (string | undefined | null)[]): T[] {
  if (!normSearch(query)) return rows;
  const scored: { r: T; s: number; i: number }[] = [];
  rows.forEach((r, i) => { const s = matchScore(query, namesOf(r)); if (s != null) scored.push({ r, s, i }); });
  return scored.sort((a, b) => a.s - b.s || a.i - b.i).map((x) => x.r);
}
