import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readFile } from "node:fs/promises";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, setDoc } from "firebase/firestore";
import { getBytes, ref, uploadBytes, uploadString } from "firebase/storage";

let environment;
before(async () => {
  environment = await initializeTestEnvironment({
    projectId: "uniqenergy-de71c",
    firestore: { rules: await readFile(new URL("../firestore.rules", import.meta.url), "utf8") },
    storage: { rules: await readFile(new URL("../storage.rules", import.meta.url), "utf8") },
  });
});
after(async () => environment?.cleanup());

test("Firestore denies every browser read and write", async () => {
  const anonymous = environment.unauthenticatedContext();
  const signedIn = environment.authenticatedContext("user-1", { email: "person@example.com", email_verified: true });
  await assertFails(getDoc(doc(anonymous.firestore(), "users/user-1")));
  await assertFails(setDoc(doc(signedIn.firestore(), "users/user-1"), { type: "super_admin" }));
  await assertFails(getDoc(doc(signedIn.firestore(), "contactInquiries/one")));
  await assertFails(setDoc(doc(signedIn.firestore(), "contactInquiries/one"), { message: "hello" }));
});

test("Storage denies fluidlab, profile photos, and every other browser path", async () => {
  const signedIn = environment.authenticatedContext("user-1", { email: "person@example.com", email_verified: true });
  const bucket = signedIn.storage("gs://uniqenergy-de71c.firebasestorage.app");
  const fluid = ref(bucket, "fluidlab/well/imports/job/0");
  await assertFails(uploadBytes(fluid, new Uint8Array([1, 2, 3]), { contentType: "application/octet-stream" }));
  await assertFails(getBytes(fluid));
  const photo = ref(bucket, "profile-photos/user-1/avatar.jpg");
  await assertFails(uploadString(photo, "photo"));
  await assertFails(getBytes(photo));
  await assertFails(uploadString(ref(bucket, "well-programs/test.txt"), "private"));
});

test("Storage lets Inventory Bot staff read ticket PDFs and nobody write them", async () => {
  const bucketName = "uniqenergy-de71c.firebasestorage.app";
  const path = "inventoryBot/tickets/xpress/NK-004804.pdf";
  const mimPath = "inventoryBot/tickets/mim/DTAWEY011649.pdf";
  const staffRecord = { email: "ann@uniqenergy.com", firstName: "Ann", lastName: "Nguyen", type: "staff", miniApps: ["inventoryBot"], disabled: false };
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "users/ann"), staffRecord);
    await setDoc(doc(context.firestore(), "users/boss"), { ...staffRecord, email: "boss@uniqenergy.com", type: "super_admin", miniApps: [] });
    await setDoc(doc(context.firestore(), "users/other"), { ...staffRecord, email: "other@uniqenergy.com", miniApps: ["contact"] });
    await uploadBytes(ref(context.storage(`gs://${bucketName}`), path), new Uint8Array([0x25, 0x50, 0x44, 0x46]));
    await uploadBytes(ref(context.storage(`gs://${bucketName}`), mimPath), new Uint8Array([0x25, 0x50, 0x44, 0x46]));
  });
  const staff = environment.authenticatedContext("ann", { email: "ann@uniqenergy.com", email_verified: true });
  const boss = environment.authenticatedContext("boss", { email: "boss@uniqenergy.com", email_verified: true });
  const other = environment.authenticatedContext("other", { email: "other@uniqenergy.com", email_verified: true });
  const anon = environment.unauthenticatedContext();
  await getBytes(ref(staff.storage(`gs://${bucketName}`), path));
  await getBytes(ref(staff.storage(`gs://${bucketName}`), mimPath));
  await getBytes(ref(boss.storage(`gs://${bucketName}`), path));
  await assertFails(getBytes(ref(other.storage(`gs://${bucketName}`), path)));
  await assertFails(getBytes(ref(anon.storage(`gs://${bucketName}`), path)));
  await assertFails(uploadBytes(ref(staff.storage(`gs://${bucketName}`), path), new Uint8Array([1])));
  await assertFails(getBytes(ref(staff.storage(`gs://${bucketName}`), "inventoryBot/other/secret.pdf")));
});

