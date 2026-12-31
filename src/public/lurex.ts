/** Lurex product page content. Shared by the React page, the prerendered SEO HTML and the structured data. */
export const LUREX_PATH = "/drilling-fluid-systems/lurex";
export const LUREX_VIDEO = {
  src: "/videos/lurex-bitumen-control.mp4",
  captions: "/videos/lurex-bitumen-control.vtt",
  poster: "/images/lurex/lurex-video-poster.jpg",
  posterWebp: "/images/lurex/lurex-video-poster.webp",
  width: 1280,
  height: 720,
  duration: "PT1M14S",
  uploadDate: "2026-12-30",
  name: "Lurex bitumen control for heavy oil and oil sands drilling",
  description:
    "See how Lurex, a hydrophobically modified anti-accretion polymer, bonds to itself to form a mesh that traps bitumen on contact, helping keep drill pipe, BHA and surface equipment clean in horizontal heavy oil and oil sands wells.",
  posterAlt: "Green Lurex polymer mesh trapping black bitumen in a drilling fluid",
} as const;
export const LUREX_PALLET = {
  src: "/images/inventory/pallets/sack-lightgreen.webp",
  alt: "Pallet of light green Lurex anti-accretion additive bags for bitumen control",
} as const;

export const lurexBenefits = [
  { icon: "mesh", title: "Traps bitumen on contact", text: "Lurex bonds to itself, forming a mesh that traps bitumen on contact." },
  { icon: "pipe", title: "Clean drill pipe, BHA and surface equipment", text: "By trapping bitumen, Lurex keeps drill pipe, BHA and surface equipment clean and helps prevent bitumen accretion and sticking." },
  { icon: "wellbore", title: "Minimizes washout", text: "Lurex minimizes washout and protects wellbore stability." },
  { icon: "polymer", title: "Works with standard polymers", text: "Compatible with standard polymers and stripping polymers, it runs smoothly with standard polymer systems. No low pH required." },
  { icon: "rheology", title: "Boosts low-end rheology", text: "Lurex boosts low-end rheology, the 3 and 6 RPM readings." },
  { icon: "leaf", title: "Breaks down cleanly", text: "Built on a natural polymer, Lurex breaks down cleanly, with no risk of formation damage." },
] as const;

export const lurexSteps = [
  { title: "Added to the mud system", text: "Lurex is an off-white, water-soluble powder added to the drilling fluid. The typical dosage is 1–2 kg/m³." },
  { title: "Bonds to itself", text: "As a hydrophobically modified polymer, Lurex bonds to itself and forms a mesh in the drilling fluid." },
  { title: "Traps bitumen on contact", text: "The mesh traps black bitumen on contact, so it cannot stick to steel surfaces." },
  { title: "Clean equipment, stable wellbore", text: "Drill pipe, BHA and surface equipment stay clean, washout is minimized and wellbore stability is protected." },
] as const;

export const lurexSpecs = [
  ["Product type", "Anti-accretion additive"],
  ["Chemistry", "Hydrophobically modified polymer, built on a natural polymer"],
  ["Application", "Bitumen control in horizontal heavy oil and oil sands wells"],
  ["Appearance", "Off-white, water-soluble powder"],
  ["Specific gravity", "1.0 ± 0.02"],
  ["Typical dosage", "1–2 kg/m³"],
  ["Packaging", "22.68 kg bags"],
  ["Compatibility", "Standard polymers and stripping polymers; no low pH required"],
] as const;

export const lurexComparison = [
  { title: "Cationic encapsulants", text: "Cationic encapsulants clash with anionic polymers." },
  { title: "Anionic encapsulants", text: "Anionic encapsulants need high, costly concentrations." },
  { title: "Lurex", text: "Lurex is compatible with standard polymers and stripping polymers and runs smoothly with standard polymer systems, with no low pH required." },
] as const;

export const lurexFaqs = [
  { question: "How does Lurex control bitumen accretion?", answer: "Lurex is an anti-accretion additive that forms a mesh and traps bitumen on contact, keeping drill pipe, BHA and surface equipment clean." },
  { question: "Where is Lurex used in heavy oil and oil sands drilling?", answer: "Lurex is used for horizontal drilling in heavy oil and oil sands wells, including in Alberta and Saskatchewan." },
  { question: "Is Lurex compatible with standard drilling fluid polymers?", answer: "Yes. It works with standard polymers and stripping polymers, and no low pH is required." },
  { question: "What is the typical dosage of Lurex?", answer: "The typical dosage is 1–2 kg/m³. Lurex is supplied as a water-soluble powder in 22.68 kg bags." },
  { question: "Does Lurex cause formation damage?", answer: "Built on a natural polymer, Lurex breaks down cleanly, with no risk of formation damage." },
];
