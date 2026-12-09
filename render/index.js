// aerRender: the AER document renderer (see render.js). Private: only the AER answer job's service account can call it.
// POST { html, formats: ["pdf"|"png"|"jpg"|"text"], pdf: { format, landscape }, image: { width, height, full_page, scale, media, quality }, previews: 0-6 }
// -> { pdf, png, jpg (base64), previews (JPEG data URIs of the first PDF pages), text, pages, blocked, ms } or { error, code }.
import { copyFileSync, mkdirSync } from "node:fs";
import { onRequest } from "firebase-functions/v2/https";
import chromium from "@sparticuz/chromium";
import puppeteer from "puppeteer-core";
import { RenderError, launchArgs, render } from "./render.js";

chromium.setGraphicsMode = false;
const FONTS = ["DejaVuSans.ttf", "DejaVuSans-Bold.ttf"].map((f) => new URL(`./fonts/${f}`, import.meta.url).pathname);
let fontsReady = false;
async function launch() {
  const executablePath = await chromium.executablePath();
  // The bundled fontconfig reads /tmp/fonts (Open Sans ships there); add DejaVu Sans for symbols such as ✓ ° m³.
  if (!fontsReady) { try { mkdirSync("/tmp/fonts", { recursive: true }); for (const f of FONTS) copyFileSync(f, `/tmp/fonts/${f.split("/").pop()}`); } catch { /* fonts are optional */ } fontsReady = true; }
  return puppeteer.launch({ args: launchArgs(chromium.args), executablePath, headless: "shell", defaultViewport: null, protocolTimeout: 90_000 });
}

export const aerRender = onRequest({
  region: "us-central1", memory: "2GiB", cpu: 2, timeoutSeconds: 120, concurrency: 1, maxInstances: 4,
  serviceAccount: "aer-render@uniqenergy-de71c.iam.gserviceaccount.com", invoker: "private",
}, async (req, res) => {
  if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }
  try {
    const out = await render(req.body || {}, { launch });
    const json = { text: out.text, pages: out.pages ?? null, blocked: out.blocked, ms: out.ms, imageHeight: out.imageHeight ?? null, previews: out.previews || [], previewInk: out.previewInk || [] };
    for (const k of ["pdf", "png", "jpg"]) if (out[k]) json[k] = out[k].toString("base64");
    res.json(json);
  } catch (error) {
    const code = error instanceof RenderError ? error.code : "render_error";
    const message = error instanceof RenderError ? error.message : `The page could not be rendered: ${String(error?.message || "error").slice(0, 200)}`;
    if (!(error instanceof RenderError)) console.error("aerRender failed", String(error?.message || error).slice(0, 300));
    res.status(code === "bad_request" ? 400 : 422).json({ error: message, code });
  }
});