test("Inventory Bot staff can read the Inventory Xpress count and nobody can write it", async () => {
  const staffRecord = { email: "ann@uniqenergy.com", firstName: "Ann", lastName: "Nguyen", type: "staff", miniApps: ["inventoryBot"], disabled: false };
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "users/ann"), staffRecord);
    await setDoc(doc(context.firestore(), "users/boss"), { ...staffRecord, email: "boss@uniqenergy.com", type: "super_admin", miniApps: [] });
    await setDoc(doc(context.firestore(), "users/other"), { ...staffRecord, email: "other@uniqenergy.com", miniApps: ["contact"] });
    await setDoc(doc(context.firestore(), "inventoryBot/main/meta/invXpress"), { version: 1, chunks: 1 });
    await setDoc(doc(context.firestore(), "inventoryBot/main/meta/invXpress/parts/0"), { index: 0, products: [] });
    await setDoc(doc(context.firestore(), "inventoryBot/main/meta/productUsage"), { version: 1, chunks: 1 });
    await setDoc(doc(context.firestore(), "inventoryBot/main/meta/productUsage/parts/0"), { index: 0, products: [] });
    await setDoc(doc(context.firestore(), "inventoryBot/main/mim/latest"), { version: 1, rows: [] });
  });
  const staff = environment.authenticatedContext("ann", { email: "ann@uniqenergy.com", email_verified: true });
  const boss = environment.authenticatedContext("boss", { email: "boss@uniqenergy.com", email_verified: true });
  const other = environment.authenticatedContext("other", { email: "other@uniqenergy.com", email_verified: true });
  const anon = environment.unauthenticatedContext();
  await assertSucceeds(getDoc(doc(staff.firestore(), "inventoryBot/main/meta/invXpress")));
  await assertSucceeds(getDoc(doc(staff.firestore(), "inventoryBot/main/meta/invXpress/parts/0")));
  await assertSucceeds(getDoc(doc(boss.firestore(), "inventoryBot/main/meta/invXpress")));
  await assertFails(getDoc(doc(other.firestore(), "inventoryBot/main/meta/invXpress")));
  await assertFails(getDoc(doc(anon.firestore(), "inventoryBot/main/meta/invXpress")));
  await assertFails(setDoc(doc(staff.firestore(), "inventoryBot/main/meta/invXpress"), { version: 2 }));
  await assertSucceeds(getDoc(doc(staff.firestore(), "inventoryBot/main/meta/productUsage")));
  await assertSucceeds(getDoc(doc(staff.firestore(), "inventoryBot/main/meta/productUsage/parts/0")));
  await assertSucceeds(getDoc(doc(boss.firestore(), "inventoryBot/main/meta/productUsage")));
  await assertFails(getDoc(doc(other.firestore(), "inventoryBot/main/meta/productUsage")));
  await assertFails(getDoc(doc(anon.firestore(), "inventoryBot/main/meta/productUsage")));
  await assertFails(setDoc(doc(staff.firestore(), "inventoryBot/main/meta/productUsage"), { version: 2 }));
  await assertSucceeds(getDoc(doc(staff.firestore(), "inventoryBot/main/mim/latest")));
  await assertFails(getDoc(doc(other.firestore(), "inventoryBot/main/mim/latest")));
  await assertFails(setDoc(doc(staff.firestore(), "inventoryBot/main/mim/latest"), { version: 2 }));
  await assertFails(getDoc(doc(staff.firestore(), "inventoryBot/main/tickets/xpress_NK-1")));
});

test("Firestore lets super admins read Builder and nobody write it", async () => {
  const staffRecord = { email: "ann@uniqenergy.com", firstName: "Ann", lastName: "Nguyen", type: "staff", miniApps: ["inventoryBot"], disabled: false };
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "users/ann"), staffRecord);
    await setDoc(doc(context.firestore(), "users/boss"), { ...staffRecord, email: "boss@uniqenergy.com", type: "super_admin", miniApps: [] });
    await setDoc(doc(context.firestore(), "builder/abc"), { title: "Notes", status: "running", askedBy: "boss@uniqenergy.com" });
    await setDoc(doc(context.firestore(), "builder/abc/messages/m1"), { kind: "user", text: "Hello", at: "2026-11-23T00:00:00.000Z" });
  });
  const staff = environment.authenticatedContext("ann", { email: "ann@uniqenergy.com", email_verified: true });
  const boss = environment.authenticatedContext("boss", { email: "boss@uniqenergy.com", email_verified: true });
  const anon = environment.unauthenticatedContext();
  await assertSucceeds(getDoc(doc(boss.firestore(), "builder/abc")));
  await assertSucceeds(getDoc(doc(boss.firestore(), "builder/abc/messages/m1")));
  await assertFails(getDoc(doc(staff.firestore(), "builder/abc")));
  await assertFails(getDoc(doc(anon.firestore(), "builder/abc")));
  await assertFails(setDoc(doc(boss.firestore(), "builder/abc"), { title: "Changed" }));
  await assertFails(setDoc(doc(staff.firestore(), "builder/abc/messages/m2"), { kind: "user", text: "nope" }));
});

