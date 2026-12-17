// Panel tab registry. A model lists the tabs it shows (models.ts); add a tab by adding its component here.
// Map and Walkthrough (Drop 2) plug in the same way.
import type { ComponentType } from "react";
import { Compass, Info, Palette, ArrowDownToLine } from "lucide-react";
import type { ModelTab } from "../models";
import type { TabContext } from "./types";
import ExploreTab from "./ExploreTab";
import DownholeTab from "./DownholeTab";
import LookTab from "./LookTab";
import InfoTab from "./InfoTab";

export interface TabDef { Component: ComponentType<TabContext>; Icon: ComponentType<{ size?: number; "aria-hidden"?: boolean | "true" }>; when?: (ctx: TabContext) => boolean }

export const TAB_REGISTRY: Partial<Record<ModelTab, TabDef>> = {
  explore: { Component: ExploreTab, Icon: Compass },
  downhole: { Component: DownholeTab, Icon: ArrowDownToLine, when: (ctx) => Boolean(ctx.model.downhole) },
  look: { Component: LookTab, Icon: Palette },
  info: { Component: InfoTab, Icon: Info },
};
