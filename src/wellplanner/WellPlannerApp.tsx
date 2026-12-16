import { Route, Routes } from "react-router-dom";
import Home from "./home/PlannerHome";
import LicencePage from "./licence/LicencePage";
import PlannerWellPage from "./home/PlannerWellPage";
import SettingsPage from "./Settings";
import MudSystemPage from "./MudSystemPage";
import TemplatePage from "./TemplatePage";
import ProgramPage from "./ProgramPage";
import { useNavTrack } from "./ui";
import "./wellplanner.css";

/** Well Planner: /well-planner (map + licences), /licence/:licence, /p/:licence (program review), /settings (tabs), /settings/mud/:id, /settings/templates/:id. */
export default function WellPlannerApp() {
  useNavTrack();
  return <Routes>
    <Route index element={<Home />} />
    <Route path="licence/:licence" element={<LicencePage />} />
    <Route path="well/:wellId" element={<PlannerWellPage />} />
    <Route path="p/:licence" element={<ProgramPage />} />
    <Route path="settings" element={<SettingsPage />} />
    <Route path="settings/mud/:id" element={<MudSystemPage />} />
    <Route path="settings/templates/:id" element={<TemplatePage />} />
    <Route path="*" element={<Home />} />
  </Routes>;
}
