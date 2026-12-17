import { Navigate, Route, Routes } from "react-router-dom";
import { MimInventoryPage, TicketPage, TicketsPage, XpressInventoryPage } from "./pages";
import { LowStock, OnRigsPage, UsagePage } from "./usagePages";
import { InventoryCountPage } from "./countPage";
import ProductPage from "./productPage";
import "./inventory.css";
import "./usage.css";
import "./pallets.css";
import "./count.css";
import "./runNotes.css";
import "./motion.css";
import "./prodlink.css";

/** Inventory Bot (rebuilt Dec 14, 2026): Xpress Inventory (Inventory + Tickets), MIM Inventory, Product Usage (with Low stock by warehouse) and On Rigs. Old addresses go to the new pages. */
export default function InventoryApp() {
  return <Routes>
    {/* Dec 16, 2026: Inventory Bot opens on Product Usage, the first tab. Xpress Inventory moved to /inventory-bot/xpress. */}
    <Route index element={<Navigate to="/inventory-bot/usage" replace />} />
    <Route path="xpress" element={<XpressInventoryPage />} />
    <Route path="tickets" element={<TicketsPage />} />
    <Route path="tickets/:id" element={<TicketPage />} />
    <Route path="product/:id" element={<ProductPage />} />
    <Route path="mim" element={<MimInventoryPage />} />
    <Route path="usage" element={<UsagePage />} />
    <Route path="rigs" element={<OnRigsPage />} />
    <Route path="rigs/list" element={<Navigate to="/inventory-bot/rigs" replace />} />
    <Route path="count" element={<InventoryCountPage lowView={(p) => <LowStock {...p} />} />} />
    <Route path="mim-inventory" element={<Navigate to="/inventory-bot/mim" replace />} />
    <Route path="*" element={<Navigate to="/inventory-bot/usage" replace />} />
  </Routes>;
}
