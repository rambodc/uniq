// The 3D mini app's model list. Add a model by adding one entry here and its files under public/viewer3d/.
// Nothing else needs to change: the panel, the views and the toggles are all driven by this list.

export type Vec3 = [number, number, number];

/** A named camera from the model's meta file, with the point it looks at (the meta file only has positions). */
export interface ModelView { camera: string; label: string; target: Vec3; /** Hide the ground surface when this view opens (e.g. a downhole cutaway). */ groundOff?: boolean; /** Fit this width (metres) across the screen instead of using the camera's lens. */ fitWidth?: number }

export interface ViewerModel {
  id: string;
  name: string;
  description: string;
  /** Draco-compressed glTF binary, served from public/. */
  glb: string;
  /** Optional JSON with mud-flow paths, labels and camera positions (see public/viewer3d/rig_meta.json). */
  meta?: string;
  views: ModelView[];
  /** Node names hidden by the Ground toggle. */
  groundNodes: string[];
  /** Labels below this height (metres) belong to the underground drawing. */
  undergroundBelow?: number;
}

export const MODELS: ViewerModel[] = [
  {
    id: "rig",
    name: "Rig",
    description: "Land drilling rig with the mud loop, top drive and the wellbore below it.",
    glb: "/viewer3d/rig.glb",
    meta: "/viewer3d/rig_meta.json",
    views: [
      { camera: "CamOverview", label: "Overview", target: [4, 10, 2] },
      { camera: "CamInsideMast", label: "Inside mast", target: [0.6, 40, 0] },
      { camera: "CamDownhole", label: "Downhole", target: [190, -150, 0], groundOff: true, fitWidth: 560 },
    ],
    groundNodes: ["Prairie_Ground", "Lease_Pad_Gravel", "Lease_Road"],
    undergroundBelow: -2,
  },
];

export const modelById = (id: string | null | undefined): ViewerModel => MODELS.find((m) => m.id === id) ?? MODELS[0];