test("Storage lets only a super admin use their own Builder folder under 20 MB", async () => {
  const bucketName = "uniqenergy-de71c.firebasestorage.app";
  const record = { email: "boss@uniqenergy.com", firstName: "Bo", lastName: "Ss", type: "super_admin", miniApps: [], disabled: false };
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "users/boss"), record);
    await setDoc(doc(context.firestore(), "users/ann"), { ...record, email: "ann@uniqenergy.com", type: "staff", miniApps: ["inventoryBot"] });
  });
  const boss = environment.authenticatedContext("boss", { email: "boss@uniqenergy.com", email_verified: true });
  const other = environment.authenticatedContext("ann", { email: "ann@uniqenergy.com", email_verified: true });
  const anon = environment.unauthenticatedContext();
  const mine = "builder/boss/new/shot.png";
  const theirs = "builder/ann/new/shot.png";
  await assertSucceeds(uploadBytes(ref(boss.storage(`gs://${bucketName}`), mine), new Uint8Array([1, 2, 3]), { contentType: "image/png" }));
  await assertSucceeds(getBytes(ref(boss.storage(`gs://${bucketName}`), mine)));
  await assertFails(uploadBytes(ref(boss.storage(`gs://${bucketName}`), theirs), new Uint8Array([1, 2, 3]), { contentType: "image/png" }));
  await assertFails(getBytes(ref(other.storage(`gs://${bucketName}`), mine)));
  await assertFails(getBytes(ref(anon.storage(`gs://${bucketName}`), mine)));
  await assertFails(uploadBytes(ref(anon.storage(`gs://${bucketName}`), mine), new Uint8Array([1, 2, 3]), { contentType: "image/png" }));
  await assertFails(uploadBytes(ref(other.storage(`gs://${bucketName}`), theirs), new Uint8Array([1, 2, 3]), { contentType: "image/png" }));
  await assertFails(getBytes(ref(other.storage(`gs://${bucketName}`), theirs)));
});

test("Wells users read the list, detail, AER summaries and requests, never the old priced copy, and nobody writes", async () => {
  const record = { email: "ann@uniqenergy.com", firstName: "Ann", lastName: "Nguyen", type: "staff", miniApps: ["wells"], disabled: false };
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "users/ann"), record);
    await setDoc(doc(db, "users/other"), { ...record, email: "other@uniqenergy.com", miniApps: ["contact"] });
    await setDoc(doc(db, "wellsApp/main/photoCheck/ann"), { frequency: "daily", never: false, validUntil: new Date(Date.now() + 3_600_000) });
    await setDoc(doc(db, "wellsApp/main/photoCheck/other"), { frequency: "never", never: true, validUntil: null });
    await setDoc(doc(db, "wellsApp/main/meta/index"), { version: "1" });
    await setDoc(doc(db, "wellsApp/main/meta/prices"), { items: [] });
    await setDoc(doc(db, "wellsApp/main/meta/olderWells"), { wells: [] });
    await setDoc(doc(db, "wellsApp/main/index/000"), { rows: [] });
    await setDoc(doc(db, "wellsApp/main/wells/w1"), { name: "W1" });
    await setDoc(doc(db, "wellsApp/main/wells/w1/reports/r1"), { reportNumber: 1 });
    await setDoc(doc(db, "wellsApp/main/wells/w1__part2"), { layout: "onedoc-v1", wellId: "w1", part: 2, x: {} });
    await setDoc(doc(db, "wellsApp/main/aer/w1"), { uwi: "x" });
    await setDoc(doc(db, "wellsApp/main/meta/aerIndex"), { ids: [] });
    await setDoc(doc(db, "wellsApp/main/requests/w1"), { status: "done" });
    await setDoc(doc(db, "wellsApp/main/geo/000"), { wells: [] });
    await setDoc(doc(db, "wellsApp/main/olderWells/w1"), { name: "W1" });
    await setDoc(doc(db, "wellsApp/main/olderWells/w1/costs/daily"), { reports: [] });
  });
  const ann = environment.authenticatedContext("ann", { email: "ann@uniqenergy.com", email_verified: true }).firestore();
  const other = environment.authenticatedContext("other", { email: "other@uniqenergy.com", email_verified: true }).firestore();
  for (const path of ["wellsApp/main/meta/index", "wellsApp/main/index/000", "wellsApp/main/wells/w1", "wellsApp/main/wells/w1/reports/r1", "wellsApp/main/wells/w1__part2", "wellsApp/main/requests/w1", "wellsApp/main/geo/000"]) {
    await assertSucceeds(getDoc(doc(ann, path)));
    await assertFails(getDoc(doc(other, path)));
  }
  for (const path of ["wellsApp/main/meta/prices", "wellsApp/main/wells/w1/pricing/data", "wellsApp/main/meta/olderWells", "wellsApp/main/meta/aerIndex", "wellsApp/main/aer/w1", "wellsApp/main/olderWells/w1", "wellsApp/main/olderWells/w1/costs/daily"]) await assertFails(getDoc(doc(ann, path)));
  await assertFails(setDoc(doc(ann, "wellsApp/main/requests/w1"), { status: "pending" }));
  await assertFails(setDoc(doc(ann, "wellsApp/main/wells/w1"), { name: "x" }));
  await assertFails(setDoc(doc(ann, "wellsApp/main/geo/000"), { wells: [] }));
});

