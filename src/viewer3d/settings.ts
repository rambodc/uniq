// Look settings for the 3D viewer: quality presets, time of day, effects. Saved per browser in localStorage.

export type Quality = "low" | "medium" | "high" | "ultra";
export type TimeOfDay = "day" | "golden" | "dusk" | "night";
export type GroundStyle = "gravel" | "grass" | "mats" | "off";
export const QUALITIES: Quality[] = ["low", "medium", "high", "ultra"];
export const TIMES: TimeOfDay[] = ["day", "golden", "dusk", "night"];
export const TIME_LABELS: Record<TimeOfDay, string> = { day: "Day", golden: "Golden", dusk: "Dusk", night: "Night" };
export const QUALITY_LABELS: Record<Quality, string> = { low: "Low", medium: "Medium", high: "High", ultra: "Ultra" };
export const GROUND_LABELS: Record<GroundStyle, string> = { gravel: "Gravel pad", grass: "Grass", mats: "Rig mats", off: "Off" };

export interface ViewerSettings {
  /** Auto: picked for this device and lowered when the frame rate stays under about 40. */
  autoQuality: boolean;
  quality: Quality;
  time: TimeOfDay;
  hdri: boolean;
  shadows: boolean;
  contact: boolean;
  ao: boolean;
  bloom: boolean;
  fog: boolean;
  dof: boolean;
  vignette: boolean;
  smaa: boolean;
  pathTrace: boolean;
  ground: GroundStyle;
  labels: boolean;
  flow: boolean;
  /** Downhole: spin the bit, its three cones, and the spiral MWD/stabilizer. */
  spin: boolean;
  markers: boolean;
}

type PresetKeys = "hdri" | "shadows" | "contact" | "ao" | "bloom" | "dof" | "vignette" | "smaa";
export const PRESETS: Record<Quality, Pick<ViewerSettings, PresetKeys>> = {
  low: { hdri: false, shadows: false, contact: false, ao: false, bloom: false, dof: false, vignette: false, smaa: false },
  medium: { hdri: true, shadows: true, contact: false, ao: true, bloom: true, dof: false, vignette: true, smaa: true },
  high: { hdri: true, shadows: true, contact: false, ao: true, bloom: true, dof: false, vignette: true, smaa: true },
  ultra: { hdri: true, shadows: true, contact: false, ao: true, bloom: true, dof: false, vignette: true, smaa: true },
};

/** Renderer limits per preset. Phones keep the 1.5 pixel-ratio cap whatever the preset. */
export const QUALITY_PARAMS: Record<Quality, { pixelRatio: number; shadowMap: number; aoHalfRes: boolean; contactRes: number }> = {
  low: { pixelRatio: 1, shadowMap: 1024, aoHalfRes: true, contactRes: 256 },
  medium: { pixelRatio: 1.5, shadowMap: 1024, aoHalfRes: true, contactRes: 512 },
  high: { pixelRatio: 2, shadowMap: 2048, aoHalfRes: true, contactRes: 1024 },
  ultra: { pixelRatio: 2, shadowMap: 4096, aoHalfRes: false, contactRes: 1024 },
};

export const STORAGE_KEY = "uniqenergy-3d-settings-v3";

export const isPhone = () => typeof navigator !== "undefined" && (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) || matchMedia("(pointer: coarse)").matches);

/** Picks a starting preset from the GPU name: phones Medium at most, software GL Low, integrated Medium, Apple silicon and discrete GPUs High. */
export function detectQuality(): Quality {
  let gpu = "";
  try {
    const gl = document.createElement("canvas").getContext("webgl2") as WebGL2RenderingContext | null;
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    gpu = String((ext && gl?.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl?.getParameter(gl.RENDERER) || "");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    if (!gl) return "low";
  } catch { return "low"; }
  if (/SwiftShader|llvmpipe|Software|Microsoft Basic/i.test(gpu)) return "low";
  if (isPhone()) return /Mali-[4T]|Adreno \(TM\) [345]\d\d|PowerVR/i.test(gpu) ? "low" : "medium";
  if (/NVIDIA|GeForce|RTX|Quadro|Radeon|AMD|Apple M\d|Apple GPU/i.test(gpu)) return "high";
  return "medium";
}

export function presetSettings(quality: Quality, base: ViewerSettings): ViewerSettings {
  return { ...base, quality, ...PRESETS[quality] };
}

export function defaultSettings(): ViewerSettings {
  const quality = detectQuality();
  return {
    autoQuality: true,
    quality,
    time: "golden",
    ...PRESETS[quality],
    hdri: quality !== "low",
    shadows: quality !== "low",
    contact: false,
    ao: quality !== "low",
    bloom: quality !== "low",
    fog: true,
    dof: false,
    vignette: quality !== "low",
    smaa: quality !== "low",
    pathTrace: false,
    ground: "gravel",
    labels: false,
    flow: true,
    spin: true,
    markers: true,
  };
}

export function loadSettings(): ViewerSettings {
  const base = defaultSettings();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw) as Partial<ViewerSettings>;
    const merged = { ...base, ...saved, labels: false };
    // Auto keeps re-picking for the device, but never above what the saved choice dropped to.
    if (merged.autoQuality && saved.quality && QUALITIES.indexOf(saved.quality) > QUALITIES.indexOf(base.quality)) Object.assign(merged, presetSettings(base.quality, merged));
    return merged;
  } catch { return base; }
}

export function saveSettings(s: ViewerSettings) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch { /* private mode */ } }
