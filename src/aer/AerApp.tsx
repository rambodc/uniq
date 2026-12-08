import { Route, Routes } from "react-router-dom";
import ChatList from "./ChatList";
import ChatPage from "./ChatPage";
import "./aer.css";

export default function AerApp() {
  return <Routes>
    <Route index element={<ChatList />} />
    <Route path="new" element={<ChatPage />} />
    <Route path=":chatId" element={<ChatPage />} />
  </Routes>;
}
