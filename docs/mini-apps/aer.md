# AER (`aer`)

Assigned staff and super admins (`requireMiniApp("aer")`; give it per person in User Access). Routes under `/aer`, guarded by `RequireMiniApp app="aer"`. Accent `#a45cf2`, icon `DatabaseZap`.

Staff ask questions, by typing or by voice, about public AER and Petrinex data (Alberta and Saskatchewan) and, if they also have the Wells mini app, our own mud man app well data. The site answers them itself: a Cloud Tasks function calls the xAI Grok API (secret `XAI_API_KEY`, the same key Inventory Bot uses), Grok runs read-only BigQuery queries on the datasets `uniqenergy-de71c.aer` and `uniqenergy-de71c.wells`, and the function writes the answer and any files back to Firestore and Storage. AER never reads Inventory Bot data (`inventoryBot/*`, Xpress, MIM). No prices or dollar figures.

## Screens

`src/aer/AerApp.tsx`:

| Path | Screen |
| --- | --- |
| `/aer` (`?tab=overview`) | AER Insights (`insights/InsightsPage.tsx`): hero, tab bar, then the tab. Tabs: `overview`, `licences`, `map`, `drilling`, `operators`, `formations`, `leads`, `ask`. Each tab is its own URL (`/aer?tab=…`); Back goes to the dashboard |
| `/aer?tab=ask` | Ask AI tab: the round Grok-style talk button (voice) and the chat list (`ChatList.tsx`): continue last chat, New chat, questions left today, search, archived toggle, unread dots. Each row has an Archive button (Unarchive in the archived view) that opens the shared in-app confirmation (`src/auth/ConfirmDialog.tsx`; Cancel, Escape or a click outside closes it) before calling `aerArchiveChat`; the Archive / Unarchive button inside a chat asks the same way |
| `/aer/new` | New chat (`ChatPage.tsx`); `?well=ID` starts a chat about one well (checked on the server); `?q=…` pre-fills the question (Insights links use it). Back returns to `/aer?tab=ask` |
| `/aer/:chatId` | One chat: messages, live progress steps, answer blocks (text, table, file chips, inline image previews, sources), Stop / Retry, Archive, composer with the round voice button |

Composer: up to 2,000 characters, a "Receive email when the answer is ready" checkbox that remembers the last choice (`aer/{uid}.emailPref`). Notifications in the app: a toast when another chat's answer arrives, a dot on unread chats, and a badge on the dashboard tile (`aer/{uid}.unreadCount`). When the kill switch is off (`enabled: false`) the pages say answers are paused and questions stay queued.

Voice (moved here from the dashboard, which no longer has a voice button or overlay): the round button next to Send starts a session; a talk bar slides in across the top of the chat with a live waveform, who is speaking (You / AER / looking it up), mute and End. No full-screen overlay. The browser gets a 5-minute client secret from `aerVoiceToken` and talks to xAI realtime (`grok-voice-latest`) directly. The voice model has one tool, `ask_aer`: the browser sends the question through `aerAsk` (`via: "voice"`, same limits, tools and data as typed questions), waits for the answer in Firestore, and gives the voice model the text, short table excerpts and file names to summarize aloud. What was said is logged into the same chat with `aerVoiceNote` (messages with `kind: "voice"`). Code: `src/aer/voice/` (`VoiceContext.tsx` holds the session above the routes so it survives the new-chat redirect, `TalkBar.tsx`, `session.ts`, `pcm.ts`, `summary.ts`).

## Insights tabs

