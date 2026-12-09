# Wells (`wells`)

Assigned staff and super admins. Routes under `/wells`, guarded by `RequireMiniApp app="wells"`. No prices or dollar figures anywhere: the box drops every price, cost, invoice and tax field before it writes, and the screens have no money helper (a functions test checks this).

## Screens

`src/wells/WellsApp.tsx`:

| Path | Screen |
| --- | --- |
| `/wells` | Every well (`WellsList.tsx`): segments Active / All / Completed / Removed (`?seg=`), search (`?q=`), province (`?prov=`), sort (`?sort=`), 100 rows then Show more. The list remembers its spot (segment, search, province, sort, how many rows are shown, scroll position) in `sessionStorage` (`src/wells/listState.ts`, per person), so Back from a well, or leaving to the dashboard and returning, shows the list exactly as it was without a reload; rows already in memory render on the first frame. The URL's filter parameters win when present. Logging out clears it |
| `/wells/:wellId` | Redirects to `overview` |
| `/wells/:wellId/3d` | Full 3D wellbore on its own page (`overview/Well3DPage.tsx`, standard top bar with Back to the Overview): legs chips (show or hide each leg; **All** shows every leg, or hides all when every leg is already shown), Sections / Mud weight colouring, Casing, Progress, vertical exaggeration 1× / 5× / 10× (below the target-zone top only), zoom, and a side panel with per-leg stats, casing and daily progress. three.js loads lazily, only on this page and the Overview preview |
| `/wells/:wellId/:tab` | One well (`WellView.tsx`) |
| `/wells/:wellId/reports/:reportId` | One daily report on its own page (`ReportPage.tsx`, standard top bar with Back to the Reports tab, previous / next report). Sections in order: property cards (density with a gauge and the recommendation's alert line, funnel viscosity with its target, depth, yield point with PV and gels, temperature, fluid loss with its target, pH scale, hydrostatic and ECD; each with a trend over the well's reports and the change since the previous report); rheology (Fann readings) and chemistry; volumes (3D surface tanks, hole and losses, then active / reserve / total, where the active mud is, storage tanks, total losses and the increase since the previous report, circulation times); products added on this report (header illustration, sack / pail / litre icons, used and stock left after the report, quantities only); pumps (illustration, per-pump type, liner × stroke, output, strokes); 3D casing program (strings from earlier reports marked "from report #N") and 3D drill string with the bit face, nozzles and drilling parameters; hydraulics (annular velocity vs critical velocity, pressure drop, flow regime; units are not recorded, so none are shown); solids control; then the summary as a timeline, "this report at a glance", and the recommendations with icons and the engineer's alert last. three.js loads lazily, only for the 3D cards |

Segments: Active = status starts with "active"; Removed = status starts with "removed" (own segment, never in Active or All); All = everything except Removed. Test wells (name contains "test") are never copied.

Tabs, in order: Overview, Reports, Nearby, Products, Inventory, Safety, Notes, Volume tracking, Documents. There is no Costs tab and no AER data (the Wells page holds well info only; AER lives in its own mini app).

