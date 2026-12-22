import { Navigate, Route, Routes } from "react-router-dom";
import RecapDraftsPage from "./RecapDraftsPage";
import RecapEditorPage from "./RecapEditorPage";
import "./recap.css";

export default function RecapApp() {
  return (
    <Routes>
      <Route index element={<RecapEditorPage />} />
      <Route path="drafts" element={<RecapDraftsPage />} />
      <Route path="*" element={<Navigate to="/recap" replace />} />
    </Routes>
  );
}
