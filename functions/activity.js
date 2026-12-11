// Pure helpers for the company access log (sign-ins + photo checks) and Face ID reset requests.
import { HttpsError } from "firebase-functions/v2/https";

export const SIGNIN = "signin";
export const PHOTOCHECK = "photocheck";
export const FACE_REQUESTS = "faceRequests";

export function deviceOfHeaders(headers) {
  const ua = String(headers?.["user-agent"] || "");
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) && !/CriOS/.test(ua) ? "Chrome" : /CriOS/.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone/.test(ua) ? "iOS" : /iPad/.test(ua) ? "iPadOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Unknown";
  const kind = /iPhone|iPad|Android/.test(ua) ? (/iPad/.test(ua) ? "iPad" : /iPhone/.test(ua) ? "iPhone" : "Android phone") : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows PC" : "Computer";
  return { kind, browser, os, mobile: /iPhone|iPad|Android/.test(ua) };
}

export function decodeCursor(value) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || value.length > 400) throw new HttpsError("invalid-argument", "That page is not valid.");
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object" || typeof parsed.at !== "string") throw new Error("bad");
    return parsed;
  } catch {
    throw new HttpsError("invalid-argument", "That page is not valid.");
  }
}
export function encodeCursor(value) {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

/** Newest-first merge of already-sorted lists, each item having `at` (ISO or null). */
export function mergeByAt(lists, limit) {
  const heads = lists.map((list) => ({ list, i: 0 }));
  const out = [];
  while (out.length < limit) {
    let best = -1;
    for (let h = 0; h < heads.length; h++) {
      const { list, i } = heads[h];
      if (i >= list.length) continue;
      if (best < 0 || (list[i].at || "") > (heads[best].list[heads[best].i].at || "")) best = h;
    }
    if (best < 0) break;
    out.push(heads[best].list[heads[best].i]);
    heads[best].i++;
  }
  return out;
}

export function activityCursorOf(row) {
  return encodeCursor({ at: row.at || "", kind: row.kind, id: row.id, app: row.app || null, uid: row.uid });
}
