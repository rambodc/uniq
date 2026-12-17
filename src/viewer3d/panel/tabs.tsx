// Panel tab registry. A model lists the tabs it shows (models.ts); add a tab by adding its component here.
import type { ComponentType } from "react";
import { ArrowDownToLine, Compass, Footprints, Info, Map as MapIcon, Palette } from "lucide-react";
import type { ModelTab } from "../models";
import type { TabContext } from "./types";
import ExploreTab from "./ExploreTab";
import WalkTab from "./WalkTab";
import MapTab from "./MapTab";
import DownholeTab from "./DownholeTab";
import LookTab from "./LookTab";
import InfoTab from "./InfoTab";

export interface TabDef { Component: ComponentType<TabContext>; Icon: ComponentType<{ size?: number; "aria-hidden"?: boolean | "true" }>; when?: (ctx: TabContext) => boolean }

export const TAB_REGISTRY: Partial<Record<ModelTab, TabDef>> = {
  explore: { Component: ExploreTab, Icon: Compass },
  walk: { Component: WalkTab, Icon: Footprints },
  map: { Component: MapTab, Icon: MapIcon },
  downhole: { Component: DownholeTab, Icon: ArrowDownToLine, when: (ctx) => Boolean(ctx.model.downhole) },
  look: { Component: LookTab, Icon: Palette },
  info: { Component: InfoTab, Icon: Info },
};
