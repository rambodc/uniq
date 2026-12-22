import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { storage } from "../core/firebase";

export const MAX_RECAP_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_DIM = 1600;

function safeName(name: string): string {
  const base = (name || "photo").replace(/\.[a-z0-9]+$/i, "").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  return base || "photo";
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not read image."));
    img.src = src;
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ""));
    r.onerror = () => reject(new Error("Could not read image."));
    r.readAsDataURL(blob);
  });
}

async function maybeConvertHeic(file: Blob, name: string): Promise<Blob> {
  const lower = name.toLowerCase();
  const isHeic = /image\/hei[cf]/.test(file.type) || lower.endsWith(".heic") || lower.endsWith(".heif");
  if (!isHeic) return file;
  try {
    const { heicTo } = await import("heic-to");
    return await heicTo({ blob: file, type: "image/jpeg", quality: 0.88 });
  } catch {
    return file;
  }
}

/**
 * Downscales large photos (max 1600 px on the long side) to JPEG so uploads stay small and print crisply.
 * Keeps PNG/WebP/GIF as-is when already small so transparency survives.
 */
export async function prepareRecapImage(input: Blob, name: string): Promise<{ blob: Blob; mimeType: string; ext: string }> {
  const file = await maybeConvertHeic(input, name);
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const big = img.width > MAX_DIM || img.height > MAX_DIM || file.size > 1.5 * 1024 * 1024;
    if (!big && /^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
      const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : file.type === "image/gif" ? "gif" : "jpg";
      return { blob: file, mimeType: file.type, ext };
    }
    const scale = Math.min(1, MAX_DIM / Math.max(img.width, img.height, 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return { blob: file, mimeType: file.type || "image/jpeg", ext: "jpg" };
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
    if (!blob) return { blob: file, mimeType: file.type || "image/jpeg", ext: "jpg" };
    return { blob, mimeType: "image/jpeg", ext: "jpg" };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const dataUrl = await blobToDataUrl(blob);
  const idx = dataUrl.indexOf(",");
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

export function base64ToBlob(base64: string, mimeType: string): Blob {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mimeType || "image/jpeg" });
}

/**
 * Uploads a recap photo to recapApp/users/{uid}/drafts/{draftId}/images/... and returns its permanent download URL.
 * If Storage refuses (offline, rules), falls back to an inline data URL so the photo still shows on the page.
 */
export async function uploadRecapImage(
  uid: string,
  draftId: string,
  input: Blob,
  name: string
): Promise<{ url: string; stored: boolean; blob: Blob; mimeType: string }> {
  const prepared = await prepareRecapImage(input, name);
  if (uid && draftId) {
    try {
      const id = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const path = `recapApp/users/${uid}/drafts/${draftId}/images/${id}_${safeName(name)}.${prepared.ext}`;
      const fileRef = ref(storage, path);
      await uploadBytes(fileRef, prepared.blob, { contentType: prepared.mimeType, cacheControl: "public,max-age=31536000" });
      const url = await getDownloadURL(fileRef);
      return { url, stored: true, blob: prepared.blob, mimeType: prepared.mimeType };
    } catch {
      // fall through to inline data URL
    }
  }
  const dataUrl = await blobToDataUrl(prepared.blob);
  return { url: dataUrl, stored: false, blob: prepared.blob, mimeType: prepared.mimeType };
}