test("AER users read only their own chats; _system and every write stay closed", async () => {
  const record = { email: "ann@uniqenergy.com", firstName: "Ann", lastName: "Nguyen", type: "staff", miniApps: ["aer"], disabled: false };
  const bucketName = "uniqenergy-de71c.firebasestorage.app";
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "users/ann"), record);
    await setDoc(doc(db, "users/bob"), { ...record, email: "bob@uniqenergy.com" });
    await setDoc(doc(db, "users/nope"), { ...record, email: "nope@uniqenergy.com", miniApps: ["wells"] });
    await setDoc(doc(db, "users/off"), { ...record, email: "off@uniqenergy.com", disabled: true });
    await setDoc(doc(db, "users/boss"), { ...record, email: "boss@uniqenergy.com", type: "super_admin", miniApps: [] });
    await setDoc(doc(db, "aer/ann"), { unreadCount: 1 });
    await setDoc(doc(db, "aer/ann/chats/c1"), { title: "Q" });
    await setDoc(doc(db, "aer/ann/chats/c1/messages/m1"), { role: "user", text: "hi" });
    await setDoc(doc(db, "aer/off/chats/c1"), { title: "Q" });
    await setDoc(doc(db, "aer/_system/jobs/j1"), { uid: "ann", nonce: "secret" });
    await setDoc(doc(db, "aer/_system/config/settings"), { enabled: true });
    await uploadBytes(ref(context.storage(`gs://${bucketName}`), "aer/ann/c1/m2/table.csv"), new Uint8Array([1, 2]));
  });
  const ctx = (uid) => environment.authenticatedContext(uid, { email: `${uid}@uniqenergy.com`, email_verified: true });
  const ann = ctx("ann").firestore();
  for (const path of ["aer/ann", "aer/ann/chats/c1", "aer/ann/chats/c1/messages/m1"]) {
    await assertSucceeds(getDoc(doc(ann, path)));
    await assertFails(getDoc(doc(ctx("bob").firestore(), path)));
    await assertFails(getDoc(doc(ctx("nope").firestore(), path)));
    await assertFails(getDoc(doc(ctx("boss").firestore(), path)));
    await assertFails(getDoc(doc(environment.unauthenticatedContext().firestore(), path)));
  }
  await assertFails(getDoc(doc(ctx("off").firestore(), "aer/off/chats/c1")));
  await assertFails(getDoc(doc(ann, "aer/_system/jobs/j1")));
  await assertFails(getDoc(doc(ann, "aer/_system/config/settings")));
  await assertFails(getDoc(doc(ctx("boss").firestore(), "aer/_system/jobs/j1")));
  await assertFails(setDoc(doc(ann, "aer/ann/chats/c2"), { title: "x" }));
  await assertFails(setDoc(doc(ann, "aer/ann/chats/c1/messages/m9"), { role: "user", text: "x" }));
  await assertFails(setDoc(doc(ann, "aer/_system/jobs/j2"), { uid: "ann" }));
  await assertSucceeds(getBytes(ref(ctx("ann").storage(`gs://${bucketName}`), "aer/ann/c1/m2/table.csv")));
  await assertFails(getBytes(ref(ctx("bob").storage(`gs://${bucketName}`), "aer/ann/c1/m2/table.csv")));
  await assertFails(getBytes(ref(ctx("nope").storage(`gs://${bucketName}`), "aer/nope/c1/m2/table.csv")));
  await assertFails(uploadBytes(ref(ctx("ann").storage(`gs://${bucketName}`), "aer/ann/c1/m3/x.csv"), new Uint8Array([1])));
});

