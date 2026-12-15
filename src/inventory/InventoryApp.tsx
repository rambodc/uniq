import { Navigate, Route, Routes } from "react-router-dom";
import { MimInventoryPage, TicketPage, TicketsPage, XpressInventoryPage } from "./pages";
import { OnRigsPage, UsagePage } from "./usagePages";
import ProductPage from "./productPage";
import "./inventory.css";
import "./usage.css";
import "./pallets.css";

/** Inventory Bot (rebuilt Dec 14, 2026): Xpress Inventory (Inventory + Tickets), MIM Inventory, Product Usage (with Low stock by warehouse) and On Rigs. Old addresses go to the new pages. */
export default function InventoryApp() {
  return <Routes>
    <Route index element={<XpressInventoryPage />} />
    <Route path="tickets" element={<TicketsPage />} />
    <Route path="tickets/:id" element={<TicketPage />} />
    <Route path="product/:id" element={<ProductPage />} />
    <Route path="mim" element={<MimInventoryPage />} />
    <Route path="usage" element={<UsagePage />} />
    <Route path="rigs" element={<OnRigsPage view="count" />} />
    <Route path="rigs/list" element={<OnRigsPage view="rigs" />} />
    <Route path="mim-inventory" element={<Navigate to="/inventory-bot/mim" replace />} />
    <Route path="*" element={<Navigate to="/inventory-bot" replace />} />
  </Routes>;
}
