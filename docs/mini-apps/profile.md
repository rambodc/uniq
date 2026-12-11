# Profile (`profile`)

Everyone who is signed in has Profile. Route `/profile`, guarded by `RequireMiniApp app="profile"`. Logout exists only here.

## Screens

Open it from the round avatar at the top right of every private page (`src/auth/BarAvatar.tsx`; the photo or the person silhouette). One page, `src/profile/ProfileApp.tsx`, with tabs (`?tab=`): 

- **Account** — photo upload (JPEG, PNG, WebP or HEIC up to 40 MB, so full phone photos work: `src/profile/avatar.ts` reads it on the device, honours the camera rotation and shrinks it to a 1600px working copy; HEIC opens natively in Safari and elsewhere loads the `heic-to` converter only when a HEIC file is picked. The inline cropper `PhotoCropper.tsx` (no popup: drag, pinch, mouse wheel or slider, 1× to 4×, round preview, Save and Cancel) then makes a 256px JPEG and a 96px thumbnail, and `setMyPhoto` receives only those two small files (server limits unchanged: 200 KB and 16 KB). Upload, Save and Remove show a spinner and disable the other buttons; Remove calls `removeMyPhoto`; the full photo comes from `getMyPhoto`), read-only details (a super admin changes them in User Access), and your mini apps.
- **Security** — Change password (collapsed by default; Firebase Auth `reauthenticateWithCredential` + `updatePassword`, `src/profile/password.ts`; passwords never reach Cloud Functions) and your recent sign-ins (last 10, with device and IP area, from `getMySettings`).
- **Appearance** — Light, Dark, or Match device (`useThemeChoice` in `src/auth/Theme.tsx`; Match device clears the saved choice and follows the system). Saved on this device.
- **Notifications** — "New Contact Form message" email switch, shown only to people who can open Contact Form (`setMyNotifications`). Nothing is on just because someone is a super admin.
- **Face ID** (`photocheck`, only with a photo check mini app; `src/profile/FaceIdPanel.tsx`, `getMyFaceId`) — set up or not, the reference photo and the date it was set (with the year), how often checks run, the current pass. "Set up Face ID" opens `/profile/face-id/wells` (its own page: `PhotoGate` in enroll mode runs consent and the camera now and returns to this tab). Once set up, "Request reset" (optional reason) creates one open request per mini app (`requestFaceReset`); people can't reset their own. Super admins don't have to set it up.
- **Devices** — this device. Other devices: coming soon.
- Log out at the bottom.

## Firestore

No collection of its own. The photo thumbnail and path live on the shared user record `users/{uid}`:

- `photo.thumb` — data URL of the 96px JPEG, or the field is cleared
- `photo.path` — Storage path of the full JPEG

Settings stored on the same record: `notifications.contactEmail` (boolean). Sign-ins: `users/{uid}/logins` (see `docs/mini-apps/users.md`).

`getAccess` returns `profile` (`firstName`, `lastName`, `email`, `photo` thumbnail) for the header and this page. Names and email are written only by User Access.

## Storage

`profile-photos/{uid}/avatar-{timestamp}.jpg`. Only Cloud Functions read or write it. `storage.rules` leave this path closed. `setMyPhoto` saves the new file, stores the path and thumbnail, and deletes the previous file. `removeMyPhoto` sets `photo` to null and deletes the prefix.

## Code

- Frontend: `src/profile/ProfileApp.tsx`, `src/profile/FaceIdPanel.tsx`, `src/profile/avatar.ts`, `src/profile/password.ts`, `src/profile/profile.css`. Callables from `src/core/api.ts`: `setMyPhoto`, `removeMyPhoto`, `getMyPhoto`, `getMySettings`, `setMyNotifications` (`functions/account-functions.js`; signed in, and Contact Form access for the email switch), `getMyFaceId`, `requestFaceReset` (`functions/photo-check-functions.js`).
- Functions: `functions/profile-functions.js` (`setMyPhoto`, `removeMyPhoto`, `getMyPhoto`, each `requireMiniApp(request, "profile")`), rules in `functions/profile.js` (name length, JPEG checks, `photoPrefix`).

## Connections

User Access creates the `users/{uid}` record and is the only place that changes name or email. The account bar on every private page shows the round avatar (to Profile) and the theme switch. The dashboard tile order comes from `functions/miniApps.js`.
