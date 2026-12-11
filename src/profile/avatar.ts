/** Profile photo: pick a big phone photo (up to 40 MB, JPEG/PNG/WebP/HEIC), shrink it on the device, crop it, and make the two small JPEGs the server expects.
 *  The server never sees the big file: setMyPhoto takes a 256px JPEG (≤ 200 KB) and a 96px thumbnail (≤ 16 KB) and checks both (functions/profile.js AVATAR). */
export const MAX_PICK_BYTES = 40 * 1024 * 1024;
export const WORK_SIDE = 1600; // longest side of the in-memory working copy the cropper draws from
const TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);
const isHeic = (file: File) => /image\/hei[cf]/.test(file.type) || /\.hei[cf]$/i.test(file.name);

export type Working = { canvas: HTMLCanvasElement; width: number; height: number };

export function checkPick(file: File) {
  if (!TYPES.has(file.type) && !isHeic(file)) return "Use a JPEG, PNG, WebP or HEIC photo.";
  if (file.size > MAX_PICK_BYTES) return `That photo is ${(file.size / 1048576).toFixed(0)} MB. Choose one under 40 MB.`;
  return "";
}

async function decode(file: File): Promise<ImageBitmap> {
  try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { /* fall through */ }
  if (isHeic(file)) {
    // Safari decodes HEIC itself. Other browsers: the converter below is loaded only now, only for HEIC (about 1 MB, never on the dashboard).
    const { heicTo } = await import("heic-to");
    return createImageBitmap(await heicTo({ blob: file, type: "image/jpeg", quality: 0.92 }), { imageOrientation: "from-image" });
  }
  throw new Error("This photo could not be opened.");
}

/** Decode (honouring the phone's rotation) and shrink to a working copy the cropper can pan and zoom smoothly. */
export async function openPhoto(file: File): Promise<Working> {
  const problem = checkPick(file);
  if (problem) throw new Error(problem);
  let bitmap: ImageBitmap;
  try { bitmap = await decode(file); } catch { throw new Error(isHeic(file) ? "This HEIC photo could not be opened here. Try a JPEG, or set the iPhone camera to Most Compatible." : "This photo could not be opened."); }
  try {
    const k = Math.min(1, WORK_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * k)); canvas.height = Math.max(1, Math.round(bitmap.height * k));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This photo could not be prepared.");
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return { canvas, width: canvas.width, height: canvas.height };
  } finally { bitmap.close(); }
}

export type Crop = { cx: number; cy: number; zoom: number };
/** Source square (in working-copy pixels) for a crop centre and zoom. zoom 1 = the whole short side. */
export function cropSquare(w: number, h: number, crop: Crop) {
  const side = Math.min(w, h) / crop.zoom;
  const x = Math.min(Math.max(crop.cx - side / 2, 0), w - side), y = Math.min(Math.max(crop.cy - side / 2, 0), h - side);
  return { x, y, side };
}

async function jpeg(work: Working, crop: Crop, side: number, quality: number) {
  const canvas = document.createElement("canvas");
  canvas.width = side; canvas.height = side;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This photo could not be prepared.");
  const s = cropSquare(work.width, work.height, crop);
  context.imageSmoothingQuality = "high";
  context.fillStyle = "#fff"; context.fillRect(0, 0, side, side);
  context.drawImage(work.canvas, s.x, s.y, s.side, s.side, 0, 0, side, side);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob) throw new Error("This photo could not be prepared.");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** The 256px avatar and 96px thumbnail (base64 JPEGs) for the chosen crop. */
export async function makeAvatar(work: Working, crop: Crop): Promise<{ photo: string; thumb: string }> {
  return { photo: await jpeg(work, crop, 256, 0.86), thumb: await jpeg(work, crop, 96, 0.8) };
}