Read-only summaries of public AER/Petrinex data, refreshed weekly (no live queries from the browser). Code: `src/aer/insights/` (`load.ts` reads the docs once per visit, `render.ts` builds each tab's HTML with every data string escaped, `map.ts` lazy-loads MapLibre with Esri tiles, `insights.css` is scoped under `.aeri`). Images: `public/aer/insights/` (AI-generated hero, rig and formation art). Operator logos are coloured initial badges, not company logos.

| Tab | What it shows |
| --- | --- |
| Overview | KPIs (new-well licences 8 weeks, horizontal share, spuds last 7 days, producing wells), 3D township map, hot areas, who's licensing, target formations, new leads, Ask AI card |
| New licences | weekly chart by substance, by area, operator × formation matrix, latest licences with filters (horizontal, new leads, formation) and a Map link per licence |
| Map | full MapLibre map: licence pins coloured by formation, drop pins for the last 7 days, 3D township towers (12 months), spuds, our wells; search, 8/4/2-week window, Map/Satellite/Dark, layer switches, pin card with Ask AI and Directions |
| Drilling activity | ST49 spuds per week (gap weeks hatched), latest spuds with rig, contractors, rig map |
| Operators | operator cards with Customer / Past customer / New lead tags and filters |
| Formations | depth cross-section (projected TD is measured depth), depth trend, monthly licences by formation |
| Leads | operators licensing now that are not in our wells history; our customers' new licences |
| Ask AI | see the table above |

Customer tags, leads and the "our wells" layer come from `wells.wells` (operator name match only, so approximate). They are in a separate doc that needs the Wells mini app too; without it those parts say so. Insights never read Inventory Bot data and show no prices.

Firestore: `aer/_insights/summaries/{meta, core, points, towers, drilling, customers}`, each `{ v, builtAt, asof, json }` where `json` is the summary as one JSON string (under 200 KB each). Rules: readable with `canUseAer()`; `customers` also needs `canReadWells()`; no browser writes.

Precompute (box script, not in this repo): `node /workspace/inventory-bot/sync/aer/insights.mjs` (about 35 s; `--dry` writes only `out/insights.json`; `--asof YYYY-MM-DD` pins the date). BigQuery via the `bq` CLI (`aer.*` and `wells.wells`), Firestore via application default credentials. Run weekly. Dev screenshots: copy `out/insights.json` to `public/aer-insights-preview.json` (do not commit) and open `preview.html#/aer`.

## Limits

100 questions per person per day (Mountain time), 150 per day for everyone, 2 in flight per person, 2,000 characters per question, answer files kept 90 days. Overridable in `aer/_system/config/settings` (`enabled`, `dailyLimitPerUser`, `globalDailyLimit`, `maxInFlightPerUser`, `model` — default `grok-4.3`).

Per answer (`ANSWER_LIMITS` in `functions/aer-answer.js`): at most 10 Grok rounds and 4 queries per round, 3 GB scanned per query (dry run first, then `maximumBytesBilled`), 20 GB per answer, 200 rows back to Grok per query, 500 rows per table, at most 8 files (5 existing report PDFs), 4 designed documents and 4 maps, CSV/Excel up to 20,000 rows / 20 MB, maps up to 300 points and 90 OSM tiles, document HTML up to 6 MB, 2,000 data rows per document dataset, 2 design reviews, charts up to 2,000 rows, 8 minutes in all.

## Firestore

One collection, `aer`. A person reads only `aer/{their uid}/**` (rules: `canUseAer`); `aer/_system` is closed; browsers never write.

- `aer/{uid}` — lastChatId, lastOpenedAt, unreadCount, day, dayCount, emailPref, createdAt
- `aer/{uid}/chats/{chatId}` — title, createdAt, updatedAt, lastPreview, lastStatus (working | ready | refused | failed | idle), unread, messageCount, archived, context (null or {type:"well", wellId, name, lsd, licence})
- `aer/{uid}/chats/{chatId}/messages/{msgId}` — ids sort by time. User: role, text, createdAt, emailOnDone. Assistant: role, replyTo, status (queued | working | done | refused | failed | cancelled), steps [{at, label, state}], blocks [text | table | file | image | sources]; kind "voice" for spoken turns (user text, or assistant with one text block); via "voice" on questions asked by voice, refusal, createdAt, startedAt, doneAt, errorCode, error (short text shown on a failed answer)
- `aer/_system/jobs/{jobId}` (jobId = assistant msgId) — uid, chatId, messageId, replyTo, nonce, allowedSources, context, status, open, attempts, emailOnDone, email, firstName, createdAt, startedAt, lastTriedAt, emailedAt, model, errorCode, error, stats {seconds, queries, gbScanned}
- `aer/_system/usage/{YYYY-MM-DD}` — count
- `aer/_system/config/settings` — optional overrides above

## Storage

`aer/{uid}/{chatId}/{msgId}/{file}` — answer files (CSV, XLSX, PDF, PNG maps and charts, copies of existing well report PDFs/photos), written by `aerAnswerJob`; readable only by that person (storage rules `canUseAer`). `aerFilesCleanup` (daily 03:15 Mountain) deletes files older than 90 days and marks their blocks `expired`.

## Callables and endpoint

All callables check `requireMiniApp("aer")` first.

- `aerStatus()` — paused, limits, today's usage, emailPref, unreadCount. Also the lazy sweep for that person (no scheduled function): fails their jobs still queued after 5 minutes (the task never started; `errorCode: not_started`) and work stuck for 15 minutes (`timeout`).
- `aerAsk({ chatId?, text, context?, emailOnDone, via? })` — validates, enforces limits in a transaction, creates the chat/messages/job, then enqueues `aerAnswerJob` unless paused. If the enqueue fails the answer is marked failed so it can be retried.
- `aerCancel({ messageId })`, `aerRetry({ messageId })` (new nonce, enqueues the task again), `aerMarkRead({ chatId })`, `aerArchiveChat({ chatId, archived })`.
- `aerAnswerJob` (Cloud Tasks, `{ jobId, nonce }`, one attempt, 10-minute timeout) — claims the job (queued → working), runs `runAnswer` from `functions/aer-answer.js`, writes progress steps, then done / refused / failed with the same fields the pages read, and sends the one "answer ready" email if ticked (Resend, link only, never the answer; idempotency key per job). A stopped or retried job (nonce changed or closed) is never overwritten.
- `aerVoiceToken()` — mints the short-lived xAI realtime client secret (the API key never leaves the function).
- `aerVoiceNote({ chatId?, items: [{ role, text }] })` — logs spoken turns into the chat (creates a "Voice: …" chat when there is none; pricing text is replaced).
- `aerWellIndexSync` (daily 04:30 Mountain) — copies the Wells index `wellsApp/main/index` (every app well and its status) into BigQuery `wells.well_index` and refreshes the view `wells.v_well_links` (`functions/aer-index.js`).
- `aerFilesCleanup` (daily) — see Storage.

Answering (`functions/aer-answer.js`): Grok gets the table and column list (`functions/aer-schema.js`: `AER_TABLES` and `WELLS_TABLES`, regenerate when tables change) and two tools. `run_sql` takes one GoogleSQL SELECT with named parameters; the text check rejects anything but one SELECT/WITH statement, the dry run must report a SELECT that references only the allowed datasets (`aer`, plus `wells` only when the job's `allowedSources` has `wells`, i.e. the person has the Wells mini app; views are checked by their underlying tables) and stays under the bytes cap, and the real run sets `maximumBytesBilled`. Link columns (`pdf_url` and anything named url/link/token) and any URL inside a value come back as `[hidden]`, so report links and their tokens never reach Grok or a file. `final_answer` returns text, tables, sources and `files`: `csv`, `xlsx` (sheets), `chart` (line/bar PNG), `map` (PNG of the target and neighbours drawn from coordinates in the tables, with labels, distance rings, a scale bar and north arrow; `≈` marks approximate locations), `pdf` (the answer text, tables and this answer's charts/maps), and `report_pdf` (an existing well document from `wells.documents`: the function looks up the link itself, fetches it only from the Wells app's storage bucket, max 20 MB, and copies it into our Storage). Every file's SELECT runs through the same guards; blocks with dollar figures or money columns are sent back to Grok to fix. Files are built in `functions/aer-files.js` (resvg for PNG with bundled DejaVu fonts, exceljs, pdfkit).

## Designed documents and maps (Dec 8, 2026)

Grok has full design control; security is the only limit.

- `create_document` (in `functions/aer-answer.js`): Grok writes one complete HTML/CSS document (any layout, fonts, colours, covers, page CSS). It is rendered to PDF, PNG or JPG (and/or saved as HTML, downloaded as an attachment) by `aerRender`. Logos are named assets, `<img src="asset://uniqenergy-logo">` (also `uniqenergy-logo-white`, `uniqenergy-mark`, `uniquem-logo-white`, `kemko-logo-white`, `alchem-logo-white`; files in `functions/assets/brand/`, list in `functions/aer-assets.js`). Maps and images made earlier in the answer are `aer-file://NAME.png`. `data: [{name, sql}]` puts real query rows in `window.AER_DATA` for scripts. Text with dollar figures (in the HTML or in the rendered page text) is sent back to Grok. After each PDF the renderer returns JPEG previews of the first 4 pages (pdf.js) and an ink measure per page; Grok reviews them (style, full-page cover, cramped tables, blank pages, readability) and may re-render under the same name, which replaces the earlier files (at most 2 reviews per answer).
- `render_map` (`functions/aer-maps.js`): wells on real OpenStreetMap tiles, composed server-side in SVG and rasterised with resvg. Grok styles layers, shapes, labels, basemap filter (standard, grayscale, muted, dark), title bar, rings, lines, legend; the scale bar and "© OpenStreetMap contributors" are always drawn. Layers must SELECT lat/lon from a table (no typed-in coordinates). Grok's zoom is kept within two levels of the tightest fit. OSM tile policy: `tile.openstreetmap.org` only, User-Agent `UniqEnergyAER/1.0 (+https://uniqenergy.com; well maps for UniqEnergy staff)`, at most 90 tiles per map and 2 requests at a time, cached in Storage `aer-cache/osm/{z}/{x}/{y}.png` (honours max-age/Expires, 7 days default, revalidates with If-None-Match/If-Modified-Since) plus an in-memory cache.
- Excel sheets take Grok's `style` (title row, header colours, fonts, widths, zebra rows, number formats without currency, tab colour).
- The old fixed pdfkit PDF and the old `map` file kind are only a fallback when Grok asked for a PDF and none was made.
- `v_licence_locations_approx` (BigQuery view in `aer`) gives approximate locations for new ST1 licences from their DLS uwi_key, so new licences can be mapped.

### Renderer sandbox (`render/`, function `aerRender`)

A separate Firebase functions codebase (`render`, `firebase.json` lists both). `aerRender` is a private HTTPS function (`invoker: private`, 2 GiB, 2 CPU, 120 s, concurrency 1, max 4 instances) running as `aer-render@uniqenergy-de71c.iam.gserviceaccount.com`, which has no roles, and no secrets are bound. `aerAnswerJob` calls it with an ID token from its own service account. Headless Chromium (`@sparticuz/chromium` + `puppeteer-core`) with the package's unsafe flags removed (no `--disable-web-security`, site isolation on); DNS resolves only `fonts.googleapis.com`, `fonts.gstatic.com`, `cdn.jsdelivr.net`, `unpkg.com`, `cdnjs.cloudflare.com`; every request is intercepted and only GETs over https to those hosts, data: and blob: pass (no metadata server, no IPs, no OSM tiles, no Firestore); a CSP blocks connect/worker/frame; 75 s hard kill, size, page and pixel caps; `window.AER_READY = false/true` lets scripts finish drawing. Tests: `render/test/render.test.js` (real Chromium: blocked metadata/IP/host/WebSocket/worker, stuck script killed, previews).

## BigQuery data

- `aer` (public, Toronto): AER ST1/ST37/ST49 and the Petrinex Alberta tables (daily refresh on the box), plus Petrinex Saskatchewan `petrinex_sk_well_infrastructure`, `petrinex_sk_volumetrics` (2024-01 on) and views `v_sk_well_production_monthly` and `v_well_locations_approx` (AB + SK lat/lon from the legal land description, about 0.1–0.5 km). The SK tables and views are loaded by `/workspace/aer-bq-sk/load_sk.py` on the box and are not refreshed daily yet.
- `wells` (our app data, quantities only): `wells`, `reports`, `report_inventory`, `products`, `notes`, `safety`, `documents` hold only the wells loaded so far; `well_index` has every app well and `v_well_links` adds `uwi_key` and `details_loaded`. Never match an SK well to Alberta tables by licence number (numbers repeat across provinces); match on `uwi_key`.

Files and tables (Dec 8 fix): Grok sometimes answered in plain text and wrote the table as comma lines inside the text, saying "the PDF is ready" without putting a file in `files`. Now: comma or pipe (markdown) tables inside the text are turned into real table blocks; if the question asks for a PDF/Excel/CSV and `final_answer` has no such file, it is sent back (up to twice) to add it; if still missing, the server builds the requested PDF/Excel/CSV itself from the answer's table or the last query's rows (stored in our Storage like every other file); if no file exists, sentences claiming a file is attached are removed and the answer says the file could not be made. A PDF with no table gets the last query's rows. Grok also sometimes writes its `final_answer` as XML inside the message text (`<final_answer><text>…</text><files>…</files></final_answer>`); that is parsed as a tool call (`xmlToolCalls`). Voice: `ask_aer` always says whether files were added ("No file was added to the chat…" when none), and the voice instructions say to claim a file only when that result lists it.

## Old bot path (retired Dec 8, 2026)

Before Dec 2026 a separate AER Grok Bot answered through a routine webhook (secrets `AER_WEBHOOK_URL` / `AER_WEBHOOK_KEY`) using `/workspace/aer-bot/aer_job.py` on the box. After Rambod confirmed the direct Grok path works, the old pieces were removed: the `aerJobEvent` HTTPS endpoint and the job-nonce helper `sameSecret` from the code, the `AER_WEBHOOK_URL` / `AER_WEBHOOK_KEY` secrets from Secret Manager, and the box file `/home/box/aer-bot-secrets/webhook.env`. Rambod is deleting the AER bot routine himself.

## Code

- Frontend: `src/aer/AerApp.tsx`, `ChatList.tsx`, `ChatPage.tsx`, `Toast.tsx`, `hooks.ts`, `data.ts`, `aer.css`, `src/aer/voice/*`; the tile badge in `src/auth/Dashboard.tsx`.
- Functions: `functions/aer-functions.js`, `functions/aer.js` (helpers), `functions/aer-answer.js` (Grok loop, SQL guards, blocks, files), `functions/aer-files.js` (charts, Excel, fallback PDF and map), `functions/aer-maps.js` (OSM maps, tile cache), `functions/aer-assets.js` (logo assets), `functions/aer-render-client.js` (calls `aerRender`), `render/` (the renderer codebase), `functions/aer-index.js` (well index sync), `functions/aer-schema.js`, `mintVoiceToken` in `functions/voice-functions.js`, `buildAerReadyEmail` / `sendAerReadyEmail` in `functions/mailer.js`. Tests: `functions/test/aer.test.js`, `functions/test/aer-design.test.js`, `render/test/render.test.js`, `functions/test/aer-answer.test.js`, `functions/test/aer-files.test.js`, `functions/test/voice.test.js`, `src/aer/voice/pcm.test.ts`.

## Connections

Reads the Wells app's data through BigQuery `wells` (only for people who also have Wells). The Wells page does not link here. `/aer/new?well=ID` still works for old links (the server checks the person can open Wells and the well exists). AER reads no Inventory Bot data.
