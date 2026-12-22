import { Navigate, Route, Routes } from "react-router-dom";
import RecapDraftsPage from "./RecapDraftsPage";
import RecapEditorPage from "./RecapEditorPage";
import "./recap.css";

/** /recap opens My Recap Drafts; /recap/new and /recap/draft/:draftId open the editor. */
export default function RecapApp() {
  return (
    <Routes>
      <Route index element={<RecapDraftsPage />} />
      <Route path="new" element={<RecapEditorPage />} />
      <Route path="draft/:draftId" element={<RecapEditorPage />} />
      <Route path="*" element={<Navigate to="/recap" replace />} />
    </Routes>
  );
}
