# Well Planner (`wellPlanner`)

Assigned staff and super admins. Drilling fluid programs for new AER licences, built from UniqEnergy's own mud system templates and Template 1 (the Standard Mud Program from the Lycos HZ Altario 11-12-34-1 build). Everyone signed in sees the same data (nothing is per person). Prices show only for people whose Show pricing switch (User Access) is on; the callables strip prices for everyone else.

## Screens

All pages use `PageShell` (same top bar, logo and Back below the logo). Back goes one step back in the app's history (so filters, tab and scroll come back), else to the parent page.

| Path | Screen |
| --- | --- |
| `/well-planner` | Home: licence list (search `?q=`, tabs All / New / Draft / Ready `?tab=`, rows grouped by issue date with name, operator and status only) next to a satellite map (MapLibre, Esri). The list shows only licences inside the map view. The map opens around UniqEnergy wells (the middle 80% of their locations) and remembers its camera and the list scroll in `sessionStorage`. One Settings button in the header. Phones: the map sits above the list. |
| `/well-planner/licence/:licence` | Licence page: Template 1, AER essentials (more behind "More licence details"), satellite map with a 5 km ring, nearby UniqEnergy wells (rows open the well in Wells when the person has Wells) and "What the N closest ran" behind an expand. |
| `/well-planner/settings?tab=mud, templates, review, map` | Settings, its own page with tabs: Mud System Templates, Templates, Review & approvals, Map & licences (licences shown: 30 / 45 / 60 / 90 days). |
| `/well-planner/settings/mud/:id`, `/well-planner/settings/mud/new` | One mud system template: products with units, uses, quantities per interval and (Show pricing only) $/unit and per-well totals. Edit inline on desktop (phones show "Open on desktop to edit or build mud systems"). After a price change, if open drafts use the system, an inline row offers "Also update open drafts (N)" or "Future drafts only". Delete has an inline confirm. |
| `/well-planner/settings/templates/:id` | Template 1: its 12 pages and the fields on each (expand a row). |

No modals, overlays, drawers or browser alerts. Loaders are the shared `BrandLoader`.

### Program review (`/well-planner/p/:licence?page=N`)
- Start draft on the licence page creates `programs/{licence}` (status Draft, Rev 0).
- Step 1 (page=0) is the mud system: pick one from the templates, or "Ask Grok to propose" (Grok reads the licence, nearby UniqEnergy wells and the templates and gives a reason). Staff answer Yes or No; No goes back to the pick list and marks the system "Said No". Switch picks another system and needs a new Yes; a switch reopens pages 1 and 6-11 and resets page 6 and 9 proposals. Compare shows product quantities per well side by side (cost only with Show pricing).
- Pages 1-12 (Template 1): on first open Grok writes proposals for every field on the page. Each one is Accept, Edit or Reject; "Approve and next" stays off until none are pending. "Redo proposals" asks again. "Edit page" changes any field directly (reopens the page). The page preview is the real report page (`functions/wellplanner-report.js`) with pending proposals outlined and numbered.
- Ask Grok (side panel) answers questions and turns requested changes into proposals on any page (those pages reopen).
- Page 9 has Program prices for Show pricing users: a program price overrides the template price for this program only (Reset goes back).
- Any edit to a Ready program puts it back to Draft as the next revision.
- Phones show a summary and "Open on desktop to finish the review".

