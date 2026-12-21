// The 3D mini app's model list. Add a model by adding one entry here and its files under public/viewer3d/.
// The panel, its tabs, the views and the toggles are all driven by this list.
import { FLOOR_STACK } from "./floorStack";

export type Vec3 = [number, number, number];

/** A named camera from the model's meta file, with the point it looks at (the meta file only has positions). */
export interface ModelView { camera: string; label: string; target: Vec3; /** Cut the ground away while this view is open (e.g. downhole). */ cutaway?: boolean; /** Fit this width (metres) across the screen instead of using the camera's lens. */ fitWidth?: number }

/** Panel tabs a model can show. Each model lists its own, in order. */
export type ModelTab = "explore" | "walk" | "map" | "downhole" | "look" | "info";
export const TAB_LABELS: Record<ModelTab, string> = { explore: "Explore", walk: "Walk", map: "Map", downhole: "Downhole", look: "Look", info: "Info" };

/** Ground surfaces the Look tab can retexture or hide. Node names come from the GLB. */
export interface GroundConfig {
  /** The wide surrounding surface (prairie). */
  outer: string[];
  /** The lease pad around the rig. */
  pad: string[];
  /** Rig mats under the substructure. */
  mats: string[];
  /** Everything hidden when the ground is off or cut away. */
  hide: string[];
  /** Area (x, z min/max, metres) that gets contact shadows, and the surface height there. */
  contact: { minX: number; maxX: number; minZ: number; maxZ: number; y: number };
}

/** "Follow the hole": the camera flies down this meta path. */
export interface DownholeConfig {
  /** Name of the meta polyline that runs down the hole (surface to bit). */
  path: string;
  /** Hole length along the path in metres. Leave out to use the drawn path. Longer than the drawn path extends the last section straight. */
  holeLength?: number;
  /** Depth marker spacing (measured depth, metres). */
  markerEvery: number;
  /** Side the camera rides on (unit vector, world). */
  side: Vec3;
  /** How far beside the hole the camera rides (metres); keep it outside any earth-section slabs. */
  distance: number;
  /** Nodes hidden while following (solid layers the camera would sit inside). */
  hideWhileFollowing?: string[];
}

export interface ViewerModel {
  id: string;
  name: string;
  description: string;
  /** Draco-compressed glTF binary, served from public/. */
  glb: string;
  /** Optional JSON with mud-flow paths, labels and camera positions (see public/viewer3d/rig_meta.json). */
  meta?: string;
  tabs: ModelTab[];
  views: ModelView[];
  ground?: GroundConfig;
  downhole?: DownholeConfig;
  /** Labels below this height (metres) belong to the underground drawing. */
  undergroundBelow?: number;
  /** Facts for the Info tab. */
  info: { label: string; value: string }[];
}

export const MODELS: ViewerModel[] = [
  {
    id: "rig",
    name: "Rig",
    description: "Land drilling rig with the mud loop, top drive and the wellbore below it.",
    glb: "/viewer3d/rig.glb",
    meta: "/viewer3d/rig_meta.json",
    tabs: ["explore", "walk", "map", "downhole", "look", "info"],
    views: [
      { camera: "CamOverview", label: "Overview", target: [4, 10, 2] },
      { camera: "CamInsideMast", label: "Inside mast", target: [0.6, 40, 0] },
      { camera: "CamDownhole", label: "Downhole", target: [190, -150, 0], cutaway: true, fitWidth: 560 },
    ],
    ground: {
      outer: ["Prairie_Ground"],
      pad: ["Lease_Pad_Gravel"],
      mats: ["Rig_Mats"],
      hide: ["Prairie_Ground", "Lease_Pad_Gravel", "Lease_Road"],
      contact: { minX: -62, maxX: 62, minZ: -66, maxZ: 56, y: FLOOR_STACK.contactShadowY },
    },
    downhole: { path: "MUD_PATH_05_drillstring_down", markerEvery: 100, side: [0, 0, 1], distance: 12, hideWhileFollowing: ["Rock_Layer_Slabs"] },
    undergroundBelow: -2,
    info: [
      { label: "Type", value: "Land drilling rig, top drive" },
      { label: "Mud loop", value: "Suction, 2 pumps, standpipe, kelly hose, drill string, annulus, flowline, shakers, tanks" },
      { label: "Well path", value: "Kickoff at 150 m, 120 m build radius, about 300 m horizontal lateral" },
      { label: "Scale", value: "Metres. Underground hole, casing, drill pipe, BHA and bit drawn 4x their real diameters (lengths true)" },
      { label: "Animation", value: "Top drive travels 3 m and the quill turns (8 s loop)" },
    ],
  },
];

export const modelById = (id: string | null | undefined): ViewerModel => MODELS.find((m) => m.id === id) ?? MODELS[0];
