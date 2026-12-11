// Callables that hand out a mini app's data call requireCheckedMiniApp instead of requireMiniApp, so they need the same
// valid photo check pass that firestore.rules ask for (photoCheckPassed). Mini apps without the feature are unchanged.
import { HttpsError } from "firebase-functions/v2/https";
import { db, requireMiniApp } from "./core.js";
import { MINI_APP_FEATURES } from "./miniApps.js";
import { collectionOf, faceExempt, passOpen } from "./photo-check.js";

export async function requireCheckedMiniApp(request, appId, database = db) {
  const access = await requireMiniApp(request, appId, database);
  if (!MINI_APP_FEATURES[appId]?.photoCheck) return access;
  const main = database.collection(collectionOf(appId)).doc("main");
  const state = (await main.collection("photoCheck").doc(access.uid).get()).data();
  if (passOpen(state, new Date())) return access;
  if (access.type === "super_admin" && faceExempt(access, (await main.collection("faceRef").doc(access.uid).get()).exists)) return access;
  throw new HttpsError("failed-precondition", "Photo check needed. Open the mini app again to take it.");
}
