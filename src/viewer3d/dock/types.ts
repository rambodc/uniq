import type { EngineStatus, ModelScene } from "../modelScene";
import type { SceneInfo } from "../useModelScene";
import type { ViewerModel } from "../models";
import type { Quality, ViewerSettings } from "../settings";
import type { WalkSpawnId } from "../walkController";
import type { MapWell } from "../wellData";

export type DockMode = "explore" | "walk" | "downhole" | "map";

export type FlipKey =
  | "hdri"
  | "shadows"
  | "contact"
  | "ao"
  | "bloom"
  | "fog"
  | "dof"
  | "vignette"
  | "smaa"
  | "pathTrace"
  | "labels"
  | "flow"
  | "spin"
  | "markers";

export interface ModelChoice {
  id: string;
  name: string;
  description: string;
}

export interface MapOverlayState {
  wells: MapWell[];
  loading: boolean;
  usingFallback: boolean;
  selected: MapWell | null;
  mode: "map" | "flying" | "landed";
  satelliteOn: boolean;
  toggleSatellite: () => void;
  pickWell: (w: MapWell) => void;
  showMap: () => void;
  clearPad: () => void;
}

export interface DockContext {
  model: ViewerModel;
  scene: ModelScene | null;
  ready: boolean;
  status: EngineStatus;
  info: SceneInfo;
  settings: ViewerSettings;
  set: <K extends keyof ViewerSettings>(key: K, value: ViewerSettings[K]) => void;
  flip: (key: FlipKey) => void;
  pickQuality: (q: Quality) => void;
  wholeOrbit: boolean;
  setWholeOrbit: (on: boolean) => void;
  activeFocus: string | null;
  setActiveFocus: (name: string | null) => void;
  walkSpawn: WalkSpawnId;
  setWalkSpawn: (id: WalkSpawnId) => void;
  sprinting: boolean;
  setSprinting: (on: boolean) => void;
  goMode: (m: DockMode) => void;
  mapState: MapOverlayState;
  isMobile: boolean;
}