- Header (every tab): name, then a meta line with LSD, licence (plain text), operator, contractor and rig; then a top row of three cards with small visuals (Spud → Release with a day strip coloured by hole section, Total depth with a depth gauge that branches per leg, Formation · Field with a decorative strata column) and a satellite map tile (Leaflet + Esri World Imagery and its reference labels, loaded lazily) with a pin and each leg's lateral drawn in its leg colour.
- Overview (`src/wells/overview/`): 3D preview (opens `/wells/:id/3d`), rig card (illustration image `public/images/wells/rig-illustration.jpg`, captioned "Illustration"), depth vs day (one series per leg), hole sections and casing, well story, mud property sparklines, top products (quantities only, litres and sacks/pails apart, never prices), safety / notes / documents rings, the well's properties, then the latest mud reports. Everything comes from the well doc; a missing value shows as a dash or the card is left out, never a made-up number.
- Legs: from the volume tracking sheet (`numberOfLegs`, `hg_LegStart[i]` / `hg_LegEnd[i]`); each report is assigned to a leg by its depth. Without a tracking sheet a drop of more than 100 m in the main hole starts a new leg (its kickoff marked est.). Colours: leg 1 teal, leg 2 orange, then blue, pink, lime and onwards (`legColor` in `overview/model.ts`); surface and intermediate keep their own colours. Works for any number of legs, including single-leg wells.
- The path is approximate: there are no survey files, so `overview/model.ts` walks the daily reports' MD, inclination, azimuth and TVD (reported TVD honoured; a 0° inclination deep in a deviated hole counts as missing; a lateral report without TVD takes the nearest lateral TVD). Legs branch from the parent at their kickoff; a leg with no reports follows the parent's direction. Formation tops are not in the data, so the strata are decorative and only the target zone (from lateral TVDs) is drawn.
- Reports tab (`src/wells/reports/ReportsTab.tsx`): summary cards (report count and dates with a hole-section bar, deepest and latest depth, activity counts with their coloured icons), search, hole-section filter and newest / oldest sort, then one card per report. The whole card is the link (keyboard and screen reader friendly): coloured activity icon, number, date, section, activity and the last summary line, a depth bar against the deepest report, density, funnel viscosity, total losses and products used on that report. Products used come from the one-doc per-report inventory (`loadInventories` in `data.ts`); a well on the old layout shows a dash.
- Report data rules (`src/wells/reports/model.ts`, tested in `model.test.ts`): a value the mud man left blank shows as a dash or "Not recorded"; zeros on a report without a mud check are treated as not recorded. Tank capacity is not in the data, so the 3D tank is drawn against the surface volume the recommendation asks for when it names one, else drawn full and captioned as not to scale. Total losses are cumulative, so the page also shows the increase since the previous report. Any summary or recommendation sentence that mentions a cost, price or dollar amount is dropped. The product, pump and summary images (`public/images/wells/report-*.jpg`) are illustrations and say so.
- Wells icon: `src/auth/WellIcon.tsx` (a derrick above ground and a wellbore turning into the target zone), full colour on a dark chip in both themes; the registry name is `WellIcon` (`functions/miniApps.js`, mapped in `src/auth/miniApps.ts`) and it is also used in AER chats.
- Nearby: our 10 nearest wells (haversine on the list's lat/lon, in the browser).
- Header buttons: Refresh this well, Map.

Full detail loads on first open: if `wellsApp/main/wells/{wellId}` does not exist, the page calls `requestWellDetail`, watches `wellsApp/main/requests/{wellId}`, and reloads when the box marks it done (about a minute). The box also preloads wells in bulk (`/workspace/inventory-bot/sync/wells/wells_bulk.mjs`: newest wells first, then a daily pass over active wells and wells whose source changed), so most recent wells open instantly. Each preloaded well doc carries `lastSyncedAt` and `sourceHash`.

## Firestore

One top-level collection, `wellsApp`. Browsers read (rules: `canReadWells`) and never write. Readable paths only:

- `wellsApp/main/meta/index` — `version`, `builtAt`, `lastDailyAt`, `count`, `pages`, `counts`, `bounds` [{first, last}] per page
- `wellsApp/main/index/{000..}` — `rows` (about 800 per page, sorted by id): id, name, lsd, licence, operator, contractor, rig, status, province, field, formation, spud, released, td, lat, lon, reports, firstReport, lastReport, source
- `wellsApp/main/wells/{wellId}` — one doc per well (`layout: "onedoc-v1"`, written by the box's `wells_bulk.mjs` / `onedoc.mjs`): the well's root fields as before, plus `x.*` JSON strings that hold its reports, per-report inventory (each distinct line stored once, referenced by index), products, inventory, safety, notes, volume tracking and documents (PDF links). A rare well over ~900 KB continues in `wellsApp/main/wells/{wellId}__part2` (and `__part3`), listed in `xParts`. `src/wells/onedoc.ts` rebuilds the old per-tab docs in memory, so opening a well is one read and every tab and report page is served from it.
- Wells not migrated yet (no `layout`) still use the old subcollections `reports` (+ `reports/{id}/inventory`), `products`, `inventory`, `safety`, `notes`, `tracking`, `documents`; `data.ts` falls back to them automatically. An on-demand refresh (`requests`) writes the one-doc layout too (`detail.mjs` via `onedoc_write.mjs`, the same encoder as the bulk load): it checks the encoding round-trips losslessly, writes, reads it back, and only then removes that well's old subcollections.
- `wellsApp/main/requests/{wellId}` — `status` pending | working | done | error, written by `requestWellDetail` and the box

The old `wellsApp/main/olderWells/**` and `meta/olderWells` copy (it carried prices) is denied to browsers and no screen reads it.

## Callables

- `requestWellDetail({ wellId })` — `requireMiniApp("wells")`; checks the well is in the list (via `meta/index.bounds`), then sets `requests/{wellId}` to pending unless a request is already pending/working or finished in the last 10 minutes.

## Box side (not in this repo)

`/workspace/inventory-bot/sync/wells/` on the box, run by the existing `app_sync.mjs` scheduler (no new scheduler). The mud man mirror is only read.

- `build_index.mjs --build` (one time) / `--weekly`: the list from the mirror's daily JSON exports.
- `daily.mjs` (inside `app_sync.mjs --daily`): new wells, a refresh of active wells and wells with a report in the last 14 days (status, report counts, and the detail copy when it exists, for PDF links), the weekly export diff, then the AER feed + summary rebuild + load.
- `detail.mjs`: the on-demand copy, run by `app_sync.mjs --requests`, which now checks about every minute; it writes one-doc through `onedoc_write.mjs`.
- `aer_load.mjs` plus `/workspace/aer-wells/` (`reader_local.py`, `build.py`, `feed.py`): AER/Petrinex summaries joined by licence number. The reader is isolated so it can be swapped for BigQuery.

## Code

- Frontend: `src/wells/WellsApp.tsx`, `WellsList.tsx`, `WellView.tsx`, `ReportPage.tsx`, `chrome.tsx`, `data.ts`, `onedoc.ts`, `listState.ts`, `wells.css`; Overview and 3D in `src/wells/overview/` (`model.ts` builds legs, sections, casing and steps from the well doc and is tested in `model.test.ts`; `Overview.tsx`, `charts.tsx`, `MapTile.tsx`, `Well3D.tsx`, `Well3DPage.tsx`, `useOverview.ts`, `overview.css`); Reports tab and report page parts in `src/wells/reports/` (`model.ts` + `model.test.ts`, `ReportsTab.tsx`, `icons.tsx`, `charts.tsx`, `Report3D.tsx` (lazy three.js tanks, casing and drill string), `reports.css`).
- Functions: `functions/wells-functions.js` (`requestWellDetail`), `functions/wells.js` (helpers). `functions/scripts/product-usage.mjs` (Inventory Bot) reads `wellsApp` report history with the Admin SDK.

## Connections

AER links back here (`/wells/:id`) from chats about a well (AER reads our wells from BigQuery `wells`, not from Firestore). `wellsApp/main/aer` and `meta/aerIndex` were removed and are closed by the rules. Inventory Bot keeps its own slim copy at `inventoryBot/main/appWells`; that is not this collection.
