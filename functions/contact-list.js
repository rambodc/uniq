// Contact Form inbox paging and search (pure helpers).
import { HttpsError } from "firebase-functions/v2/https";

export const PAGE = 5;
export const SEARCH_CHUNK = 50;

export function decodeContactCursor(value) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || value.length > 400) throw new HttpsError("invalid-argument", "That page is not valid.");
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object" || typeof parsed.createdAt !== "string" || typeof parsed.id !== "string") throw new Error("bad");
    return parsed;
  } catch {
    throw new HttpsError("invalid-argument", "That page is not valid.");
  }
}
export function encodeContactCursor(createdAt, id) {
  return Buffer.from(JSON.stringify({ createdAt, id }), "utf8").toString("base64url");
}

export function matchesNeedle(item, needle) {
  if (!needle) return true;
  return [item.inquiryType, item.productName, item.name, item.email, item.company, item.phone, item.message]
    .some((value) => String(value || "").toLowerCase().includes(needle));
}
