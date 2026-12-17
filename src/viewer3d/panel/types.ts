import type { ModelTab, ViewerModel } from "../models";
import type { EngineStatus, ModelScene } from "../modelScene";
import type { ViewerSettings } from "../settings";
import type { SceneInfo } from "../useModelScene";
import type { MapWell } from "../wellData";

export type FlipKey = "hdri" | "shadows" | "contact" | "ao" | "bloom" | "fog" | "dof" | "vignette" | "smaa" | "pathTrace" | "labels" | "flow" | "markers" | "spin";

export interface MapTabState {
  wells: MapWell[];
  loading: boolean;
  usingFallback: boolean;
  selected: MapWell | null;
  /** "map" shows the full-stage MapLibre satellite map; "flying" is mid fly-in; "landed" shows the 3D rig on the satellite pad. */
  mode: "map" | "flying" | "landed";
  pickWell: (w: MapWell) => void;
  showMap: () => void;
  clearPad: () => void;
}

/** Everything a panel tab needs. */
export interface TabContext {
  model: ViewerModel;
  scene: ModelScene | null;
  ready: boolean;
  status: EngineStatus;
  info: SceneInfo;
  settings: ViewerSettings;
  set: <K extends keyof ViewerSettings>(key: K, value: ViewerSettings[K]) => void;
  flip: (key: FlipKey) => void;
  view: string;
  pickView: (camera: string) => void;
  wholeOrbit: boolean;
  setWholeOrbit: (on: boolean) => void;
  goTab: (tab: ModelTab) => void;
  mapState: MapTabState;
}
