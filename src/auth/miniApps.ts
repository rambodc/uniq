// Browser side of the mini-app registry. The list itself lives in functions/miniApps.js.
// Only the icon components are added here, because they cannot live in a server file.
import type { ComponentType } from "react";
import { Box, CircleUserRound, FileText, Hammer, Inbox, PackageSearch, ShieldCheck, type LucideProps } from "lucide-react";
import WellIcon from "./WellIcon";
import RecapIcon from "./RecapIcon";
import { ASSIGNABLE_MINI_APP_IDS, MINI_APPS as REGISTRY, PHOTO_CHECK_APP_IDS, STAFF, SUPER_ADMIN, USER_TYPES } from "../../functions/miniApps.js";

export type MiniApp = (typeof REGISTRY)[number];
export type MiniAppId = MiniApp["id"];
export type UserType = (typeof USER_TYPES)[number];
export const MINI_APPS: readonly MiniApp[] = REGISTRY;
export { ASSIGNABLE_MINI_APP_IDS, PHOTO_CHECK_APP_IDS, STAFF, SUPER_ADMIN, USER_TYPES };

/** One component per icon name used in the registry; the compiler rejects a registry icon that is missing here. */
export type AppIconType = ComponentType<LucideProps> & { colorful?: boolean };
export const ICONS: Record<MiniApp["icon"], AppIconType> = { Box, CircleUserRound, FileSparkles: RecapIcon, FileText, Hammer, Inbox, PackageSearch, ShieldCheck, WellIcon };
export const USER_TYPE_LABELS: Record<UserType, string> = { super_admin: "Super admin", staff: "Staff" };
export const miniAppById = (id: MiniAppId): MiniApp => MINI_APPS.find((app) => app.id === id)!;
/** The mini app with this id, or undefined for an id that no longer exists (e.g. a removed mini app still saved on an old record or log row). */
export const findMiniApp = (id: string | null | undefined): MiniApp | undefined => MINI_APPS.find((app) => app.id === id);
