# AER (`aer`)

Assigned staff and super admins (`requireMiniApp("aer")`; give it per person in User Access). Routes under `/aer`, guarded by `RequireMiniApp app="aer"`. Accent `#a45cf2`, icon `DatabaseZap`.

Staff ask questions about public AER and Petrinex data. The site answers them itself: a Cloud Tasks function calls the xAI Grok API (secret `XAI_API_KEY`, the same key voice chat and Inventory Bot use), Grok runs read-only BigQuery queries on the dataset `uniqenergy-de71c.aer`, and the function writes the answer back to Firestore. AER is kept separate from Wells: it reads no wells or inventory data. No prices or dollar figures.

## Screens

`src/aer/AerApp.tsx`:

| Path | Screen |
| --- | --- |
| `/aer` | Chat list (`ChatList.tsx`): continue last chat, New chat, questions left today, search, archived toggle, unread dots |
| `/aer/new` | New chat (`ChatPage.tsx`); `?well=ID` starts a chat about one well (checked on the server) |
| `/aer/:chatId` | One chat: messages, live progress steps, answer blocks (text, table, file, sources), Stop / Retry, Archive, composer |

Composer: up to 2,000 characters, a "Receive email when the answer is ready" checkbox that remembers the last choice (`aer/{uid}.emailPref`). Notifications in the app: a toast when another chat's answer arrives, a dot on unread chats, and a badge on the dashboard tile (`aer/{uid}.unreadCount`). When the kill switch is off (`enabled: false`) the pages say answers are paused and questions stay queued.

## Limits

20 questions per person per day (Mountain time), 150 per day for everyone, 2 in flight per person, 2,000 characters per question, answer files kept 90 days. Overridable in `aer/_system/config/settings` (`enabled`, `dailyLimitPerUser`, `globalDailyLimit`, `maxInFlightPerUser`, `model` — default `grok-4.3`).

Per answer (`ANSWER_LIMITS` in `functions/aer-answer.js`): at most 10 Grok rounds and 4 queries per round, 3 GB scanned per query (dry run first, then `maximumBytesBilled`), 20 GB per answer, 200 rows back to Grok per query, 500 rows per table, CSV files up to 20,000 rows / 20 MB, 8 minutes in all.

## Firestore

One collection, `aer`. A person reads only `aer/{their uid}/**` (rules: `canUseAer`); `aer/_system` is closed; browsers never write.

- `aer/{uid}` — lastChatId, lastOpenedAt, unreadCount, day, dayCount, emailPref, createdAt
- `aer/{uid}/chats/{chatId}` — title, createdAt, updatedAt, lastPreview, lastStatus (working | ready | refused | failed | idle), unread, messageCount, archived, context (null or {type:"well", wellId, name, lsd, licence})
- `aer/{uid}/chats/{chatId}/messages/{msgId}` — ids sort by time. User: role, text, createdAt, emailOnDone. Assistant: role, replyTo, status (queued | working | done | refused | failed | cancelled), steps [{at, label, state}], blocks [text | table | file | sources], refusal, createdAt, startedAt, doneAt, errorCode, error (short text shown on a failed answer)
- `aer/_system/jobs/{jobId}` (jobId = assistant msgId) — uid, chatId, messageId, replyTo, nonce, allowedSources, context, status, open, attempts, emailOnDone, email, firstName, createdAt, startedAt, lastTriedAt, emailedAt, model, errorCode, error, stats {seconds, queries, gbScanned}
- `aer/_system/usage/{YYYY-MM-DD}` — count
- `aer/_system/config/settings` — optional overrides above

## Storage

`aer/{uid}/{chatId}/{msgId}/{file}` — answer files (CSV), written by `aerAnswerJob`; readable only by that person (storage rules `canUseAer`). The old bot wrapper's `cleanup` deleted files after 90 days and marked the block expired; that cleanup still needs a home once the bot is retired.

## Callables and endpoint

All callables check `requireMiniApp("aer")` first.

- `aerStatus()` — paused, limits, today's usage, emailPref, unreadCount. Also the lazy sweep for that person (no scheduled function): fails their jobs still queued after 5 minutes (the task never started; `errorCode: not_started`) and work stuck for 15 minutes (`timeout`).
- `aerAsk({ chatId?, text, context?, emailOnDone })` — validates, enforces limits in a transaction, creates the chat/messages/job, then enqueues `aerAnswerJob` unless paused. If the enqueue fails the answer is marked failed so it can be retried.
- `aerCancel({ messageId })`, `aerRetry({ messageId })` (new nonce, enqueues the task again), `aerMarkRead({ chatId })`, `aerArchiveChat({ chatId, archived })`.
- `aerAnswerJob` (Cloud Tasks, `{ jobId, nonce }`, one attempt, 10-minute timeout) — claims the job (queued → working), runs `runAnswer` from `functions/aer-answer.js`, writes progress steps, then done / refused / failed with the same fields the pages read, and sends the one "answer ready" email if ticked (Resend, link only, never the answer; idempotency key per job). A stopped or retried job (nonce changed or closed) is never overwritten.
- `aerJobEvent` (HTTPS POST `{ jobId, nonce }`) — kept only for the old AER bot wrapper until that path is retired.

Answering (`functions/aer-answer.js`): Grok gets the table and column list (`functions/aer-schema.js`, regenerate when tables change) and two tools. `run_sql` takes one GoogleSQL SELECT with named parameters; the text check rejects anything but one SELECT/WITH statement, the dry run must report a SELECT that references only `uniqenergy-de71c.aer` tables and stays under the bytes cap, and the real run sets `maximumBytesBilled`. `final_answer` returns text, tables, an optional CSV (its SELECT runs through the same guards and the file is saved to Storage) and sources; blocks with dollar figures or money columns are sent back to Grok to fix.

## Old bot path (being retired)

Before Dec 2026 a separate AER Grok Bot answered through a routine webhook (secrets `AER_WEBHOOK_URL` / `AER_WEBHOOK_KEY`, still in Secret Manager but no longer bound to any function) using `/workspace/aer-bot/aer_job.py` on the box. Nothing in the site calls it any more; remove the secrets, the bot routine and `aerJobEvent` once the new path is verified.

## Code

- Frontend: `src/aer/AerApp.tsx`, `ChatList.tsx`, `ChatPage.tsx`, `Toast.tsx`, `hooks.ts`, `data.ts`, `aer.css`; the tile badge in `src/auth/Dashboard.tsx`.
- Functions: `functions/aer-functions.js`, `functions/aer.js` (helpers), `functions/aer-answer.js` (Grok loop, SQL guards, blocks), `functions/aer-schema.js`, `buildAerReadyEmail` / `sendAerReadyEmail` in `functions/mailer.js`. Tests: `functions/test/aer.test.js`, `functions/test/aer-answer.test.js`.

## Connections

None for now. The Wells page no longer links here. `/aer/new?well=ID` still works for old links (the server checks the person can open Wells and the well exists, and only the well's name, licence and LSD go into the question). AER reads no wells or inventory data.
