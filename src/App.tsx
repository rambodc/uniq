import { lazy, Suspense, useEffect } from "react";
import { BrandLoader } from "./core/loaders";
import { Outlet, Route, Routes, useLocation } from "react-router-dom";
import PublicSite from "./public/PublicSite";
import { AuthProvider } from "./auth/AuthContext";
import SignIn from "./auth/SignIn";
import RequireMiniApp from "./auth/RequireMiniApp";
import Dashboard from "./auth/Dashboard";
import ContactInbox from "./contact/ContactInbox";
import ContactDetail from "./contact/ContactDetail";
import UsersApp from "./users/UsersApp";
import ProfileApp from "./profile/ProfileApp";
import InventoryApp from "./inventory/InventoryApp";
import WellsApp from "./wells/WellsApp";
import PhotoGate from "./photocheck/PhotoGate";
import { EmbedProvider } from "./embed/EmbedContext";
import EmbedEntry from "./embed/EmbedEntry";
const Viewer3DApp = lazy(() => import("./viewer3d/Viewer3DApp"));
const WellPlannerApp = lazy(() => import("./wellplanner/WellPlannerApp"));
const RecapApp = lazy(() => import("./recap/RecapApp"));
const BuilderApp = lazy(() => import("./builder/BuilderApp"));
import { isPrivatePage } from "./auth/privatePaths";
import { ThemeProvider } from "./auth/Theme";
import ReportButton from "./report/ReportButton";
import "./auth/portal.css";
import RouteErrorBoundary from "./core/RouteErrorBoundary";
import { onRouteChange } from "./core/versionCheck";

function PortalFrame() { return <ThemeProvider><Outlet /><ReportButton /></ThemeProvider>; }

function RouteMetadata() {
  const { pathname } = useLocation();
  useEffect(() => {
    const privatePage = isPrivatePage(pathname);
    let robots = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!privatePage) return;
    if (!robots) { robots = document.createElement("meta"); robots.name = "robots"; document.head.append(robots); }
    robots.content = "noindex, nofollow";
    document.title = "Workspace | UniqEnergy";
  }, [pathname]);
  // After a new deploy, moving to another page loads that page fresh (src/core/versionCheck.ts).
  useEffect(() => { void onRouteChange(pathname); }, [pathname]);
  return null;
}

export default function App() {
  return <AuthProvider><EmbedProvider><RouteMetadata /><RouteErrorBoundary><Routes>
    <Route element={<PortalFrame />}>
    <Route path="/signin" element={<SignIn />} />
    <Route path="/embed" element={<EmbedEntry />} />
    <Route path="/embed/:appId" element={<EmbedEntry />} />
    <Route path="/embed/:appId/*" element={<EmbedEntry />} />
    <Route element={<RequireMiniApp />}><Route path="/dashboard" element={<Dashboard />} /></Route>
    <Route element={<RequireMiniApp app="contact" />}>
      <Route path="/contact-inbox" element={<ContactInbox />} />
      <Route path="/contact-inbox/:inquiryId" element={<ContactDetail />} />
    </Route>
    <Route element={<RequireMiniApp app="inventoryBot" />}><Route path="/inventory-bot/*" element={<InventoryApp />} /></Route>
    <Route element={<RequireMiniApp app="wells" />}><Route path="/wells/*" element={<PhotoGate app="wells"><WellsApp /></PhotoGate>} /></Route>
    <Route element={<RequireMiniApp app="wellPlanner" />}><Route path="/well-planner/*" element={<Suspense fallback={<BrandLoader page label="Opening…" />}><WellPlannerApp /></Suspense>} /></Route>
    <Route element={<RequireMiniApp app="recap" />}><Route path="/recap/*" element={<Suspense fallback={<BrandLoader page label="Opening…" />}><RecapApp /></Suspense>} /></Route>
    <Route element={<RequireMiniApp app="viewer3d" />}><Route path="/3d" element={<Suspense fallback={<BrandLoader page label="Opening…" />}><Viewer3DApp /></Suspense>} /></Route>
    <Route element={<RequireMiniApp app="users" />}><Route path="/users/*" element={<UsersApp />} /></Route>
    <Route element={<RequireMiniApp app="builder" />}><Route path="/builder" element={<Suspense fallback={<BrandLoader page label="Opening…" />}><BuilderApp /></Suspense>} /><Route path="/builder/:conversationId" element={<Suspense fallback={<BrandLoader page label="Opening…" />}><BuilderApp /></Suspense>} /></Route>
    <Route element={<RequireMiniApp app="profile" />}><Route path="/profile" element={<ProfileApp />} /></Route>
    <Route element={<RequireMiniApp app="wells" />}><Route path="/profile/face-id/wells" element={<PhotoGate app="wells" enroll />} /></Route>
    </Route>
    <Route path="*" element={<PublicSite />} />
  </Routes></RouteErrorBoundary></EmbedProvider></AuthProvider>;
}
