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

## Data

One collection, `wellPlanner`:

- `wellPlanner/main` — settings: `licenceDays` (30/45/60/90, default 45); `removedMudSystems` (id, name, when, who) for deleted templates.
- `wellPlanner/main/mudSystems/{id}` — `{ name, type, description, example, order, intervals: [{ id, name }], products: [{ name, unit, use, qty: { [intervalId]: number }, price }], version, createdAt/By, updatedAt/By, changeLog }`. Entered by staff (not from Xpress, MIM or Inventory). The change log is stored but not shown.
- `wellPlanner/main/templates/{id}` — `t1`: name, title, version, pages (n, key, title, field ids), `sample` (the Lycos program's written content, for style).
- `wellPlanner/main/programs/{licence}` — one doc per licence. Never copies AER licence data, UniqEnergy well data, mud reports or inventory; those are read live by id.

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

## Code

- `src/wellplanner/WellPlannerApp.tsx` (routes), `Home.tsx`, `LicencePage.tsx`, `MiniMap.tsx`, `Settings.tsx`, `MudSystemPage.tsx`, `TemplatePage.tsx`, `api.ts`, `ui.tsx`, `map.ts`, `wellplanner.css`.