test("AER Insights summaries: AER users read them, customers also needs Wells, nobody writes", async () => {
  const record = { email: "ins@uniqenergy.com", firstName: "In", lastName: "Sights", type: "staff", miniApps: ["aer"], disabled: false };
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "users/ins"), record);
    await setDoc(doc(db, "users/both"), { ...record, email: "both@uniqenergy.com", miniApps: ["aer", "wells"] });
    await setDoc(doc(db, "users/wellsonly"), { ...record, email: "wellsonly@uniqenergy.com", miniApps: ["wells"] });
    await setDoc(doc(db, "aer/_insights/summaries/core"), { json: "{}" });
    await setDoc(doc(db, "aer/_insights/summaries/customers"), { json: "{}" });
  });
  const ctx = (uid) => environment.authenticatedContext(uid, { email: `${uid}@uniqenergy.com`, email_verified: true }).firestore();
  await assertSucceeds(getDoc(doc(ctx("ins"), "aer/_insights/summaries/core")));
  await assertFails(getDoc(doc(ctx("ins"), "aer/_insights/summaries/customers")));
  await assertSucceeds(getDoc(doc(ctx("both"), "aer/_insights/summaries/customers")));
  await assertFails(getDoc(doc(ctx("wellsonly"), "aer/_insights/summaries/core")));
  await assertFails(getDoc(doc(environment.unauthenticatedContext().firestore(), "aer/_insights/summaries/core")));
  await assertFails(setDoc(doc(ctx("both"), "aer/_insights/summaries/core"), { json: "x" }));
});

test("Wells Recently viewed: each Wells user reads and writes only their own list of up to 10", async () => {
  const record = { email: "ann@uniqenergy.com", firstName: "Ann", lastName: "Nguyen", type: "staff", miniApps: ["wells"], disabled: false };
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "users/ann"), record);
    await setDoc(doc(db, "users/bob"), { ...record, email: "bob@uniqenergy.com" });
    await setDoc(doc(db, "users/cat"), { ...record, email: "cat@uniqenergy.com", miniApps: ["contact"] });
    await setDoc(doc(db, "users/bob/wellsRecent/main"), { items: [] });
    await setDoc(doc(db, "wellsApp/main/photoCheck/ann"), { frequency: "15m", never: false, validUntil: new Date(Date.now() + 600_000) });
  });
  const ann = environment.authenticatedContext("ann", { email: "ann@uniqenergy.com", email_verified: true }).firestore();
  const cat = environment.authenticatedContext("cat", { email: "cat@uniqenergy.com", email_verified: true }).firestore();
  const anon = environment.unauthenticatedContext().firestore();
  const items = (n) => Array.from({ length: n }, (_, i) => ({ id: `w${i}`, at: 1, opened: false }));
  await assertSucceeds(setDoc(doc(ann, "users/ann/wellsRecent/main"), { items: items(10), updatedAt: new Date() }));
  await assertSucceeds(getDoc(doc(ann, "users/ann/wellsRecent/main")));
  await assertFails(setDoc(doc(ann, "users/ann/wellsRecent/main"), { items: items(11) }));
  await assertFails(setDoc(doc(ann, "users/ann/wellsRecent/main"), { items: [], extra: 1 }));
  await assertFails(setDoc(doc(ann, "users/ann/wellsRecent/other"), { items: [] }));
  await assertFails(getDoc(doc(ann, "users/bob/wellsRecent/main")));
  await assertFails(setDoc(doc(ann, "users/bob/wellsRecent/main"), { items: [] }));
  await assertFails(setDoc(doc(cat, "users/cat/wellsRecent/main"), { items: [] }));
  await assertFails(getDoc(doc(anon, "users/ann/wellsRecent/main")));
  await assertFails(getDoc(doc(ann, "users/ann")));
});

