#!/usr/bin/env node
// One-off, manual migration for the Dec 2026 portal settings / paging release. Dry-run unless --execute is passed. Never deletes anything.
//  1. contactInquiries without a boolean `archived` get archived:false, so the paged inbox query (where archived == …) includes them.
//  2. users whose email is one of the old fixed Contact Form recipients get notifications.contactEmail:true (only if they have no choice yet).
// Before writing, every document it will change is saved as JSON under --backup (default /workspace/uniq-migrations).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { applicationDefault, initializeApp } from "firebase-admin/app";
import { Timestamp, getFirestore } from "firebase-admin/firestore";

const PROJECT = "uniqenergy-de71c";
const FIXED_RECIPIENTS = ["rambodr@uniquem.ca", "hrad@uniquem.ca"];
if (process.env.FIRESTORE_EMULATOR_HOST) { console.error("Refusing to run while FIRESTORE_EMULATOR_HOST is set."); process.exit(1); }
const execute = process.argv.includes("--execute");
const backupAt = process.argv.find((arg) => arg.startsWith("--backup="))?.slice(9) || "/workspace/uniq-migrations";
initializeApp({ credential: applicationDefault(), projectId: PROJECT });
const db = getFirestore();
const plain = (value) => JSON.parse(JSON.stringify(value, (_key, v) => (v && typeof v === "object" && typeof v.toDate === "function" ? { __timestamp: v.toDate().toISOString() } : v)));

const inquiries = await db.collection("contactInquiries").get();
const needArchived = inquiries.docs.filter((doc) => typeof doc.data().archived !== "boolean");
const badCreated = inquiries.docs.filter((doc) => !(doc.data().createdAt instanceof Timestamp));
console.log(`contactInquiries: ${inquiries.size} total, ${needArchived.length} need archived:false, ${badCreated.length} without a Timestamp createdAt.`);
for (const doc of badCreated) console.log(`  - createdAt not a Timestamp: ${doc.id} (${typeof doc.data().createdAt})`);

const users = await db.collection("users").get();
const optIn = users.docs.filter((doc) => FIXED_RECIPIENTS.includes(String(doc.data().email || "").toLowerCase()) && typeof doc.data().notifications?.contactEmail !== "boolean");
const matched = FIXED_RECIPIENTS.map((email) => ({ email, user: users.docs.find((doc) => String(doc.data().email || "").toLowerCase() === email) }));
console.log(`users: ${users.size} total, ${optIn.length} to opt in to Contact Form emails.`);
for (const { email, user } of matched) console.log(`  - ${email}: ${user ? `user ${user.id} (${user.data().type}, disabled=${user.data().disabled === true})` : "NOT a portal user"}`);

if (!execute) { console.log("Dry run. Re-run with --execute to back up and write. This script never runs from CI."); process.exit(0); }

mkdirSync(backupAt, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const save = (name, docs) => { const file = join(backupAt, `${stamp}-${name}.json`); writeFileSync(file, JSON.stringify(docs.map((doc) => ({ path: doc.ref.path, data: plain(doc.data()) })), null, 2)); console.log(`Backed up ${docs.length} docs to ${file}`); };
save("contactInquiries-before-archived", needArchived);
save("users-before-notifications", optIn);

for (let i = 0; i < needArchived.length; i += 400) {
  const batch = db.batch();
  for (const doc of needArchived.slice(i, i + 400)) batch.update(doc.ref, { archived: false });
  await batch.commit();
}
for (const doc of optIn) await doc.ref.update({ "notifications.contactEmail": true, "notifications.updatedAt": Timestamp.now() });
console.log(`Done: ${needArchived.length} inquiries got archived:false, ${optIn.length} users opted in.`);
