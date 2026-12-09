// Named images Grok can use in documents it designs: asset://<name> for our logos, aer-file://<name> for a map or image
// made earlier in the same answer. Both are swapped for data: URIs before the HTML goes to the renderer, which has no
// network access to our storage.
import { readFileSync } from "node:fs";

const DIR = new URL("./assets/brand/", import.meta.url);
export const ASSETS = Object.freeze({
  "uniqenergy-logo": { file: "uniqenergy-logo.png", size: "1000x489", about: "UniqEnergy Solutions logo: green globe mark with dark (black) UNIQENERGY SOLUTIONS lettering. For white or light backgrounds." },
  "uniqenergy-logo-white": { file: "uniqenergy-logo-white.png", size: "1000x489", about: "UniqEnergy Solutions logo with white lettering. For dark or coloured backgrounds (cover pages, dark headers)." },
  "uniqenergy-mark": { file: "uniqenergy-mark.png", size: "400x289", about: "UniqEnergy green globe mark only, no lettering. For headers, footers, watermarks and small corners; works on light or dark backgrounds." },
  "uniquem-logo-white": { file: "uniquem-logo-white.png", size: "463x204", about: "Uniquem Chemical Company logo (Uniq Group company), white and green lettering. For dark backgrounds." },
  "kemko-logo-white": { file: "kemko-logo-white.png", size: "383x114", about: "Kemko logo (Uniq Group company), white lettering with green mark. For dark backgrounds." },
  "alchem-logo-white": { file: "alchem-logo-white.png", size: "838x432", about: "Alchem Energy Services logo (Uniq Group company), white lettering. For dark backgrounds." },
});
/** UniqEnergy brand colours, from the logo, for "our theme" or "our brand". */
export const BRAND = "UniqEnergy brand: bright green #00BA00 (logo green), deep green #0B6E2E, near-black #111111, white; the site also uses navy #153D56 with orange #F2672D accents.";

const cache = new Map();
export function assetDataUri(name) {
  const a = ASSETS[name];
  if (!a) return null;
  if (!cache.has(name)) cache.set(name, `data:image/png;base64,${readFileSync(new URL(a.file, DIR)).toString("base64")}`);
  return cache.get(name);
}
export const assetList = () => Object.entries(ASSETS).map(([k, a]) => `asset://${k} (${a.size} PNG, transparent): ${a.about}`);

/**
 * Replaces asset://name and aer-file://name references in HTML/CSS with data: URIs. made: Map(name -> { buffer, contentType })
 * of images built earlier in this answer. Returns { html, missing: [refs not found] }.
 */
export function inlineAssets(html, made = new Map()) {
  const missing = new Set();
  const out = String(html).replace(/(asset|aer-file):\/\/([A-Za-z0-9_.-]+)/g, (ref, kind, name) => {
    if (kind === "asset") { const uri = assetDataUri(name); if (uri) return uri; missing.add(ref); return ref; }
    const f = made.get(name);
    if (f && /^image\/(png|jpeg)$/.test(f.contentType)) return `data:${f.contentType};base64,${f.buffer.toString("base64")}`;
    missing.add(ref);
    return ref;
  });
  return { html: out, missing: [...missing] };
}
