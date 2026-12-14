import { Navigate, Route, Routes } from "react-router-dom";
import { MimInventoryPage, TicketPage, TicketsPage, XpressInventoryPage } from "./pages";
import "./inventory.css";

/** Inventory Bot (rebuilt Dec 14, 2026): Xpress Inventory (Inventory + Tickets) and MIM Inventory. Old addresses go to the new pages. */
export default function InventoryApp() {
  return <Routes>
    <Route index element={<XpressInventoryPage />} />
    <Route path="tickets" element={<TicketsPage />} />
    <Route path="tickets/:id" element={<TicketPage />} />
    <Route path="mim" element={<MimInventoryPage />} />
    <Route path="mim-inventory" element={<Navigate to="/inventory-bot/mim" replace />} />
    <Route path="*" element={<Navigate to="/inventory-bot" replace />} />
  </Routes>;
}
