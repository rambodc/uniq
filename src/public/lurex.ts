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
    "See how Lurex, a hydrophobically modified anti-accretion polymer, bonds to itself to form a mesh that traps bitumen, helping keep the drill string and metal surfaces clean in horizontal heavy oil and oil sands wells.",
  posterAlt: "Green Lurex polymer mesh trapping black bitumen in a drilling fluid",
} as const;
export const LUREX_PALLET = {
  src: "/images/inventory/pallets/sack-lightgreen.webp",
  alt: "Pallet of light green Lurex anti-accretion additive bags for bitumen control",
} as const;

export const lurexBenefits = [
  { icon: "mesh", title: "Traps bitumen", text: "Lurex bonds to itself, forming a mesh that traps bitumen." },
  { icon: "pipe", title: "Clean drill string and metal surfaces", text: "By trapping bitumen, Lurex keeps the drill string and metal surfaces clean and helps prevent bitumen accretion and sticking." },
  { icon: "wellbore", title: "Minimizes washout", text: "Lurex minimizes washout." },
  { icon: "polymer", title: "Works with standard polymers", text: "Compatible with standard polymers and stripping polymers. No low pH required." },
  { icon: "rheology", title: "Supplements 3 and 6 RPM values", text: "Lurex supplements 3 and 6 RPM values (low-end rheology provided by Zan HD)." },
  { icon: "leaf", title: "Breaks down cleanly", text: "Built on a natural polymer, Lurex breaks down cleanly, with no risk of formation damage." },
] as const;

export const lurexSteps = [
  { title: "Added to the mud system", text: "Lurex is added to the drilling fluid." },
  { title: "Bonds to itself", text: "As a hydrophobically modified polymer, Lurex bonds to itself and forms a mesh in the drilling fluid." },
  { title: "Traps bitumen", text: "The mesh traps black bitumen, so it cannot stick to steel surfaces." },
  { title: "Clean equipment, minimized washout", text: "The drill string and metal surfaces stay clean, and washout is minimized." },
] as const;

export const lurexComparison = [
  { title: "Cationic encapsulants", text: "Cationic encapsulants clash with anionic polymers." },
  { title: "Anionic encapsulants", text: "Anionic encapsulants require a higher concentration of encapsulating polymer." },
  { title: "Lurex", text: "Lurex is compatible with standard polymers and stripping polymers, with no low pH required." },
] as const;

export const lurexFaqs = [
  { question: "How does Lurex control bitumen accretion?", answer: "Lurex is an anti-accretion additive that forms a mesh and traps bitumen, keeping the drill string and metal surfaces clean." },
  { question: "What is Lurex used for?", answer: "Lurex is an anti-accretion additive that prevents accretion of bitumen on metal surfaces." },
  { question: "Is Lurex compatible with standard drilling fluid polymers?", answer: "Yes. It works with standard polymers and stripping polymers, and no low pH is required." },
  { question: "Does Lurex cause formation damage?", answer: "Built on a natural polymer, Lurex breaks down cleanly, with no risk of formation damage." },
];
