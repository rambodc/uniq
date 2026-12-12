import { BrandLoader } from "../core/loaders";
import { lazy, Suspense, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import ReportPage from "./ReportPage";
import WellView from "./WellView";
import Well3DPage from "./overview/Well3DPage";
import { useTrail } from "./nav";
import "./wells.css";

const WellsHome = lazy(() => import("./home/WellsHome"));

/** The map page stays mounted (hidden) while a well, report or 3D view is open, so Close returns to the same map instance:
 *  same camera, picked well, tab, filters and search, with no reload. */
export default function WellsApp() {
  const { pathname } = useLocation();
  useTrail();
  const atHome = /^\/wells\/?$/.test(pathname);
  const [kept, setKept] = useState(atHome);
  if (atHome && !kept) setKept(true);
  return <>
    {kept && <div className="wh-keep" hidden={!atHome}><Suspense fallback={<BrandLoader page label="Loading the map…" />}><WellsHome active={atHome} /></Suspense></div>}
    {!atHome && <Routes>
      <Route path=":wellId/fluids/reports/:reportId" element={<ReportPage />} />
      <Route path=":wellId" element={<Navigate to="info" replace />} />
      <Route path=":wellId/3d" element={<Well3DPage />} />
      <Route path=":wellId/:tab/:sub?" element={<WellView />} />
      <Route path="*" element={<Navigate to="/wells" replace />} />
    </Routes>}
  </>;
}
