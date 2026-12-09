/* global document */
// AER document renderer: turns the HTML/CSS that Grok writes into PDF, PNG or JPG with headless Chromium.
// It runs as its own function (aerRender, codebase "render") under a service account with no roles, with no secrets and
// none of the app's code, so a page can never reach Firestore, Storage, secrets or env values.
// Network: the page may load only inline content, data:/blob: URIs and GET requests to a short list of CDNs (web fonts and
// chart libraries). Everything else, including the metadata server, IP addresses, other hosts, WebSockets, workers and
// frames, is blocked three ways: Chromium host-resolver rules, a Content-Security-Policy header on the page, and request
// interception. Scripts get a fixed time budget; the whole render is killed if it runs over. Output sizes are capped.

export const ALLOWED_HOSTS = Object.freeze(["fonts.googleapis.com", "fonts.gstatic.com", "cdn.jsdelivr.net", "unpkg.com", "cdnjs.cloudflare.com"]);
export const DOC_URL = "https://document.aer-render.invalid/";
export const LIMITS = Object.freeze({
  htmlBytes: 8 * 1024 * 1024, requests: 150, settleMs: 12_000, readyMs: 10_000, totalMs: 75_000,
  pdfBytes: 20 * 1024 * 1024, imageBytes: 15 * 1024 * 1024, pages: 80, text: 400_000, minWidth: 320, maxWidth: 2400, maxHeight: 16_000, maxPixels: 48e6,
});
const CDN = ALLOWED_HOSTS.filter((h) => !h.startsWith("fonts.")).map((h) => `https://${h}`).join(" ");
export const CSP = [
  "default-src 'none'",
  `script-src 'unsafe-inline' 'unsafe-eval' ${CDN}`,
  `style-src 'unsafe-inline' https://fonts.googleapis.com ${CDN}`,
  `font-src data: https://fonts.gstatic.com ${CDN}`,
  "img-src data: blob:",
  "media-src data: blob:",
  "connect-src 'none'",
  "worker-src 'none'",
  "frame-src 'none'",
  "child-src 'none'",
  "object-src 'none'",
  "manifest-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/** Chromium flags: the package defaults minus the ones that weaken the page sandbox, plus DNS only for the allowed CDNs. */
export function launchArgs(base = []) {
  const unsafe = /^--(disable-web-security|allow-running-insecure-content|disable-site-isolation-trials|enable-features=SharedArrayBuffer|remote-debugging-port|remote-debugging-address)/;
  const args = base.filter((a) => !unsafe.test(a)).map((a) => (a.startsWith("--disable-features=") ? a.replace(/,?(IsolateOrigins|site-per-process)/g, "").replace("=,", "=") : a)).filter((a) => a !== "--disable-features=");
  return [...args, `--host-resolver-rules=MAP * ~NOTFOUND, ${ALLOWED_HOSTS.map((h) => `EXCLUDE ${h}`).join(", ")}`, "--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-first-run", "--mute-audio", "--block-new-web-contents", "--deny-permission-prompts"];
}

/** Whether the page may make this request: the document itself, data/blob URIs, or a GET to an allowed CDN over https. */
export function allowRequest(url, method = "GET") {
  if (url === DOC_URL) return true;
  if (/^(data|blob):/i.test(url)) return true;
  let u;
  try { u = new URL(url); } catch { return false; }
  return method === "GET" && u.protocol === "https:" && !u.port && !u.username && !u.password && ALLOWED_HOSTS.includes(u.hostname);
}

// Page previews: a second, trusted page (our own HTML, no Grok content) rasterises the finished PDF with pdf.js, so Grok
// can look at its real pages and fix the design. pdf.js is served from this package by request interception.
const PDFJS_ORIGIN = "https://pdfjs.aer-render.invalid";
let pdfjsFiles = null;
async function pdfjsFile(name) {
  if (!pdfjsFiles) {
    const { readFile } = await import("node:fs/promises");
    const dir = new URL("./node_modules/pdfjs-dist/build/", import.meta.url);
    pdfjsFiles = { "pdf.min.mjs": await readFile(new URL("pdf.min.mjs", dir)), "pdf.worker.min.mjs": await readFile(new URL("pdf.worker.min.mjs", dir)) };
  }
  return pdfjsFiles[name] || null;
}
/** [{ url: JPEG data URI, ink: 0-1 }] for the first `pages` pages of a PDF, each `width` px wide. */
export async function pdfPreviews(browser, pdf, { pages = 4, width = 760, quality = 0.72 } = {}) {
  const page = await browser.newPage();
  try {
    await page.setRequestInterception(true);
    page.on("request", async (r) => {
      const url = r.url();
      if (url === `${PDFJS_ORIGIN}/view.html`) return r.respond({ status: 200, contentType: "text/html", body: "<!doctype html><html><body></body></html>" }).catch(() => {});
      if (url.startsWith(`${PDFJS_ORIGIN}/`)) {
        const body = await pdfjsFile(url.slice(PDFJS_ORIGIN.length + 1));
        if (body) return r.respond({ status: 200, contentType: "text/javascript", body }).catch(() => {});
      }
      if (/^(data|blob):/.test(url)) return r.continue().catch(() => {});
      return r.abort("blockedbyclient").catch(() => {});
    });
    await page.goto(`${PDFJS_ORIGIN}/view.html`, { waitUntil: "load", timeout: 10_000 });
    return await page.evaluate(async (b64, origin, max, w, q) => {
      const pdfjs = await import(`${origin}/pdf.min.mjs`);
      pdfjs.GlobalWorkerOptions.workerSrc = `${origin}/pdf.worker.min.mjs`;
      const data = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
      const out = [];
      for (let i = 1; i <= Math.min(max, doc.numPages); i++) {
        const p = await doc.getPage(i);
        const base = p.getViewport({ scale: 1 });
        const viewport = p.getViewport({ scale: w / base.width });
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
        await p.render({ canvasContext: canvas.getContext("2d"), viewport, canvas }).promise;
        // Ink: share of pixels that differ clearly from the page's corner colour, so near-blank pages can be flagged.
        const ctx = canvas.getContext("2d");
        const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        const [r0, g0, b0] = [px[0], px[1], px[2]];
        let ink = 0, n = 0;
        for (let k = 0; k < px.length; k += 4 * 7) { n++; if (Math.abs(px[k] - r0) + Math.abs(px[k + 1] - g0) + Math.abs(px[k + 2] - b0) > 60) ink++; }
        out.push({ url: canvas.toDataURL("image/jpeg", q), ink: n ? ink / n : 0 });
      }
      return out;
    }, pdf.toString("base64"), PDFJS_ORIGIN, pages, width, quality);
  } finally {
    await page.close().catch(() => {});
  }
}

export class RenderError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const PDF_FORMATS = ["Letter", "Legal", "Tabloid", "Ledger", "A0", "A1", "A2", "A3", "A4", "A5", "A6"];
const int = (v, lo, hi, fallback) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback; };
/** Checks and normalises one render request. Throws RenderError("bad_request"). */
export function parseRequest(body, limits = LIMITS) {
  const html = typeof body?.html === "string" ? body.html : "";
  if (!html.trim()) throw new RenderError("bad_request", "html is required.");
  if (Buffer.byteLength(html) > limits.htmlBytes) throw new RenderError("bad_request", `The HTML is over ${Math.round(limits.htmlBytes / 1024 / 1024)} MB.`);
  const formats = [...new Set((Array.isArray(body.formats) ? body.formats : ["pdf"]).map((f) => String(f).toLowerCase()).map((f) => (f === "jpeg" ? "jpg" : f)))].filter((f) => ["pdf", "png", "jpg", "text"].includes(f));
  if (!formats.length) throw new RenderError("bad_request", "formats must include pdf, png, jpg or text.");
  const p = body.pdf || {};
  const pdf = { format: PDF_FORMATS.find((f) => f.toLowerCase() === String(p.format || "").toLowerCase()) || "Letter", landscape: p.landscape === true, preferCSSPageSize: p.prefer_css_page_size !== false };
  const i = body.image || {};
  const width = int(i.width, limits.minWidth, limits.maxWidth, 1240);
  const scale = [1, 1.5, 2].includes(Number(i.scale)) ? Number(i.scale) : 1;
  const image = { width, height: i.height ? int(i.height, 200, limits.maxHeight, 1600) : null, fullPage: i.full_page !== false, scale, media: i.media === "print" ? "print" : "screen", quality: int(i.quality, 40, 100, 90) };
  const previews = Math.round(Math.min(6, Math.max(0, Number(body.previews) || 0)));
  return { html, formats, pdf, image, previews };
}