### Program editor (v9, Dec 15, 2026)
- The program is edited on the page itself: the real report pages (pure white Letter pages from `functions/wellplanner-report.js`, rendered with `editable: true`) sit stacked in the middle, each in a same-origin iframe with scripts off; the editor attaches its listeners from the parent (`src/wellplanner/Editor.tsx`, styles in `editor.css` with the `wpe-` prefix).
- Click any text to type in place (small toolbar with Save and Cancel; Enter saves, Escape cancels). Table cells are typed in place too; lists, objects and other rows open the one small popover beside the item. Numbered dots mark pending suggestions; a dot opens the popover with Accept, Edit and Reject. No other overlays or modals.
- Page full: when content runs past the page body the page gets a red bottom edge and a "Page full" note under the page; Save and Add block are off on a full page.
- Left: Mud system (Compare / Switch), the page list (drag to reorder; Add page: Text, Table, Key-value or Blank; remove hides a template page or deletes a custom page; Removed pages lists hidden ones with Restore) and Ask ("e.g. Set days on well to 14"). Ask writes its changes into the pages as numbered suggestions and jumps to the first one.
- Right: a narrow review column (collapsible) with the current page's suggestions, Write suggestions, Accept all on this page and Approve and next.
- The `page` URL param is replaced (never pushed) as pages scroll or are picked, and the canvas scroll position is kept in sessionStorage, so Back returns exactly where he was.
- Phones show the summary, "Open on desktop to edit the pages and finish the review" and the pages read-only.

