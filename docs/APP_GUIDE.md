# UniqEnergy app guide

Read this before you change the site. It is the map of UniqEnergy (uniqenergy.com): what the company is, how the site is put together, every mini app, and what a Builder agent is not allowed to do.

Per-app screens, collections, and files are in `docs/mini-apps/<id>.md`. The index is `AGENTS.md`. When a pull request changes a mini app, update that page. When a mini app is added, renamed, or removed, update the list in `AGENTS.md`. Update this guide when the public site, email, auth, or deploy behavior changes.

## What UniqEnergy is

UniqEnergy is a Calgary drilling fluids company: customized drilling fluid systems, specialty additives, and field support for Western Canadian wellbores. The public site is the catalogue and the contact form. The private workspace (signed-in staff and super admins) is a set of mini apps: contact inbox, Inventory Bot, Wells, 3D, User Access, profiles, and Builder.

The repo is `github.com/rambodc/uniq`. `production` is the default branch and the only permanent branch. Every change uses a short-lived branch that is deleted when its pull request merges. Production deploys come from `production`. The live site is https://uniqenergy.com. The Firebase project is `uniqenergy-de71c` (`.firebaserc`). Cloud Functions run in `us-central1`.

## How the code is split

- `src/` is the Vite/React site. Public pages live in `src/public/`. The private workspace lives under `src/auth/`, `src/contact/`, `src/inventory/`, `src/wells/`, `src/viewer3d/`, `src/users/`, `src/profile/`, and `src/builder/`.
- `functions/` is Cloud Functions (Node 22). `functions/index.js` exports every callable.
- `functions/miniApps.js` is the one registry of mini apps. The browser imports it (`src/auth/miniApps.ts` only adds icons). Add a mini app in that file, then guard its callables, add its routes, and add a noindex header in `firebase.json`. Tests fail if one of those is missing.
- `firestore.rules` deny client access except: a Wells user may read `wellsApp`; an Inventory Bot user may read the published Inventory Xpress and Product Usage counts; a super admin may read `builder`. The browser talks to Cloud Functions for everything else. `storage.rules` allow Inventory Bot ticket PDF reads and Builder uploads under `builder/{uid}/…` (signed-in, email-verified, own folder only, 20 MB). Profile photos and every other path stay closed. Builder callables still require a super admin before a file is sent on.
- There is no custom-claims map. Access is a document at `users/{Firebase Auth uid}`.

## Public site

Routes in `src/public/PublicSite.tsx`:

| Path | What it is |
| --- | --- |
| `/` | Home |
| `/about-us` | About UniqEnergy |
| `/drilling-fluid-systems` and product pages | Drilling fluid systems and specialty additives. The UniPAC pages carry search wording through `headingSuffix`, `intro`, and `detailHeading` in `products.ts`. |
| `/drilling-fluid-systems/lurex` | Lurex anti-accretion additive page: the Lurex video at the top (720p MP4 in `public/videos/`, English captions), hero with the light-green pallet, benefits, how it works, encapsulant comparison, specifications, compact FAQ and a "Speak to a representative" link to `/contact-us`. Copy lives in `src/public/lurex.ts`. It is the first product on Fluid Systems, which lists products first, followed by category links and a compact FAQ. The home page shows a Lurex featured-product block under the hero; its video opens in an overlay player. The public top navigation starts with Home. |
| `/technology` | Technology |
| `/health-safety` | Health and safety |
| `/locations` | Locations |
| `/contact-us` | Public contact form. It calls `submitContactInquiry`. |
| `/us` | US supply page. Products grouped by job in the fluid, driven by `src/public/marketPages.ts`. |
| `/lost-circulation-materials` | Lost circulation material (LCM) category page for UniSTOP, SoluBlok, and EpSealon. |
| `/drilling-fluid-lubricants` | Drilling fluid lubricant category page for Elixir and related water-based products. |

Private paths are noindex in `firebase.json` and listed in `public/robots.txt`.

## Private workspace

Sign-in is `/signin` (email and password, Firebase Auth, verified email required). After sign-in everyone lands on `/dashboard`.

