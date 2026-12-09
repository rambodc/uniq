# Wells (`wells`)

Assigned staff and super admins. Routes under `/wells`, guarded by `RequireMiniApp app="wells"`. No prices or dollar figures anywhere: the box drops every price, cost, invoice and tax field before it writes, and the screens have no money helper (a functions test checks this).

## Screens

`src/wells/WellsApp.tsx`:

| Path | Screen |
| --- | --- |
| `/wells` | Every well (`WellsList.tsx`): segments Active / All / Completed / Removed (`?seg=`), search (`?q=`), province (`?prov=`), sort (`?sort=`), 100 rows then Show more. The list remembers its spot (segment, search, province, sort, how many rows are shown, scroll position) in `sessionStorage` (`src/wells/listState.ts`, per person), so Back from a well, or leaving to the dashboard and returning, shows the list exactly as it was without a reload; rows already in memory render on the first frame. The URL's filter parameters win when present. Logging out clears it |
| `/wells/:wellId` | Redirects to `overview` |
| `/wells/:wellId/:tab` | One well (`WellView.tsx`) |
| `/wells/:wellId/reports/:reportId` | One daily report (`ReportPage.tsx`) |

Segments: Active = status starts with "active"; Removed = status starts with "removed" (own segment, never in Active or All); All = everything except Removed. Test wells (name contains "test") are never copied.

Tabs, in order: Overview, Reports, Nearby, Products, Inventory, Safety, Notes, Volume tracking, Documents. There is no Costs tab and no AER data (the Wells page holds well info only; AER lives in its own mini app).

- Overview: the latest mud reports and the well's properties.
- Nearby: our 10 nearest wells (haversine on the list's lat/lon, in the browser).
- Header buttons: Refresh this well, Map.

Full detail loads on first open: if `wellsApp/main/wells/{wellId}` does not exist, the page calls `requestWellDetail`, watches `wellsApp/main/requests/{wellId}`, and reloads when the box marks it done (about a minute). The box also preloads wells in bulk (`/workspace/inventory-bot/sync/wells/wells_bulk.mjs`: newest wells first, then a daily pass over active wells and wells whose source changed), so most recent wells open instantly. Each preloaded well doc carries `lastSyncedAt` and `sourceHash`.

## Firestore

One top-level collection, `wellsApp`. Browsers read (rules: `canReadWells`) and never write. Readable paths only:

- `wellsApp/main/meta/index` — `version`, `builtAt`, `lastDailyAt`, `count`, `pages`, `counts`, `bounds` [{first, last}] per page
- `wellsApp/main/index/{000..}` — `rows` (about 800 per page, sorted by id): id, name, lsd, licence, operator, contractor, rig, status, province, field, formation, spud, released, td, lat, lon, reports, firstReport, lastReport, source
- `wellsApp/main/meta/aerIndex` — `ids` of wells with an AER summary, `asOf`, `count` (not read by the Wells page; left for now)
- `wellsApp/main/aer/{wellId}` — slim AER/Petrinex summary (not read by the Wells page; left for now)
- `wellsApp/main/wells/{wellId}` — one doc per well (`layout: "onedoc-v1"`, written by the box's `wells_bulk.mjs` / `onedoc.mjs`): the well's root fields as before, plus `x.*` JSON strings that hold its reports, per-report inventory (each distinct line stored once, referenced by index), products, inventory, safety, notes, volume tracking and documents (PDF links). A rare well over ~900 KB continues in `wellsApp/main/wells/{wellId}__part2` (and `__part3`), listed in `xParts`. `src/wells/onedoc.ts` rebuilds the old per-tab docs in memory, so opening a well is one read and every tab and report page is served from it.
- Wells not migrated yet (no `layout`) still use the old subcollections `reports` (+ `reports/{id}/inventory`), `products`, `inventory`, `safety`, `notes`, `tracking`, `documents`; `data.ts` falls back to them automatically. An on-demand refresh (`requests`) still writes that old layout until the next bulk run repacks the well.
- `wellsApp/main/requests/{wellId}` — `status` pending | working | done | error, written by `requestWellDetail` and the box

The old `wellsApp/main/olderWells/**` and `meta/olderWells` copy (it carried prices) is denied to browsers and no screen reads it.

## Callables

- `requestWellDetail({ wellId })` — `requireMiniApp("wells")`; checks the well is in the list (via `meta/index.bounds`), then sets `requests/{wellId}` to pending unless a request is already pending/working or finished in the last 10 minutes.

## Box side (not in this repo)

`/workspace/inventory-bot/sync/wells/` on the box, run by the existing `app_sync.mjs` scheduler (no new scheduler). The mud man mirror is only read.

- `build_index.mjs --build` (one time) / `--weekly`: the list from the mirror's daily JSON exports.
- `daily.mjs` (inside `app_sync.mjs --daily`): new wells, a refresh of active wells and wells with a report in the last 14 days (status, report counts, and the detail copy when it exists, for PDF links), the weekly export diff, then the AER feed + summary rebuild + load.
- `detail.mjs`: the on-demand copy, run by `app_sync.mjs --requests`, which now checks about every minute.
- `aer_load.mjs` plus `/workspace/aer-wells/` (`reader_local.py`, `build.py`, `feed.py`): AER/Petrinex summaries joined by licence number. The reader is isolated so it can be swapped for BigQuery.

## Code

- Frontend: `src/wells/WellsApp.tsx`, `WellsList.tsx`, `WellView.tsx`, `ReportPage.tsx`, `ProductionChart.tsx`, `chrome.tsx`, `data.ts`, `onedoc.ts`, `listState.ts`, `wells.css`.
- Functions: `functions/wells-functions.js` (`requestWellDetail`), `functions/wells.js` (helpers). `functions/scripts/product-usage.mjs` (Inventory Bot) reads `wellsApp` report history with the Admin SDK.

## Connections

AER links back here (`/wells/:id`) from chats about a well, and the AER bot reads `wellsApp/main/aer` and `index`. Inventory Bot keeps its own slim copy at `inventoryBot/main/appWells`; that is not this collection.
