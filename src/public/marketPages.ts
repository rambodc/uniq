/**
 * Public pages that group existing catalogue products by what US buyers search for.
 * Every claim here restates the product data in products.ts, the home capability facts, or the contact details.
 * Search metadata and FAQs live in seo-routes.json so the static HTML and the page stay in step.
 */
import { capabilityFacts } from "./pageCopy.ts";

export type MarketSection = {
  label: string;
  lead: string;
  rest: string;
  /** Paragraphs may link inside the site with [label](/path). */
  paragraphs: readonly string[];
  cta?: { label: string; to: string };
};

export type MarketPage = {
  path: string;
  footerLabel: string;
  eyebrow: string;
  heading: { lead: string; rest: string };
  summary: string;
  image: string;
  alt: string;
  sections: readonly MarketSection[];
  /** How many sections come before the product listing. */
  listingAfter: number;
  /** Product cards, the same cards the systems catalogue uses. */
  catalogue?: { eyebrow: string; lead: string; rest: string; slugs: readonly string[] };
  /** Product groups by job in the fluid. */
  groups?: { eyebrow: string; title: string; items: readonly { label: string; slugs: readonly string[]; to?: string; toLabel?: string }[] };
};

const blendCapacity = capabilityFacts.find(([, label]) => label === "Daily blend capacity")?.[0] ?? "";
const facility = capabilityFacts.find(([, label]) => label === "SE Calgary facility")?.[0] ?? "";

export const usSupplyPage: MarketPage = {
  path: "/us",
  footerLabel: "US Supply",
  eyebrow: "Supply to the United States",
  heading: { lead: "Drilling fluids", rest: "for US operators." },
  summary: "UniqEnergy supplies drilling fluid systems and specialty drilling chemicals to operators in the United States and Canada, from our blending base in Calgary.",
  image: "/images/fluid-horizon.jpg",
  alt: "A glowing teal horizon curving over a dark fluid surface",
  listingAfter: 1,
  sections: [
    {
      label: "US supply",
      lead: "Calgary chemistry,",
      rest: "supplied to US operators.",
      paragraphs: [
        "UniqEnergy is a Calgary drilling fluids company that supplies operators in the United States as well as Canada. We develop customized drilling fluid systems and specialty drilling chemicals, and back them with technical, blending, and field expertise.",
        `Our products are blended at a ${facility} facility in southeast Calgary with ${blendCapacity} of daily blend capacity, and are packaged in pails, drums, bags, and totes. The range below is grouped by the job each product does in the fluid.`,
        "Product selection depends on the formation, well geometry, temperature, and operating priorities of each program, so a qualified drilling-fluids engineer should review current well data before any product is used in the field.",
      ],
    },
    {
      label: "Working together",
      lead: "Start with the",
      rest: "Calgary team.",
      paragraphs: [
        "Tell us the product, the quantity, and where it needs to go. Our Calgary team will answer technical questions about the fluid program and talk through supply for your location.",
        "Call (587) 774-2131, email info@uniqenergy.com, or use the [contact form](/contact-us).",
      ],
      cta: { label: "Contact our team", to: "/contact-us" },
    },
  ],
  groups: {
    eyebrow: "Product range",
    title: "Drilling fluid products by what they do",
    items: [
      { label: "Polyanionic cellulose (PAC LV and PAC HV)", slugs: ["unipac-lvd", "unipac-hvd"] },
      { label: "Lost circulation material (LCM)", slugs: ["unistop", "solublok", "epsealon"], to: "/lost-circulation-materials", toLabel: "Lost circulation material overview" },
      { label: "Drilling fluid lubricant", slugs: ["elixir"], to: "/drilling-fluid-lubricants", toLabel: "Drilling fluid lubricant overview" },
      { label: "Rheology and filtration control", slugs: ["zan-hd", "fusion", "unistar"] },
      { label: "Oil-based drilling fluid system", slugs: ["uniq-rm"] },
      { label: "Microbial control", slugs: ["unicide-g15"] },
      { label: "Formation and interfacial treatments", slugs: ["inertia", "kaolok"] },
    ],
  },
};