The dashboard is an iPhone-style launcher: one icon and name per mini app the account may open, with no card chrome or description. Order is `functions/miniApps.js` (Profile first). The layout adapts to how many mini apps the account has (`data-count`/`data-n` on `.portal-tiles` in `portal.css`): with 1–2 the icons are centred across the page and sit around the visual centre, slightly larger (desktop 94px, 100px for one; phones 80px, 86px for one); with 3 or more they are one normal grid filled left to right, so the last row lines up under the row above in the same columns, and the grid block as a whole is centred on the page (phones: 3 columns, or 2 for 4 apps; desktop: 5 columns, with 3 apps in 3, 4 in 4, 6 in 3×2 and 8 in 4×2). On load the icons drop in, tip forward and settle with a soft bounce, staggered 55ms apart (about 0.56s each); `prefers-reduced-motion` turns this off. Each icon chip uses that entry's `accent`. Page headers keep the smaller chip via `src/auth/AppIcon.tsx`. Portal chrome: `src/auth/Shell.tsx`, theme: `src/auth/Theme.tsx` (`portal.css`); theme choice in `localStorage` under `uniqenergy-portal-theme`. Do not change brand marks or logos unless the request asks for it.

The account bar at the top of every private page links to the dashboard. Log out exists only on the Profile page.

Access:

- `super_admin` — every mini app, including User Access and Builder.
- `staff` — Profile, plus the assignable mini apps listed on their `users/{uid}` record (`contact`, `inventoryBot`, `wells`, `wellPlanner`, `viewer3d`).

`requireMiniApp(request, "<id>")` in `functions/core.js` is the check every private callable uses. It loads `users/{uid}` and allows the call only when the verified email matches the record, both names are present, the type is known, the record is not disabled, and that mini app is in `miniAppsFor(type, assigned)`. `isSuperAdmin(access)` is `access.type === "super_admin"`. Super-admin-only callables check that after `requireMiniApp` (Builder) or call `requireSuperAdmin` (User Access). Hiding a tile is not the check.

### Profile — `/profile` — everyone

Name, email, photo, and password. Photo uploads go through `setMyPhoto` / `getMyPhoto` / `removeMyPhoto`. Passwords change in the browser with Firebase Auth and never touch our functions.

### Contact form — `/contact-inbox` — assigned staff and super admins

Inbox of public website enquiries. Callables: `listContactInquiries`, `archiveContactInquiry`, `restoreContactInquiry`. Collection: `contactInquiries`.

### Inventory Bot — `/inventory-bot` — assigned staff and super admins

Warehouse tickets, rig inventory, and related tools. Document shapes and collector rules are in `docs/inventory-bot.md`. Do not change Inventory Bot routines or data unless the request is specifically about that mini app.

### Wells — `/wells` — assigned staff and super admins

Completed wells copied from the mud man app. Client read of `wellsApp` is allowed for people who can open this mini app **and have a valid photo check pass** (`wellsApp/main/photoCheck/{uid}`, server-written; see `docs/mini-apps/wells.md`, Photo check). Browsers cannot write it. Photo check is a generic per-mini-app feature (`MINI_APP_FEATURES` in `functions/miniApps.js`): a mini app that turns it on gets the gate, the pass doc in its own collection, a rule check, and `requireCheckedMiniApp` for its callables. The face detector's WASM and model are self-hosted under `/mediapipe/`; the IP area lookup uses the free anonymous tier of ipapi.is.

### User Access — `/users` — super admins only

Invite people, edit their details, and choose which assignable mini apps a staff user can open. Callables use `requireSuperAdmin`.

### Builder — `/builder` and `/builder/:conversationId` — super admins only

Purpose: a super admin describes a change. A Cursor cloud agent works in this repo and opens a pull request into `production`. The agent does not merge and does not deploy. A pull request that meets the Builder rules merges and deploys on its own (see Deploy).

Files: `src/builder/` (`BuilderApp.tsx`, `builder.css`, `RichMessage.tsx`, `rich.ts`), `functions/builder.js`, `functions/builder-functions.js`, `functions/builderHelp.js`.

One top-level collection, `builder`. The browser does not write it. Super admins may read it; Firestore rules deny every client write. Messages are a subcollection.

`builder/{id}`:

```
title, agentId, agentUrl, runId,
status: "running" | "finished" | "error",
error, prUrl, branch, awaitingSince,
askedBy, askedByUid,
ship: { phase, detail } | absent,
shipCache: { at, etags },
adminNotice: { at, by, resendId } | absent,
createdAt, updatedAt
```

`title` is the first user message of that build, trimmed and cut on a word. It is not rewritten. The list, the chat header, and the Cursor agent name all use it.