### Ready, PDF and history
- When the mud system and all 12 pages are approved (no pending proposals), Mark Ready saves a full revision copy to Storage (`wellPlanner/{licence}/rev-N.json`) and sets the status to Ready.
- Ready shows Export PDF and Make changes. Export PDF renders the 12 Template 1 pages through aerRender (Letter, real UniqEnergy logo, images inlined) with the licence facts read live at that moment; the PDF is stored at `wellPlanner/{licence}/rev-N.pdf` (with prices, for Show pricing users) or `rev-N-noprices.pdf` (without) and opened with a download-token link. Licence facts live only inside the PDF.
- Make changes (or any edit) puts it back to Draft as Rev N+1; Rev N stays in History.
- History (`/well-planner/p/:licence/history`): Ready revisions with their PDFs and Restore (brings that revision's pages back as a new Draft revision), plus the change log with dates and times.

### Navigation and layout (Dec 15, 2026)
- Back goes to the parent page: licence to home, program to licence, history to program, Settings to home, a mud system or template to its Settings tab. Tabs, filters and review page steps replace the history entry, so Back never steps through them. Returning home keeps the tab, search and list scroll.
- The home list always shows every Draft and Ready program. The map area only narrows New licences, so every device shows the same drafts.
- Links to wells open in a new tab. Pages use the full window width. Loaders are the small globe spinner.

### Home and licence page (v7, Dec 15, 2026)
- Desktop home is a full-width map with the licence list in a column over its left side. The map shows new licences (status colours), UniqEnergy wells and about 100 AER wells spudded in the last 120 days (`wpHome.spuds`, BigQuery aer.aer_st49_spuds + aer.aer_st37_surface_hole). Licences placed from their survey location only carry a small "approx." tag (map and list).
- Selecting a licence (map dot or list row; stored as `?sel=` so Back returns to it) zooms to it and the column shows what is around it. Loaded only now: `wpLicence` (facts, nearest UniqEnergy wells, count within 5 km) and `wpAround` (nearest 80 AER wells, formations). The panel shows counts, target, what nearby wells ran, formations down to the target, the closest UniqEnergy wells (new tab), Open licence and Start draft.
- Formations table (`Formations.tsx`) shows two columns: the nearest well's own AGS picks (ags.gfa_v4_picks, nearest well within 10 km with at least 8 picks) and the 5 km average, clearly labelled.
- The licence page is full width: the well and formations, a map with the 5 km ring, UniqEnergy and AER wells, and what nearby wells ran with a UniqEnergy / AER table.
- Phones: the list only (no map). Tapping a licence opens an inline "needs a desktop" note and goes no further.

## Data

One collection, `wellPlanner`:

- `wellPlanner/main` — settings: `licenceDays` (30/45/60/90, default 45); `removedMudSystems` (id, name, when, who) for deleted templates.
- `wellPlanner/main/mudSystems/{id}` — `{ name, type, description, example, order, intervals: [{ id, name }], products: [{ name, unit, use, qty: { [intervalId]: number }, price }], version, createdAt/By, updatedAt/By, changeLog }`. Entered by staff (not from Xpress, MIM or Inventory). The change log is stored but not shown.
- `wellPlanner/main/templates/{id}` — `t1`: name, title, version, pages (n, key, title, field ids), `sample` (the Lycos program's written content, for style).
- `wellPlanner/main/programs/{licence}` — one doc per licence. `layout` (added Dec 15, 2026) holds the page order: `{ order: [page keys], hidden: [template page keys], custom: { [id]: { title, blocks: [{ id, kind: text|table|kv, title, text | cols + rows [{cells}] | items [{k, v}] }] } } }`; template pages are "1"-"12", custom page ids start with "c". Programs without `layout` use the Template 1 order. Never copies AER licence data, UniqEnergy well data, mud reports or inventory; those are read live by id.

Read live, never written: AER licences (BigQuery `aer.aer_st1_licences` + `aer.aer_licence_list` coordinates), UniqEnergy wells (`wellsApp/main/index`), what nearby wells used (BigQuery `wells.products`, quantities only).

The browser never reads `wellPlanner` directly; firestore.rules deny it (catch-all).

### Seeded examples (Dec 15, 2026)

Five mud system templates marked Example: Floc water → Polymer (the 19 products and per-well quantities of Template 1's 6 offsets), Polymer (all hole), Gel-chem (bentonite), KCl polymer and Invert (oil-based) (median quantities per well of the UniqEnergy wells whose products show that system, BigQuery `wells.products`). Example prices are the median price per product across 290 recent priced UniqEnergy well docs (Template 1's example price where a product had none). Template 1 is seeded as `t1`.

## Callables (`functions/wellplanner-functions.js`, all `requireMiniApp(request, "wellPlanner")`)

- `wpHome` — licences of the window, program statuses, UniqEnergy well points.
- `wpLicence({ licence })` — AER facts, nearby UniqEnergy wells (5 km) with what they ran, the program summary, templates.
- `wpMudSystems`, `wpMudSystem({ id })`, `wpSaveMudSystem({ id?, mudSystem })`, `wpDeleteMudSystem({ id })`, `wpApplyPriceChange({ id, mode })` (mode `open` or `future`).
- `wpTemplates`, `wpSettings`, `wpSaveSettings({ licenceDays })`.

Shared helpers (browser and functions): `functions/wellplanner.js` (Template 1 fields, value checks, mud system maths, distances, names, dates with the year).

### Program callables (`functions/wellplanner-program.js`)
- `wpProgram({licence})` returns the program (prices only with Show pricing), live licence facts, nearby UniqEnergy wells, AGS formation tops within 5 km, mud systems and Esri image URLs.
- `wpProgramAct({licence, action})`: `start`, `pickMud {id, reason}`, `answerMud {answer: yes|no}`, `cancelSwitch`, `resolve {id, decision, value}`, `approvePage {page}` (a page key: template number or custom id), `acceptPage {page}` (accept every pending suggestion on a template page), `setLayout {layout, note}` (order, hidden and custom pages; changed custom pages reopen), `editValue {field, value}`, `setPrice {key, price|null}`. All in transactions; every change adds a change log entry (capped at 400).
- `wpGrok({licence, action})` (xAI grok-4.3, secret XAI_API_KEY, JSON mode): `proposeMud`, `preparePage {page, again}`, `chat {text, page}`. The prompt keeps values customer-ready: no mention of Grok, AI or sources, "UniqEnergy wells", approx signs on estimates, no invented prices or warehouses. Values are validated with `cleanValue` before they are stored as proposals.

### Ready callables (`functions/wellplanner-ready.js`)
- `wpMarkReady`, `wpMakeChanges`, `wpExportPdf {licence, fresh?}` returning `{url, rev}`, `wpHistory` and `wpRestore {licence, rev}`.

### Area callable (`functions/wellplanner-area.js`)
- `wpAround({licence})` returns `{aer: [...80 nearest AER wells], formations: {well, avg}}`. Read live, never stored.

## Code

- `src/wellplanner/WellPlannerApp.tsx` (routes), `Home.tsx`, `LicencePage.tsx`, `MiniMap.tsx`, `Settings.tsx`, `MudSystemPage.tsx`, `TemplatePage.tsx`, `api.ts`, `ui.tsx`, `map.ts`, `wellplanner.css`.