export const lostCirculationPage: MarketPage = {
  path: "/lost-circulation-materials",
  footerLabel: "Lost Circulation Material",
  eyebrow: "Loss-control chemistry",
  heading: { lead: "Lost circulation material (LCM)", rest: "for drilling fluids." },
  summary: "Three loss-control products for different formations and fluid systems: UniSTOP, SoluBlok, and EpSealon.",
  image: "/images/systems-3d.png",
  alt: "Engineered drilling fluid flowing through a precision wellbore structure",
  listingAfter: 2,
  sections: [
    {
      label: "Lost circulation",
      lead: "What lost circulation",
      rest: "material does.",
      paragraphs: [
        "Lost circulation is the loss of drilling fluid into the formation instead of its return to surface. It can happen in porous rock, fissures, and fractures, and it ranges from slow seepage to severe losses. Lost circulation material (LCM) is added to the fluid to help bridge and seal those pathways.",
        "UniqEnergy supplies three loss-control products to operators in Canada and the [United States](/us). The right one depends on the fluid system and the formation, so a qualified drilling-fluids engineer should review current well data before field use.",
      ],
    },
    {
      label: "Choosing a product",
      lead: "Match the material",
      rest: "to the loss.",
      paragraphs: [
        "[UniSTOP](/drilling-fluid-systems/unistop) is a water-swellable synthetic polymer. It absorbs water and expands to help establish a low-permeability filter cake across porous rock, fissures, and fractures, and it is designed for severe seepage and lost circulation in high-loss wells.",
        "[SoluBlok](/drilling-fluid-systems/solublok) is designed for oil-based drilling fluids. It absorbs oil and expands to temporarily bridge seepage pathways, then dissolves progressively under typical downhole conditions to help minimize persistent formation residue.",
        "[EpSealon](/drilling-fluid-systems/epsealon) builds an expansive, nearly impermeable filter cake across fissured, fractured, or highly porous formations, and it can be washed from the formation after drilling to help protect productive intervals.",
      ],
    },
    {
      label: "Next step",
      lead: "Talk to our",
      rest: "Calgary team.",
      paragraphs: ["Tell us the formation, the fluid system, and the losses you are seeing, and we will help you look at the options."],
      cta: { label: "Contact our team", to: "/contact-us" },
    },
  ],
  catalogue: { eyebrow: "Loss-control products", lead: "Three ways to", rest: "control losses.", slugs: ["unistop", "solublok", "epsealon"] },
};

export const lubricantsPage: MarketPage = {
  path: "/drilling-fluid-lubricants",
  footerLabel: "Drilling Fluid Lubricant",
  eyebrow: "Torque and drag control",
  heading: { lead: "Drilling fluid lubricant", rest: "for water-based mud." },
  summary: "Elixir is a concentrated, biodegradable lubricant for water-based drilling fluids, designed to help manage torque, drag, and sticking tendency.",
  image: "/images/systems-3d.png",
  alt: "Engineered drilling fluid flowing through a precision wellbore structure",
  listingAfter: 2,
  sections: [
    {
      label: "Drilling mud lubricant",
      lead: "What a drilling mud",
      rest: "lubricant does.",
      paragraphs: [
        "A drilling fluid lubricant, also called a drilling mud lubricant, reduces friction between the drill string and the wellbore. Lower friction helps drilling teams manage torque and drag through demanding intervals.",
        "[Elixir](/drilling-fluid-systems/elixir) forms a highly lubricious boundary layer at contact surfaces to reduce metal-to-metal contact. It is a concentrated, biodegradable lubricant designed for water-based drilling fluids and is supplied in 200 L drums.",
        "UniqEnergy supplies Elixir to operators in Canada and the [United States](/us). A qualified drilling-fluids engineer should review current well data before field use.",
      ],
    },
    {
      label: "Elixir",
      lead: "What Elixir is",
      rest: "designed to do.",
      paragraphs: [
        "Elixir is designed to help reduce rotational torque and drag, support a lower coefficient of friction, and help minimize differential sticking tendency in water-based drilling fluids.",
      ],
      cta: { label: "Contact our team", to: "/contact-us" },
    },
  ],
  catalogue: { eyebrow: "Lubricant and water-based products", lead: "Lubricity and the rest of", rest: "the water-based program.", slugs: ["elixir", "fusion", "unipac-lvd", "zan-hd"] },
};

export const browseByNeedLead = "Browse by need:";

export const marketPages: readonly MarketPage[] = [usSupplyPage, lostCirculationPage, lubricantsPage];
export const marketPageByPath = new Map(marketPages.map((page) => [page.path, page]));
export const marketPaths = new Set(marketPages.map((page) => page.path));

export type LinkedPart = { text: string; to?: string };
/** Splits "[label](/path)" links out of a paragraph so the page and the static HTML render the same links. */
export function linkedParts(text: string): LinkedPart[] {
  const parts: LinkedPart[] = [];
  const pattern = /\[([^\]]+)\]\((\/[^)]*)\)/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ text: match[1], to: match[2] });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
