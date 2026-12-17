import type { ModelTab, ViewerModel } from "../models";
import type { EngineStatus, ModelScene } from "../modelScene";
import type { ViewerSettings } from "../settings";
import type { SceneInfo } from "../useModelScene";

export type FlipKey = "hdri" | "shadows" | "contact" | "ao" | "bloom" | "fog" | "dof" | "vignette" | "smaa" | "pathTrace" | "labels" | "flow" | "markers" | "spin";

/** Everything a panel tab needs. New tabs (Map, Walkthrough) get the same context. */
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
  /** The whole-rig orbit is running (vs. orbiting a focused part). */
  wholeOrbit: boolean;
  setWholeOrbit: (on: boolean) => void;
  goTab: (tab: ModelTab) => void;
}