`ship.phase` is `pr`, `checks`, `merged`, `deploying`, `live`, or `failed`. `live` means every production deploy workflow that actually ran on the merge commit succeeded. A merged pull request that changed no files has detail `No changes.` The server reads the GitHub API for `rambodc/uniq`. The optional secret `BUILDER_GITHUB_TOKEN` is used when it is set (read-only). When it is missing, the call is unauthenticated and uses the public API, which works while the repo is public. A missing token does not fail the request. `GITHUB_TOKEN` and `GH_TOKEN` are the same fallback. The result is cached about 20 seconds on the document. The check named "Builder auto deploy" is ignored. Production deploy workflow files are `firebase-hosting-merge.yml`, `firebase-functions-merge.yml`, and `firebase-rules-merge.yml`.

`builder/{id}/messages/{id}`: `kind` (`user`, `assistant`, or `notice`), `text`, `runId`, `at`. A notice with `tone: live` is the one completion card for a pull request (`live-{number}`), written only after `ship.phase` is `live`. Assistant text may end with a `builder-admin-help` block or a question / ideas / preview block. The chat strips those and shows cards. A question block is plain text, never Cursor's question tool:

```
QUESTION:
<one question>
A) <choice>
B) <choice>
MULTI: yes
```

Idea chips, the build summary, and the preview use `IDEAS:`, `BUILD:` / `CONTINUE:`, and `PREVIEW:` / `APPROVE:` blocks as in the standing prompt. Continue to preview sends `Continue to preview`. Approve sends `Approved, build it`. The mini-app options are the names in `functions/miniApps.js`, in that order, plus "New mini app".

Callables, every one `requireMiniApp(request, "builder")` then `isSuperAdmin`:

- `listBuilderConversations`, `getBuilderConversation`, `watchBuilderRun`, `startBuilderConversation`, `sendBuilderMessage`, `renameBuilderConversation`
- `getBuilderArtifact` — a 15-minute Cursor URL for one file under the agent's artifacts directory. Nothing is copied into Storage.
- `notifyBuilderAdmin` — sends the admin email described below, and only when a complete help block is stored on an assistant message.

The Cursor key is the secret `CURSOR_API_KEY`. It stays on the server. A missing key returns "Builder is not configured yet." The agent is created with `POST /v1/agents` on `https://api.cursor.com` for `https://github.com/rambodc/uniq` at `production`, with `autoCreatePR: true` and model `composer-2.5` with `fast: true`. If Cursor rejects that model, the same request is sent once more with no model field, and the error Cursor returned is logged without secrets. A build whose start failed stays in the chat: the next message starts the agent. While the latest pull request is open, follow-ups use `POST /v1/agents/{id}/runs`. When that pull request is merged or closed, the next message starts a new agent from `production` on a new branch, with a short summary of the chat and the new request, and the same conversation follows that agent and its pull request. `startBuilderConversation` and `sendBuilderMessage` return as soon as that create or follow-up is queued. Those three callables set `minInstances: 1`.

The composer has a paperclip. Any file type, up to eight files, 20 MB each. The browser uploads them to Storage at `builder/{uid}/{conversation or new}/{id}-{name}`. Images of 15 MB or less also go to Cursor as base64; other files go as download URLs.

A chat still starts by asking which mini app to work on, and may also change other mini apps or app-wide parts in the same pull request. The person can answer, skip ahead, or say to build it. No code until the plan is approved, and saying to build it is that approval. Do not make a screenshot, a mockup, or a visual preview a required step. Only make a screenshot when they explicitly ask. After approval the agent opens the pull request with the auto-deploy label and line, and fixes CI. The pull request merges and deploys on its own. The agent does not say the change is live or done. The Builder posts that message after the production deploy succeeds. The branch is deleted on merge.

### Loading feedback (shared kit in `src/core/loaders.tsx` and `loaders.css`)

Every wait must show something, using one of three tools:

- **Button spinner** (`Spinner`): a small ring inside the button that was clicked, with a label such as "Saving…". The button is disabled while it works, so it cannot be double-clicked; give the one clicked the spinner, not every button on the page.
- **Skeleton** (`Skel`, `SkelCard`, `SkelRows`): grey shimmering blocks shaped like the list, card or message that is loading. Use these for lists, tabs and detail pages. `InlineLoading` is a small spinner plus a text line inside a card.
- **Branded loader** (`BrandLoader`): the UniqEnergy globe (`/brand/logo-globe-centered.png`, the globe exactly centred so the arc is concentric) inside a turning arc, with a faint outer circle. It has **no background panel or backdrop by default**: it sits transparently in the middle of the area that is loading, so the rest of the page stays usable (the Wells map, an inventory board, the 3D view). The `page` prop gives it the full page height and is used only where the whole page has to wait: the opening-workspace `LoadingScreen` (before the dashboard and every mini app), the lazy Builder and UniqGroup Logo routes, and the Wells map code. `small` is for narrow areas.
- Reduced motion: spinners slow right down, the shimmer and the arc stop.
- Do not add other loaders, popups or overlays; reuse these.

