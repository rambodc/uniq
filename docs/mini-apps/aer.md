# AER (`aer`)

Assigned staff and super admins (`requireMiniApp("aer")`; give it per person in User Access). Routes under `/aer`, guarded by `RequireMiniApp app="aer"`. Accent `#a45cf2`, icon `DatabaseZap`.

Staff ask questions about AER and Petrinex public data, our wells and inventory. A separate Grok Bot called "AER" (no personal connectors) answers through a routine webhook and writes the reply back to Firestore. No prices or dollar figures.

## Screens

`src/aer/AerApp.tsx`:

| Path | Screen |
| --- | --- |
| `/aer` | Chat list (`ChatList.tsx`): continue last chat, New chat, questions left today, search, archived toggle, unread dots |
| `/aer/new` | New chat (`ChatPage.tsx`); `?well=ID` starts a chat about one well (checked on the server) |
| `/aer/:chatId` | One chat: messages, live progress steps, answer blocks (text, table, file, sources), Stop / Retry, Archive, composer |

Composer: up to 2,000 characters, a "Receive email when the answer is ready" checkbox that remembers the last choice (`aer/{uid}.emailPref`). Notifications in the app: a toast when another chat's answer arrives, a dot on unread chats, and a badge on the dashboard tile (`aer/{uid}.unreadCount`). When the webhook secrets are not set (or the kill switch is off) the pages say answers are paused and questions stay queued.

## Limits

20 questions per person per day (Mountain time), 150 per day for everyone, 2 in flight per person, 2,000 characters per question, answer files kept 90 days. Overridable in `aer/_system/config/settings` (`enabled`, `dailyLimitPerUser`, `globalDailyLimit`, `maxInFlightPerUser`).

## Firestore

One collection, `aer`. A person reads only `aer/{their uid}/**` (rules: `canUseAer`); `aer/_system` is closed; browsers never write.

- `aer/{uid}` — lastChatId, lastOpenedAt, unreadCount, day, dayCount, emailPref, createdAt
- `aer/{uid}/chats/{chatId}` — title, createdAt, updatedAt, lastPreview, lastStatus (working | ready | refused | failed | idle), unread, messageCount, archived, context (null or {type:"well", wellId, name, lsd, licence})
- `aer/{uid}/chats/{chatId}/messages/{msgId}` — ids sort by time. User: role, text, createdAt, emailOnDone. Assistant: role, replyTo, status (queued | working | done | refused | failed | cancelled), steps [{at, label, state}], blocks [text | table | file | sources], refusal, createdAt, startedAt, doneAt, errorCode
- `aer/_system/jobs/{jobId}` (jobId = assistant msgId) — uid, chatId, messageId, replyTo, nonce, allowedSources, context, status, open, attempts, emailOnDone, email, firstName, createdAt, startedAt, lastTriedAt, emailedAt
- `aer/_system/usage/{YYYY-MM-DD}` — count
- `aer/_system/config/settings` — optional overrides above

## Storage

`aer/{uid}/{chatId}/{msgId}/{file}` — answer files, written by the AER bot's wrapper; readable only by that person (storage rules `canUseAer`). The wrapper's `cleanup` deletes files after 90 days and marks the block expired.

## Callables and endpoint

All callables check `requireMiniApp("aer")` first.

- `aerStatus()` — paused, limits, today's usage, emailPref, unreadCount. Also the lazy sweep for that person (no scheduled function): re-sends their queued jobs whose webhook failed (after 3 minutes, up to 3 tries) and fails work stuck for 30 minutes.
- `aerAsk({ chatId?, text, context?, emailOnDone })` — validates, enforces limits in a transaction, creates the chat/messages/job, then POSTs the webhook unless paused.
- `aerCancel({ messageId })`, `aerRetry({ messageId })`, `aerMarkRead({ chatId })`, `aerArchiveChat({ chatId, archived })`.
- `aerJobEvent` (HTTPS POST `{ jobId, nonce }`) — the wrapper calls it after a final answer; it checks the nonce, closes the job, and sends the one "answer ready" email if ticked (Resend, `UniqEnergy Website <website@uniquem.ca>`, link only, never the answer; idempotency key per job).

Webhook: POST JSON `{ jobId, uid, chatId, messageId, nonce }` (ids only, never the question) to the `AER_WEBHOOK_URL` secret with headers `Authorization: Bearer <AER_WEBHOOK_KEY>`, `X-AER-Timestamp`, `X-AER-Signature: sha256=HMAC-SHA256(key, "<timestamp>.<body>")`. The secrets are read at run time from Secret Manager (so a missing secret never breaks a deploy); the functions runtime service account needs Secret Accessor on both.

## Box side (not in this repo)

`/workspace/aer-bot/aer_job.py` is the only way the AER bot writes: `get`, `start`, `progress`, `reply`, `refuse`, `fail`, `cleanup`. It writes only the job's own paths and uploads only from `/workspace/aer-answers/{jobId}/`.

## Code

- Frontend: `src/aer/AerApp.tsx`, `ChatList.tsx`, `ChatPage.tsx`, `Toast.tsx`, `hooks.ts`, `data.ts`, `aer.css`; the tile badge in `src/auth/Dashboard.tsx`.
- Functions: `functions/aer-functions.js`, `functions/aer.js` (helpers), `buildAerReadyEmail` / `sendAerReadyEmail` in `functions/mailer.js`.

## Connections

Wells: "Ask AER about this well" opens `/aer/new?well=ID`; the server checks the person can open Wells and the well exists. The bot reads `wellsApp` (index and AER summaries) for our-wells answers, and Inventory Bot's published counts (quantities only) when the person has Inventory Bot.
