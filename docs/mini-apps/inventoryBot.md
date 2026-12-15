# Inventory (`inventoryBot`)

Shown to people as **Inventory** since Dec 15, 2026 (was "Inventory Bot"). The id, route and Firestore paths keep the name inventoryBot.

Assigned staff and super admins. Routes under `/inventory-bot`. Do not change stored Inventory Bot documents from a pull request. Collectors and the count scripts write them. Field-level shapes for the published counts and the collector inputs are in [docs/inventory-bot.md](../inventory-bot.md).

## Screens

`src/inventory/InventoryApp.tsx`. The tab bar (`InventoryTabs` in `InvXpressPage.tsx`) is Inventory Xpress, Xpress Tickets, Product Usage, and MIM Inventory.

| Path | Screen |
| --- | --- |
| `/inventory-bot` | Inventory Xpress count (`InvXpressPage.tsx`). A warehouse below zero is listed in red and is subtracted from the warehouse totals. A product whose net warehouse total is 0 or below still appears in the lists. |
| `/inventory-bot/wells` | Same page, wells view |
| `/inventory-bot/usage` and `/inventory-bot/usage/:productKey` | Product Usage (`ProductUsagePage.tsx`) |
| `/inventory-bot/tickets` | Xpress Tickets rig board (`RigBoard.tsx`) |
| `/inventory-bot/mim-inventory` | MIM Inventory (`MimInventoryPage.tsx`): UniqEnergy stock at MIM warehouse PR PREMIUM OILFIELD SERVICES, quantities only, no tickets. Empty state until the first pull |
| `/inventory-bot/rig/:rigKey` | One rig (`RigPage.tsx`) |
| `/inventory-bot/rig/:rigKey/merge` | Merge a rig (`RigPickPage.tsx`, mode `merge`) |
| `/inventory-bot/rig/:rigKey/pair/:rowId` | Pair a row (mode `pair`) |
| `/inventory-bot/move-ticket/:ticketId` | Move an Xpress ticket onto a rig (mode `move`) |
| `/inventory-bot/mim` | Older MIM card board (`XpressBoard.tsx`). Not in the tab bar |
| `/inventory-bot/mim/well/:cardId` | One MIM card (`WellPage.tsx`) |
| `/inventory-bot/mim/move/:ticketId` | Move a MIM ticket (`MovePage.tsx`) |

Inventory Xpress, Product Usage, and MIM Inventory read the published Firestore documents in the browser. Every other screen goes through a callable. Ticket PDFs open from Storage (`src/inventory/ticketPdf.ts`).

## Firestore

One top-level collection, `inventoryBot`, document `main`, then subcollections. Browsers cannot write any of it. Client read is allowed only for the two published counts (`firestore.rules`, `canReadInventoryBot`):

- `inventoryBot/main/meta/invXpress` and `.../invXpress/parts/{n}` — Inventory Xpress result. Header keeps `summary`. When the JSON would pass 700 KB, `chunks` is the part count and `products`, `wells`, and `groups` move to `parts`.
- `inventoryBot/main/meta/productUsage` and `.../productUsage/parts/{n}` — Product Usage result, same split.
- `inventoryBot/main/mim/latest` and `.../latest/history/{YYYY-MM-DD_HHMM}` — MIM Inventory. Fields: `version`, `collectedAt`, `asOf`, `shippedSince`, `company`, `warehouse`, `allWarehouses`, `summary` (`products`, `available`, `allocated`, `inTransit`, `shipped`, `negatives`), `rows` (`key`, `name`, `pack`, `code`, `unitWeight`, `qtyPal`, `available` = MIM OnHand-Alloc, `allocated`, `inTransit`, `shipped` = Shipped DT-CT). No prices. Written from the box by `/workspace/inventory-bot/mim/parse_mim.py` from a saved MIM Inventory page.

Other paths the functions and scripts use (closed to the browser):

