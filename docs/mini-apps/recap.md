# Recap mini app (`recap`)

Routes: `/recap` (My Recap Drafts list), `/recap/new` (blank editor) and `/recap/draft/:draftId` (saved draft in the editor).

## Purpose
AI-powered post-well recaps, multi-well comparisons, and custom customer-facing PDF reports. The editor shows a blank Letter page on the left (Word-like inline editing, no drag-and-drop) and a tool-calling Grok agent on the right.

## Data & Permissions
- Assignable mini app (`id: "recap"` in `functions/miniApps.js`); Super Admins always have access.
- Single top-level Firestore collection: `recapApp/main/users/{uid}/drafts/{draftId}` (private per user, enforced by `firestore.rules`).
- Backend callable `recapAgent` (`functions/recap-functions.js`) queries existing Firestore (`wellsApp`, `wellPlanner`, `inventoryBot`) and BigQuery (`aer.*`, `ags.*`, `wells.*`) strictly on demand without creating new well data structures.
- Supports PDF, Excel (`.xlsx`/`.csv`), and image attachments in chat, plus automatic rolling session memory compaction.