/** Counts the pages in a Chromium PDF. */
export const pdfPages = (buf) => (buf.toString("latin1").match(/\/Type\s*\/Page(?![s\w])/g) || []).length;

/**
 * Renders one request. deps.launch() -> a puppeteer Browser. Returns { pdf?, png?, jpg? (Buffers), text, pages, blocked: [hosts], ms }.
 */
export async function render(body, { launch, limits = LIMITS, now = Date.now }) {
  const req = parseRequest(body, limits);
  const started = now();
  const browser = await launch();
  let timer;
  const killed = new Promise((_, reject) => {
    timer = setTimeout(() => {
      try { browser.process()?.kill("SIGKILL"); } catch { /* already gone */ }
      reject(new RenderError("timeout", `Rendering took over ${Math.round(limits.totalMs / 1000)} s and was stopped (a script may loop or wait forever).`));
    }, limits.totalMs);
  });
  const blocked = new Set();
  try {
    return await Promise.race([killed, (async () => {
      const page = await browser.newPage();
      await page.setJavaScriptEnabled(true);
      await page.setUserAgent("UniqEnergyAER-Render/1.0 (+https://uniqenergy.com)");
      let count = 0;
      await page.setRequestInterception(true);
      page.on("request", (r) => {
        const url = r.url();
        if (url === DOC_URL && r.isNavigationRequest()) {
          r.respond({ status: 200, contentType: "text/html; charset=utf-8", headers: { "Content-Security-Policy": CSP, "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" }, body: req.html }).catch(() => {});
          return;
        }
        count++;
        if (count > limits.requests || !allowRequest(url, r.method()) || (r.isNavigationRequest() && r.frame() === page.mainFrame())) {
          try { blocked.add(new URL(url).host || url.slice(0, 40)); } catch { blocked.add(url.slice(0, 40)); }
          r.abort("blockedbyclient").catch(() => {});
          return;
        }
        r.continue().catch(() => {});
      });
      page.on("popup", (p) => p.close().catch(() => {}));
      await page.setViewport({ width: req.image.width, height: req.image.height || 1600, deviceScaleFactor: req.image.scale });
      await page.goto(DOC_URL, { waitUntil: "load", timeout: limits.settleMs }).catch((error) => { if (!/timeout/i.test(String(error?.message))) throw error; });
      await page.waitForNetworkIdle({ idleTime: 400, timeout: limits.settleMs }).catch(() => {});
      await page.evaluate(() => document.fonts?.ready?.then(() => true)).catch(() => {});
      // A page that sets window.AER_READY = false gets up to readyMs to set it to true (e.g. after drawing charts).
      await page.waitForFunction("window.AER_READY !== false", { timeout: limits.readyMs, polling: 100 }).catch(() => {});
      const out = { blocked: [...blocked].slice(0, 20) };
      out.text = String(await page.evaluate(() => document.body?.innerText || "")).slice(0, limits.text);
      if (req.formats.includes("pdf")) {
        await page.emulateMediaType("print");
        const pdf = Buffer.from(await page.pdf({ printBackground: true, format: req.pdf.format, landscape: req.pdf.landscape, preferCSSPageSize: req.pdf.preferCSSPageSize, timeout: 45_000 }));
        out.pages = pdfPages(pdf);
        if (out.pages > limits.pages) throw new RenderError("too_big", `The PDF has ${out.pages} pages; the limit is ${limits.pages}.`);
        if (pdf.length > limits.pdfBytes) throw new RenderError("too_big", "The PDF is over 20 MB.");
        out.pdf = pdf;
        if (req.previews) {
          const shots = await pdfPreviews(browser, pdf, { pages: req.previews }).catch(() => []);
          out.previews = shots.map((s) => s.url);
          out.previewInk = shots.map((s) => Math.round(s.ink * 1000) / 1000);
        }
      }
      for (const kind of req.formats.filter((f) => f === "png" || f === "jpg")) {
        await page.emulateMediaType(req.image.media);
        const height = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight));
        const full = req.image.fullPage && !req.image.height;
        const h = full ? Math.min(height, limits.maxHeight) : req.image.height || 1600;
        if (req.image.width * h * req.image.scale ** 2 > limits.maxPixels) throw new RenderError("too_big", "The image would be too large; use a smaller width, scale or height.");
        const shot = Buffer.from(await page.screenshot({ type: kind === "jpg" ? "jpeg" : "png", ...(kind === "jpg" ? { quality: req.image.quality } : {}), clip: { x: 0, y: 0, width: req.image.width, height: h }, captureBeyondViewport: true }));
        if (shot.length > limits.imageBytes) throw new RenderError("too_big", "The image is over 15 MB.");
        out[kind] = shot;
        out.imageHeight = h;
      }
      out.ms = now() - started;
      return out;
    })()]);
  } finally {
    clearTimeout(timer);
    await browser.close().catch(() => {});
  }
}
