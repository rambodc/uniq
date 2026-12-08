import { Navigate, Route, Routes } from "react-router-dom";
import WellsList from "./WellsList";
import ReportPage from "./ReportPage";
import WellView from "./WellView";
import "./wells.css";

export default function WellsApp() {
  return <Routes>
    <Route index element={<WellsList />} />
    <Route path=":wellId/reports/:reportId" element={<ReportPage />} />
    <Route path=":wellId" element={<Navigate to="overview" replace />} />
    <Route path=":wellId/:tab" element={<WellView />} />
  </Routes>;
}