## Email

Email goes out through Resend (`functions/mailer.js`). The secret is `RESEND_API_KEY`. The only From address is `UniqEnergy Website <website@uniquem.ca>`. Inquiry mail goes to `rambodr@uniquem.ca` and `hrad@uniquem.ca`. Invites go to the new person, reply-to `rambodr@uniquem.ca`. Builder admin mail goes to `rambodr@uniquem.ca` only. Tests that send mail go to `delivered@resend.dev` and nowhere else.

## Deploy

Production deploys happen only from the `production` branch, through GitHub Actions: `Production: Firebase Hosting` (`firebase-hosting-merge.yml`), `Production: Firebase Functions` (`firebase-functions-merge.yml`), and `Production: Firebase Rules` (`firebase-rules-merge.yml`; it also merges `storage.lifecycle.json` into the bucket lifecycle, best effort). Pull requests run `PR: Firebase Hosting`, `PR: Firebase Functions`, and `PR: Firebase Rules`. Do not deploy from a local shell.

Builder pull requests are the exception that merges themselves. All of these are required: base branch `production`, this repo (not a fork), not a draft, the label `builder-auto-deploy`, and a pull-request body line that is exactly `Builder-Auto-Deploy: yes`. The diff against `production` must not be empty, and the head commit must not already be in a merged pull request. `.github/workflows/builder-auto-deploy.yml` runs when a PR checks workflow completes, and as a backup when a pull request is opened, labeled, synchronized, or marked ready. It polls the current head until the other checks finish, for up to 20 minutes. It does not merge while the Cursor agent for that pull request still has an active run. When `CURSOR_API_KEY` is available to Actions, the workflow asks Cursor. When it is not, the head commit must be at least two minutes old and unchanged on a re-check. If the guards pass it squash-merges with `GITHUB_TOKEN`, `--match-head-commit`, and `--delete-branch`, then `workflow_dispatch`s the three production workflows. A failed check leaves the pull request open and posts a short comment. Builder agents do not merge, do not push to `production`, and do not read or change secrets or IAM. They fix failing checks and then stop.

## What Builder agents cannot do

Do not do any of these, and do not ask the user to paste a secret into the chat:

- Secrets and IAM. Do not read, set, or rotate Secret Manager values (`CURSOR_API_KEY`, `RESEND_API_KEY`, `XAI_API_KEY`, WIF provider secrets). Do not change service accounts or IAM.
- DNS.
- Billing, and any external account (GitHub settings, Resend, Firebase console, Cursor).
- Merging or deploying by hand, pushing to `production`, or opening a pull request in any other repository.
- Saying a change is live, done, or on production. A `Live route: /path` line is only the page path. The app posts the completion message after the production deploy succeeds.

When you are fully blocked on one of those, or on a failure you have already tried to fix and cannot, end your reply with this block and nothing after it. All four lines are required. Do not add the block for anything you can still do yourself.

```
:::builder-admin-help
blocked: <what is blocked>
why: <why you cannot do it>
action: <the exact steps the Grok Bot admin must take>
context: <the build, the files, and the error>
:::
```

The Builder screen shows "Your main admin needs to fix this" and a "Notify admin" button only when that complete block is present. The button calls `notifyBuilderAdmin`, which emails `rambodr@uniquem.ca` with who asked (name and email), the build title, a link to `/builder/<id>`, the original request, the four fields, and the pull-request link when there is one. The send is stored as `adminNotice` on the build. The button then reads "Admin notified" and does not send again.

## Coding rules

- No legacy code. When you replace something, delete the old code in the same change.
- One top-level Firestore collection per mini app (`contactInquiries`, `inventoryBot`, `wellsApp`, `users` for the Users app and for auth, `builder`). Subcollections belong to that one collection.
- Super-admin checks live in Cloud Functions and, for Builder reads, in `firestore.rules`.
- Keep a pull request small. Open it into `production`.
- Use the existing portal theme. Form inputs use at least 16px type so phones do not auto-zoom.
- A task from Builder includes the auto-deploy line and the label, and it updates this guide when the structure changes. Any other task leaves the pull request open.