test("Photo check: Wells data opens only with a valid pass (or Never, or a super admin without Face ID); the pass, log and QR codes stay server-only", async () => {
  const record = { email: "dee@uniqenergy.com", firstName: "Dee", lastName: "Fox", type: "staff", miniApps: ["wells"], disabled: false };
  const people = ["none", "expired", "valid", "never", "boss", "bossnone", "bossface"];
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    for (const id of people) await setDoc(doc(db, `users/${id}`), { ...record, email: `${id}@uniqenergy.com`, type: id.startsWith("boss") ? "super_admin" : "staff" });
    await setDoc(doc(db, "wellsApp/main/photoCheck/expired"), { frequency: "daily", never: false, validUntil: new Date(Date.now() - 1000) });
    await setDoc(doc(db, "wellsApp/main/photoCheck/valid"), { frequency: "always", never: false, validUntil: new Date(Date.now() + 600_000) });
    await setDoc(doc(db, "wellsApp/main/photoCheck/never"), { frequency: "never", never: true, validUntil: null });
    await setDoc(doc(db, "wellsApp/main/photoCheck/boss"), { frequency: "never", never: true, validUntil: null });
    await setDoc(doc(db, "wellsApp/main/photoCheck/none"), { consentAt: new Date(), validUntil: "2099-01-01" });
    await setDoc(doc(db, "wellsApp/main/index/000"), { rows: [] });
    await setDoc(doc(db, "wellsApp/main/geo/000"), { wells: [] });
    await setDoc(doc(db, "wellsApp/main/wells/w1"), { name: "W1" });
    await setDoc(doc(db, "wellsApp/main/accessLog/1"), { uid: "valid" });
    await setDoc(doc(db, "wellsApp/main/photoQr/abc"), { uid: "valid" });
    // A super admin who set up Face ID is checked like everyone else.
    await setDoc(doc(db, "wellsApp/main/faceRef/bossface"), { uid: "bossface" });
    await setDoc(doc(db, "wellsApp/main/faceRequests/valid"), { uid: "valid", status: "pending" });
    await setDoc(doc(db, "users/valid/logins/1"), { uid: "valid" });
  });
  const as = (id) => environment.authenticatedContext(id, { email: `${id}@uniqenergy.com`, email_verified: true }).firestore();
  for (const id of ["valid", "never", "boss", "bossnone"]) {
    await assertSucceeds(getDoc(doc(as(id), "wellsApp/main/index/000")));
    await assertSucceeds(getDoc(doc(as(id), "wellsApp/main/wells/w1")));
    await assertSucceeds(getDocs(collection(as(id), "wellsApp/main/geo")));
  }
  for (const id of ["none", "expired", "bossface"]) {
    await assertFails(getDoc(doc(as(id), "wellsApp/main/index/000")));
    await assertFails(getDocs(collection(as(id), "wellsApp/main/index")));
    await assertFails(getDoc(doc(as(id), "wellsApp/main/wells/w1")));
    await assertFails(setDoc(doc(as(id), `wellsApp/main/photoCheck/${id}`), { never: true }));
    await assertFails(setDoc(doc(as(id), `users/${id}/wellsRecent/main`), { items: [] }));
  }
  for (const id of ["valid", "boss"]) {
    await assertFails(getDoc(doc(as(id), `wellsApp/main/photoCheck/${id}`)));
    await assertFails(getDoc(doc(as(id), "wellsApp/main/accessLog/1")));
    await assertFails(getDoc(doc(as(id), "wellsApp/main/photoQr/abc")));
    await assertFails(getDoc(doc(as(id), "wellsApp/main/faceRequests/valid")));
    await assertFails(getDoc(doc(as(id), "wellsApp/main/faceRef/bossface")));
    await assertFails(getDoc(doc(as(id), "users/valid/logins/1")));
    await assertFails(setDoc(doc(as(id), `users/${id}/logins/x`), { uid: id }));
    await assertFails(setDoc(doc(as(id), `wellsApp/main/faceRequests/${id}`), { status: "pending" }));
    await assertFails(setDoc(doc(as(id), `wellsApp/main/photoCheck/${id}`), { never: true }));
  }
  await assertFails(setDoc(doc(as("bossnone"), "wellsApp/main/photoCheck/bossnone"), { never: true }));
  const bucket = environment.authenticatedContext("boss", { email: "boss@uniqenergy.com", email_verified: true }).storage("gs://uniqenergy-de71c.firebasestorage.app");
  await assertFails(getBytes(ref(bucket, "photoCheck/wells/valid/1.jpg")));
  await assertFails(uploadBytes(ref(bucket, "photoCheck/wells/boss/1.jpg"), new Uint8Array([0xff, 0xd8, 0xff])));
});
