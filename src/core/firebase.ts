import { initializeApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider, type AppCheck } from "firebase/app-check";
import { browserLocalPersistence, getAuth, inMemoryPersistence, setPersistence } from "firebase/auth";
import { initializeFirestore } from "firebase/firestore";
import { getFunctions } from "firebase/functions";
import { getStorage } from "firebase/storage";

const app = initializeApp({
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyDuQItRbvvG5D8Pe8jhZtGir09e4O6x3bc",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "uniqenergy-de71c.firebaseapp.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "uniqenergy-de71c",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "uniqenergy-de71c.firebasestorage.app",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "357883281274",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "1:357883281274:web:dd527a1df1907599cc60c3",
});

export const auth = getAuth(app);
const isEmbedPath = typeof window !== "undefined" && (window.location.pathname === "/embed" || window.location.pathname.startsWith("/embed/"));
export const authReady = setPersistence(auth, isEmbedPath ? inMemoryPersistence : browserLocalPersistence)
  .catch((error) => console.warn("Firebase auth persistence unavailable", error))
  .then(() => auth.authStateReady());
export let appCheck: AppCheck | undefined;
const appCheckKey = import.meta.env.VITE_APPCHECK_SITE_KEY;
if (appCheckKey && typeof window !== "undefined") {
  try {
    appCheck = initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(appCheckKey), isTokenAutoRefreshEnabled: true });
  } catch (error) {
    console.warn("Firebase App Check initialization skipped", error);
  }
}

export const functions = getFunctions(app, "us-central1");
// Safari on a phone can leave Firestore's streaming connection stalled (cellular, Private Relay, some proxies). Auto-detect falls back to long polling.
export const db = initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
export const storage = getStorage(app);
