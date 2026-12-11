# Contact Form (`contact`)

Assigned staff and super admins. Routes `/contact-inbox` and `/contact-inbox/:inquiryId`.

## Screens

- Inbox (`src/contact/ContactInbox.tsx`): Active and Archived, search (`?archived=1`, `?q=`), newest first, 5 at a time with "Load 5 more". Each row shows a mail icon and links to the message. Pages already loaded are kept while you open a message and come Back (`src/contact/inbox.ts`; cleared on archive/restore).
- Message (`src/contact/ContactDetail.tsx`, loaded alone with `getContactInquiry`): type, optional product name, name, email, company, phone, message, and any stored `legacy` fields. Archive and restore.

The public form is not this mini app. It is `/contact-us` in `src/public/PublicSite.tsx` and calls `submitContactInquiry` with no sign-in.

## Firestore

One collection, `contactInquiries/{id}`. The browser cannot read or write it.

Written by `validateInquiry` in `functions/contact.js`:

- `schemaVersion` (1), `inquiryType` (`operations`, `product`, `general`, `careers`)
- `name`, `message`, `archived` (false on create), `createdAt`
- `email` and/or `phone` (at least one), optional `productName`, `company`

`publicInquiry` also returns a `legacy` object when one is already stored. Archive and restore update only `archived`. `listContactInquiries({ archived, cursor })` is server-paged: `where archived ==`, `orderBy createdAt desc`, 5 per page, `startAfter` the cursor doc (composite index `archived` + `createdAt desc` in `firestore.indexes.json`). `searchContactInquiries({ archived, query, cursor })` scans the same order in chunks of 50 (at most 2000 per call) and returns up to 5 matches plus a cursor. Every doc needs a boolean `archived` (backfilled by `scripts/migrate-portal-settings.mjs`).

## Storage

None.

## Code

- Frontend: `src/contact/ContactInbox.tsx`, `src/contact/ContactDetail.tsx`, `src/contact/inbox.ts`.
- Functions: `submitContactInquiry`, `listContactInquiries`, `searchContactInquiries`, `getContactInquiry`, `archiveContactInquiry`, `restoreContactInquiry` in `functions/index.js`. Validation and the inbox view are `functions/contact.js`; paging cursors and search matching are `functions/contact-list.js`; who gets the email is `functions/notify.js`. The public submit sends mail through `functions/mailer.js` (`sendInquiryNotification`). List, archive, and restore call `requireMiniApp(request, "contact")`.

## Connections

A successful public submit emails, from `UniqEnergy Website <website@uniquem.ca>`, every active person who can open Contact Form and turned on "New Contact Form message" in Profile → Notifications (`users/{uid}.notifications.contactEmail`). Being a super admin alone sends nothing. Only while nobody has it on, it falls back to `CONTACT_NOTIFY_EMAIL` (default `rambodr@uniquem.ca,hrad@uniquem.ca`). The inquiry is stored even when that mail fails. User Access is what grants `contact` to a staff user.
