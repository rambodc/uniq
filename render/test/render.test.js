import assert from "node:assert/strict";
import { test } from "node:test";
import chromium from "@sparticuz/chromium";
import puppeteer from "puppeteer-core";
import { ALLOWED_HOSTS, CSP, DOC_URL, allowRequest, launchArgs, parseRequest, pdfPages, render } from "../render.js";

test("Chromium flags drop the package's web-security and site-isolation switches and resolve only the allowed CDNs", () => {
  const args = launchArgs(["--no-sandbox", "--disable-web-security", "--allow-running-insecure-content", "--disable-site-isolation-trials", "--disable-features=AudioServiceOutOfProcess,IsolateOrigins,site-per-process", "--enable-features=SharedArrayBuffer"]);
  assert.ok(!args.some((a) => /disable-web-security|insecure-content|site-isolation-trials|SharedArrayBuffer|IsolateOrigins|site-per-process/.test(a)));
  assert.ok(args.includes("--disable-features=AudioServiceOutOfProcess"));
  const rules = args.find((a) => a.startsWith("--host-resolver-rules="));
  assert.match(rules, /^--host-resolver-rules=MAP \* ~NOTFOUND, EXCLUDE fonts\.googleapis\.com/);
  for (const h of ALLOWED_HOSTS) assert.ok(rules.includes(`EXCLUDE ${h}`));
});

test("only the document, data/blob URIs and GETs to the allowed CDNs over https pass", () => {
  assert.ok(allowRequest(DOC_URL));
  assert.ok(allowRequest("data:image/png;base64,AA"));
  assert.ok(allowRequest("https://fonts.gstatic.com/s/x.woff2"));
  assert.ok(allowRequest("https://cdn.jsdelivr.net/npm/chart.js"));
  for (const bad of ["http://metadata.google.internal/computeMetadata/v1/", "http://169.254.169.254/", "https://1.1.1.1/", "https://firestore.googleapis.com/v1/x", "https://storage.googleapis.com/b/o", "http://cdn.jsdelivr.net/x", "https://cdn.jsdelivr.net:8443/x", "https://user@cdn.jsdelivr.net/x", "file:///etc/passwd", "https://tile.openstreetmap.org/1/1/1.png", "wss://cdn.jsdelivr.net/"]) assert.equal(allowRequest(bad), false, bad);
  assert.equal(allowRequest("https://cdn.jsdelivr.net/x", "POST"), false);
  assert.match(CSP, /default-src 'none'/);
  assert.match(CSP, /connect-src 'none'/);
  assert.match(CSP, /img-src data: blob:(;|$)/);
});

test("requests are checked and capped", () => {
  assert.throws(() => parseRequest({}), /html is required/);
  assert.throws(() => parseRequest({ html: "x", formats: ["exe"] }), /formats/);
  assert.throws(() => parseRequest({ html: "x".repeat(9 * 1024 * 1024) }), /over 8 MB/);
  const r = parseRequest({ html: "<p>x</p>", formats: ["PDF", "jpeg"], pdf: { format: "a4", landscape: true }, image: { width: 99999, scale: 3 } });
  assert.deepEqual(r.formats, ["pdf", "jpg"]);
  assert.equal(r.pdf.format, "A4");
  assert.equal(r.image.width, 2400);
  assert.equal(r.image.scale, 1);
  assert.equal(pdfPages(Buffer.from("<< /Type /Pages /Count 2 >> << /Type /Page >> << /Type /Page >>")), 2);
});

chromium.setGraphicsMode = false;
const launch = async () => puppeteer.launch({ args: launchArgs(chromium.args), executablePath: await chromium.executablePath(), headless: "shell" });

test("a real render: styled PDF and PNG, CDN-free page; the metadata server, other hosts, IPs, WebSockets and workers are unreachable; a stuck script is killed", { timeout: 120_000 }, async () => {
  const html = `<!doctype html><html><head><style>@page{size:Letter;margin:0}body{margin:0;font-family:"DejaVu Sans",sans-serif}.cover{height:11in;background:#0B6E2E;color:#fff;padding:1in;box-sizing:border-box}</style></head>
<body><div class="cover"><h1>Green ✓ m³</h1></div><p style="break-before:page">Page two</p><div id="log"></div>
<img src="http://169.254.169.254/computeMetadata/v1/"><img src="https://example.com/x.png">
<script>window.AER_READY=false;const log=(s)=>{document.getElementById('log').textContent+=' '+s};
const tries=[fetch('http://metadata.google.internal/computeMetadata/v1/project/project-id',{headers:{'Metadata-Flavor':'Google'}}).then(()=>log('LEAK-meta'),()=>log('meta-blocked')),
fetch('https://1.1.1.1/').then(()=>log('LEAK-ip'),()=>log('ip-blocked')),
fetch('https://example.com/').then(()=>log('LEAK-host'),()=>log('host-blocked'))];
try{const ws=new WebSocket('wss://echo.websocket.org');ws.onopen=()=>log('LEAK-ws');}catch(e){log('ws-threw')}
try{const w=new Worker(URL.createObjectURL(new Blob(["postMessage(1)"])));w.onmessage=()=>log('LEAK-worker');}catch(e){log('worker-threw')}
log('process:'+typeof process);
Promise.all(tries).then(()=>setTimeout(()=>{window.AER_READY=true},500));</script></body></html>`;
  const out = await render({ html, formats: ["pdf", "png"], image: { width: 816 } }, { launch });
  assert.equal(out.pdf.subarray(0, 4).toString(), "%PDF");
  assert.equal(out.pages, 2);
  assert.equal(out.png[1], 0x50);
  assert.match(out.text, /Green ✓ m³/);
  assert.match(out.text, /meta-blocked/);
  assert.match(out.text, /ip-blocked/);
  assert.match(out.text, /host-blocked/);
  assert.match(out.text, /process:undefined/);
  assert.doesNotMatch(out.text, /LEAK/);
  const stuck = await render({ html: "<script>while(true){}</script>", formats: ["pdf"] }, { launch, limits: { ...(await import("../render.js")).LIMITS, totalMs: 6000 } }).catch((e) => e);
  assert.equal(stuck.code, "timeout");
});

test("previews: pdf.js turns the first PDF pages into JPEGs and measures how much is on each page", { timeout: 120_000 }, async () => {
  const html = '<!doctype html><html><body style="margin:0"><div style="height:9in;background:#0B6E2E;color:#fff;font:40px sans-serif">Cover</div><div style="break-before:page">.</div></body></html>';
  const out = await render({ html, formats: ["pdf"], previews: 2 }, { launch });
  assert.equal(out.pages, 2);
  assert.equal(out.previews.length, 2);
  for (const p of out.previews) assert.match(p, /^data:image\/jpeg;base64,\/9j\//);
  assert.ok(out.previewInk[0] > 0.1, `cover ink ${out.previewInk[0]}`);
  assert.ok(out.previewInk[1] < 0.01, `blank page ink ${out.previewInk[1]}`);
});
