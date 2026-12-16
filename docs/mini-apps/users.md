# User Access (`users`)

Super admins only. Route `/users`. Staff never see the tile, and the callables use `requireSuperAdmin`, not a staff assignment.

## Screens

Routes live under `/users/*` (nested `Routes` in `src/users/UsersApp.tsx`, which loads the user list and the Face ID requests once and shares them). Every page has top tabs (`src/users/UsersTabs.tsx`): Users, Disabled accounts, Access log, Requests (with counts).

- `/users` — active people (`src/users/UserRows.tsx`). Each row is only the round photo (or the person silhouette, `src/auth/Avatar.tsx`), name, email and type; the whole row opens the person's page. Search covers name, email, type and mini app names. "Invite user" opens `/users/new`.
- `/users/disabled` — disabled accounts, same rows. Disabled people never show on the main list.
- `/users/access-log` — the company access log (`src/users/CompanyLog.tsx`, `ActivityList.tsx`): every sign-in and photo check, newest first, grouped by day (dates with the year, America/Edmonton), 25 at a time with Load more (`listActivityLog`). Filter chips (Everything, Sign-ins, Photo checks, Face issues) and search act on the lines loaded so far. Photo-check lines open `/users/access-log/:app/:id` (`AccessLog.tsx` `AccessLogEntry`: photo, map, device, consent date; `getAccessEntry`).
- `/users/requests` — Face ID reset requests (`src/users/Requests.tsx`, `listFaceRequests`). Approve asks inline, then `approveFaceRequest` resets the reference face (same as Reset) and records who approved and when. Earlier requests are listed below.
- `/users/:uid` with tabs Overview, Access (`/access`), Face ID (`/face`), Access log (`/log`) — one person (`src/users/UserPage.tsx`, loaded with `getUser`). Overview: last login, total logins (counted from Dec 11, 2026), last device, created date, type, mini apps, photo check, recent activity. Access: the compact mini app list (`AppAccessList.tsx`): colour icon, name and a switch per assignable mini app; switching an app on opens its options right under the row. Only real options from `MINI_APP_FEATURES` show (today: Wells "How often should photo check run?" Every time / Every 15 min / Once a day (default) / Never); other apps say "No extra options". Save calls `updateUser` and `setPhotoCheckFrequency`. Face ID: a pending request banner with Approve, and the reference face per mini app with View full photo and Reset (`FaceReference.tsx`). Access log: that person's lines, 25 at a time. Header actions: Edit, Send/Resend invite, Disable/Enable (not on yourself).
- `/users/new` and `/users/:uid/edit` — the form (`src/users/UserForm.tsx`): Name, Sign-in (email), Access (Staff or Super admin, then the same `AppAccessList`). New users get any non-default photo check frequency right after `createUser`. Cancel with unsaved changes asks to discard.
- Send invite and Disable open the in-app confirmation (`src/auth/ConfirmDialog.tsx`; a click outside or Escape cancels, a bottom sheet on phones). Approve and Reset confirm inline. No `window.confirm` or `alert`. Results show as toasts (`src/users/Toasts.tsx`).
- Super admins store an empty `miniApps` array because they receive every app. You cannot disable yourself. At least one active super admin must remain.

Pure helpers (search, invite badge, validation) are in `src/users/userHelpers.ts` and date helpers in `src/users/activity.ts`, tested in `src/users/users.test.tsx`. Styles are in `src/users/users.css`.

## Firestore

`users/{Firebase Auth uid}` is the access record for the whole portal (Profile shares it). The browser cannot read or write it. Fields set from this app:

- `email`, `firstName`, `lastName`
- `type` (`super_admin` or `staff`)
- `miniApps` — staff only, and only ids from `ASSIGNABLE_MINI_APP_IDS` (`contact`, `inventoryBot`, `wells`, `aer`, `wellPlanner`, `viewer3d`). `profile` is `everyone` and is not stored. `users` and `builder` are super-admin-only and cannot be assigned.
- `disabled` (boolean)
- `photo` — not edited here (`null` on create; Profile owns it)
- `invite` — `null`, or `{ status, at, by, resendId, error, checkedAt }`. `status` is `sent`, `delivered`, `delayed`, `bounced`, `complained`, or `failed`.
- `createdAt`, `createdBy`, `updatedAt`, `updatedBy`

- `loginCount`, `lastLoginAt` — written by `recordSignIn` (below)
- `notifications.contactEmail` — the person's own "New Contact Form message" email choice (Profile → Notifications)

`users/{uid}/logins/{logId}` — one row per fresh sign-in (`at`, `uid`, `email`, `name`, `device`, `ip`, `ipArea`), written by `recordSignIn` (called once by the sign-in page after access is confirmed; repeats within a minute count once). Read by `getMySettings` (own last 10) and `listActivityLog` (collection group `logins`, ordered by `at`; index in `firestore.indexes.json`). Closed to browsers.

`userView` also returns Firebase Auth `lastSignInAt`, `loginCount` and `lastLoginAt`. Passwords are never stored or returned. Create sets a random password and `emailVerified: true`, then emails a one-time Firebase reset link to `https://uniqenergy.com/signin`.

## Storage

None of its own. Thumbnails on the list come from `users/{uid}.photo.thumb`. Photo check photos live under `photoCheck/` (see `docs/mini-apps/wells.md`, Photo check).

## Code

- Frontend: `src/users/UsersApp.tsx` (routes, shared list and requests, toasts), `UsersTabs.tsx`, `UserRows.tsx`, `UserPage.tsx`, `UserForm.tsx`, `AppAccessList.tsx`, `FaceReference.tsx`, `CompanyLog.tsx`, `ActivityList.tsx`, `useActivityLog.ts`, `activity.ts`, `Requests.tsx`, `AccessLog.tsx`, `Toasts.tsx`, `userHelpers.ts`, `users.css`.
- Callables (`src/core/api.ts`): `listUsers`, `getUser`, `createUser`, `updateUser`, `setUserDisabled`, `sendUserInvite` (`functions/users-functions.js`, `functions/account-functions.js`); `listActivityLog` (`functions/account-functions.js`); `setPhotoCheckFrequency`, `getAccessEntry`, `getPhotoCheckFace`, `resetPhotoCheckFace`, `listFaceRequests`, `approveFaceRequest` (`functions/photo-check-functions.js`). All `requireSuperAdmin`.
- Functions helpers: `functions/users.js` (validation, `userView`), `functions/activity.js` (device from headers, cursors, merging sign-ins and photo checks). Invites: `functions/invite.js`, `functions/mailer.js` (`sendInviteEmail`).

## Connections

`requireMiniApp` in `functions/core.js` loads `users/{uid}` and allows a callable only when the verified email matches, both names are present, the type is known, the record is not disabled, and the mini app is in `miniAppsFor(type, assigned)`. `getAccess` is what the dashboard and route guards use. Profile reads the same record for the photo and the displayed name.
