import { Route, Routes } from "react-router-dom";
import ChatList from "./ChatList";
import ChatPage from "./ChatPage";
import { VoiceProvider } from "./voice/VoiceContext";
import "./aer.css";

export default function AerApp() {
  return <VoiceProvider><Routes>
    <Route index element={<ChatList />} />
    <Route path="new" element={<ChatPage />} />
    <Route path=":chatId" element={<ChatPage />} />
  </Routes></VoiceProvider>;
}
