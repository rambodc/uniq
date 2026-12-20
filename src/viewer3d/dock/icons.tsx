import {
  Box,
  CircleDot,
  Cog,
  Container,
  Filter,
  FlaskConical,
  Footprints,
  House,
  Layers,
  Map as MapIcon,
  MapPin,
} from "lucide-react";
import type { ReactNode } from "react";
import type { DockMode } from "./types";
import type { WalkSpawnId } from "../walkController";

/** Crisp oil-derrick vector icon for Explore mode (matches Concept 2 dock). */
export function DerrickIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2L6 21h12L12 2z" />
      <path d="M8.5 13h7" />
      <path d="M10 8h4" />
      <path d="M7.5 17.5h9" />
      <path d="M4 21h16" />
    </svg>
  );
}

/** Crisp vertical wellbore + bit icon for Downhole mode (matches Concept 2 dock). */
export function DownholeIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 3v18" />
      <path d="M17 3v18" />
      <path d="M12 3v13" />
      <path d="M9.5 14l2.5 3.5L14.5 14" />
      <path d="M4 6h3M17 6h3M4 12h3M17 12h3" />
    </svg>
  );
}

export function ModeIcon({ mode, size = 18 }: { mode: DockMode; size?: number }) {
  switch (mode) {
    case "explore":
      return <DerrickIcon size={size} />;
    case "walk":
      return <Footprints size={size} aria-hidden="true" />;
    case "downhole":
      return <DownholeIcon size={size} />;
    case "map":
      return <MapIcon size={size} aria-hidden="true" />;
  }
}

export function focusIconFor(name: string, label = ""): ReactNode {
  const key = name + " " + label;
  if (/floor|derrick|crown/i.test(key)) return <Layers size={16} aria-hidden="true" />;
  if (/tank/i.test(key)) return <Container size={16} aria-hidden="true" />;
  if (/pump/i.test(key)) return <Cog size={16} aria-hidden="true" />;
  if (/shaker|solid/i.test(key)) return <Filter size={16} aria-hidden="true" />;
  if (/chem|yard|sack|mix/i.test(key)) return <FlaskConical size={16} aria-hidden="true" />;
  if (/bit|bha|tricone/i.test(key)) return <CircleDot size={16} aria-hidden="true" />;
  if (/trailer|camp|office/i.test(key)) return <House size={16} aria-hidden="true" />;
  return <Box size={16} aria-hidden="true" />;
}

export function walkSpawnIcon(id: WalkSpawnId): ReactNode {
  switch (id) {
    case "rigfloor":
      return <Layers size={17} aria-hidden="true" />;
    case "tanks":
      return <Container size={17} aria-hidden="true" />;
    case "trailers":
      return <House size={17} aria-hidden="true" />;
    case "lease":
      return <MapPin size={17} aria-hidden="true" />;
  }
}
