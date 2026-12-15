import { Route, Routes } from "react-router-dom";
import Home from "./Home";
import LicencePage from "./LicencePage";
import SettingsPage from "./Settings";
import MudSystemPage from "./MudSystemPage";
import TemplatePage from "./TemplatePage";
import ProgramPage from "./ProgramPage";
import HistoryPage from "./HistoryPage";
import { useNavTrack } from "./ui";
import "./wellplanner.css";

/** Well Planner: /well-planner (map + licences), /licence/:licence, /p/:licence (program review), /p/:licence/history, /settings (tabs), /settings/mud/:id, /settings/templates/:id. */
export default function WellPlannerApp() {
  useNavTrack();
  return <Routes>
    <Route index element={<Home />} />
    <Route path="licence/:licence" element={<LicencePage />} />
    <Route path="p/:licence" element={<ProgramPage />} />
    <Route path="p/:licence/history" element={<HistoryPage />} />
    <Route path="settings" element={<SettingsPage />} />
    <Route path="settings/mud/:id" element={<MudSystemPage />} />
    <Route path="settings/templates/:id" element={<TemplatePage />} />
    <Route path="*" element={<Home />} />
  </Routes>;
}
