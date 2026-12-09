import { Route, Routes } from "react-router-dom";
import ChatPage from "./ChatPage";
import InsightsPage from "./insights/InsightsPage";
import { VoiceProvider } from "./voice/VoiceContext";
import "./aer.css";

export default function AerApp() {
  return <VoiceProvider><Routes>
    <Route index element={<InsightsPage />} />
    <Route path="new" element={<ChatPage />} />
    <Route path=":chatId" element={<ChatPage />} />
  </Routes></VoiceProvider>;
}