- `tickets` — `source` `xpress` or `mim`. Key fields read by `xpressTicket`: `type`, `rig`, `lsd`, `customer`, `wellName`, dates (`shippedAt`, `deliveredAt`, `date`, `postedAt`), `total`, `hasPdf`, `pdfPath`, `lines` (`name`/`product`, `qty`, `unit`, `price`), `charges`. The xref publish also writes `rigKey`, `xrefState`, `xrefReason` onto the ticket.
- `stock` — read by `functions/scripts/inv-xpress.mjs` (source `xpress` only).
- `products` — catalog. `meta/invXpressLinks` is an optional name map.
- `appWells/{wellId}` and `appWells/{wellId}/reports/{reportId}` — slim mud-man copy (received and returned). Not the Wells collection.
- `xrefCorrections/{id}` — staff corrections that survive the daily sync: `pair`, `unpair`, `rig`, `alias`, plus `undone`, `undoneBy`, `undoneAt`, `by`, `at`, `note`.
- `rigBoard/{rigKey}` — matched / only-app / only-Xpress counts and `suggestions`.
- `meta/xref` — last xref run (`runAt`, `xpressFrom`, `appFrom`, `totals`, `prefixes`).
- `meta/appReportSync` — copy status (`ok`, `stale`, or `error`), copied onto the Xpress result.
- `xpressCards/{id}` and `mimCards/{id}` — card name, LSD, rig, and the app-well link (`appWellId`, `linkState`, `linkSource`, `linkLocked`, `linkReason`).
- `placements/{ticketId}` — a manual (or Grok) move: `ticketId`, `cardId`, `manual`, `at`, `by`.
- `refreshRequests/{wellId}` — `{ wellId, requestedAt, requestedBy, status: "pending" }` for the box job that recopies one well.

`functions/scripts/inv-xpress.mjs` and `functions/scripts/product-usage.mjs` replace the published counts. They are not Cloud Functions and they are not scheduled in this repo. Product Usage reads the mirror `https://uniqenergymirror.firebaseio.com` and `wellsApp` history; price fields are dropped as soon as a used node is read.

## Storage

`inventoryBot/tickets/xpress/{file}.pdf` and `inventoryBot/tickets/mim/{file}.pdf`. `storage.rules` allow read for an Inventory Bot user (and a super admin) and deny write. The client only opens a path matching `inventoryBot/tickets/(xpress|mim)/{file}.pdf`.

## Code

- Frontend: `src/inventory/` (`InventoryApp.tsx`, `InvXpressPage.tsx`, `ProductUsagePage.tsx`, `MimInventoryPage.tsx`, `mimInventory.ts`, `RigBoard.tsx`, `RigPage.tsx`, `RigPickPage.tsx`, `XpressBoard.tsx`, `WellPage.tsx`, `MovePage.tsx`, `invXpress.ts`, `productUsage.ts`, `ticketPdf.ts`, `rigData.tsx`, `boardState.tsx`).
- Callables in `functions/inventory-functions.js`, each `requireMiniApp(request, "inventoryBot")`: `inventoryBotXpressBoard`, `inventoryBotRecomputeXref`, `inventoryBotMimBoard`, `inventoryBotMoveTicket`, `inventoryBotLinkAppWell`, `inventoryBotOpenXpressWell`, `inventoryBotOpenMimWell`, `inventoryBotRequestWellRefresh`, `inventoryBotSaveCorrection`, `inventoryBotUndoCorrection`, `inventoryBotOpenAppWell`, `inventoryBotGrokSort`.
- Pure matchers: `functions/inventoryBot/` (`invXpress.js`, `productUsage.js`, `xrefMatch.js`, `rigMatch.js`, `xpressBoard.js`, `uniquem.js`, `mirrorUsage.js`). `inventoryBotMimBoard` and `inventoryBotGrokSort` use the `XAI_API_KEY` secret.

## Connections

Wells (`wellsApp`) is the completed-well copy the Product Usage script reads. The rig board uses `appWells`, not `wellsApp`. User Access grants `inventoryBot`. Grok sorting and AER (including AER voice) share the xAI secret; AER never reads Inventory Bot data.


## One on-hand total (Dec 15, 2026)

- The box count script builds one stock row per product and pack: Xpress + MIM + active rigs = total. Product Usage, Inventory Count, the product page and Low stock ("All places") all read the same rows from `inventoryBot/v2/views/inventoryCount`, with the date of each place in `places` (year shown).
- Names that differ only in wording (19 L / 19 Liters / 19LTR, case, spacing, punctuation) are one product, and packs of the same product within 6 % are one pack (22.7 kg = 22.68 kg). When unsure, rows stay separate; no quantity is dropped (the script checks totals before publishing).
- Pallets, empty pails/drums/totes and fees are listed under Packaging and are not in any total. Negative MIM quantities are shown as MIM reports them, with a warning.
- One picture per product: `views/productImages` maps every name a product goes by to its image key.
- Bars: blue = Xpress, amber = MIM, green = rigs.
- Run notes (`views/runNotes`, written by `run_note.mjs` on the box) show the latest collection result under the page title, closed by default.
