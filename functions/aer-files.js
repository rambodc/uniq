// AER answer files built from query results: CSV, Excel (.xlsx), PDF reports, chart PNGs and map PNGs.
// Maps and charts are drawn as SVG from the numbers (coordinates, values) and rasterised with resvg. No generated art.
import { readFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";
import * as fontkit from "fontkit";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";

const FONT_DIR = new URL("./assets/fonts/", import.meta.url);
const FONTS = { regular: new URL("DejaVuSans.ttf", FONT_DIR).pathname, bold: new URL("DejaVuSans-Bold.ttf", FONT_DIR).pathname };
const INK = "#1d2433", MUTED = "#5b6475", GRID = "#e3e7ee", TARGET = "#d93b3b", APP = "#2f6fdf", PUBLIC = "#5b6475";
const PALETTE = ["#a45cf2", "#2f6fdf", "#e0822f", "#1f9d74", "#d93b3b", "#7a8394", "#c2499b", "#3aa5c9"];

export const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmt = (n) => (n === 0 ? "0" : Math.abs(n) >= 1000 ? Math.round(n).toLocaleString("en-US") : Math.abs(n) >= 10 ? n.toFixed(0) : Math.abs(n) >= 1 ? n.toFixed(1) : n.toFixed(2));

// Text is turned into glyph outlines (fontkit, bundled DejaVu fonts) before rasterising, so every server draws the same
// letters whatever fonts it has. resvg still gets the font files as a fallback.
let faces = null;
const face = (bold) => { faces ||= { regular: fontkit.openSync(FONTS.regular), bold: fontkit.openSync(FONTS.bold) }; return bold ? faces.bold : faces.regular; };
const unesc = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const attr = (attrs, name) => { const m = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs); return m ? m[1] : null; };
/** One <text> element as filled glyph paths: x, y, font-size, font-weight, fill, text-anchor and transform are honoured. */
export function textToPath(attrs, content) {
  const text = unesc(content);
  if (!text.trim()) return "";
  const font = face(attr(attrs, "font-weight") === "bold");
  const size = Number(attr(attrs, "font-size") || 16);
  const scale = size / font.unitsPerEm;
  const run = font.layout(text);
  const width = run.positions.reduce((w, p) => w + p.xAdvance, 0) * scale;
  const anchor = attr(attrs, "text-anchor");
  let x = Number(attr(attrs, "x") || 0) - (anchor === "middle" ? width / 2 : anchor === "end" ? width : 0);
  const y = Number(attr(attrs, "y") || 0);
  const parts = [];
  run.glyphs.forEach((glyph, i) => {
    const pos = run.positions[i];
    const d = glyph.path.toSVG();
    if (d) parts.push(`<path transform="translate(${(x + pos.xOffset * scale).toFixed(2)} ${(y - pos.yOffset * scale).toFixed(2)}) scale(${scale.toFixed(5)} ${(-scale).toFixed(5)})" d="${d}"/>`);
    x += pos.xAdvance * scale;
  });
  const transform = attr(attrs, "transform");
  return `<g fill="${attr(attrs, "fill") || "#000"}"${transform ? ` transform="${transform}"` : ""}>${parts.join("")}</g>`;
}
/** Width in px of a line of text in the bundled font. */
export const textWidth = (text, size, bold = false) => { const font = face(bold); return font.layout(String(text)).positions.reduce((w, p) => w + p.xAdvance, 0) * (size / font.unitsPerEm); };
export const outlineText = (svg) => svg.replace(/<text\b([^>]*)>([^<]*)<\/text>/g, (_, attrs, content) => textToPath(attrs, content));

export function svgToPng(svg, width) {
  svg = outlineText(svg);
  const resvg = new Resvg(svg, { fitTo: { mode: "width", value: width }, font: { fontFiles: [FONTS.regular, FONTS.bold], loadSystemFonts: false, defaultFontFamily: "DejaVu Sans" }, background: "#ffffff" });
  return Buffer.from(resvg.render().asPng());
}

/** A "nice" scale bar length in km for a map that spans `km` across. */
export function scaleKm(km) {
  const target = km / 4;
  const steps = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200];
  return steps.reduce((best, s) => (Math.abs(s - target) < Math.abs(best - target) ? s : best), steps[0]);
}

/**
 * Map PNG of a target well and its neighbours from coordinates. points: [{ label, lat, lon, role: "target" | "app" | "public", approx? }].
 * Equirectangular projection around the target (fine at well-pad scales), labels placed to avoid overlap, a km scale bar and north arrow.
 */
export function mapSvg({ title, subtitle = "", points, note = "" }) {
  const pts = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon)).slice(0, 60);
  if (!pts.length) throw new Error("The map needs points with lat and lon.");
  const center = pts.find((p) => p.role === "target") || pts[0];
  const kx = 111.32 * Math.cos((center.lat * Math.PI) / 180), ky = 111.2;
  const xy = pts.map((p) => ({ ...p, x: (p.lon - center.lon) * kx, y: (p.lat - center.lat) * ky }));
  const W = 1200, H = 900, top = 96, left = 40, right = 40, bottom = 110;
  // Centred on the target so the rings read as distance from it; the farthest well sets the extent.
  const cx = 0, cy = 0;
  const half = Math.max(0.25, ...xy.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y)))) * 1.18;
  const plotW = W - left - right, plotH = H - top - bottom;
  const scale = Math.min(plotW, plotH) / (2 * half);
  const sx = (x) => left + plotW / 2 + (x - cx) * scale, sy = (y) => top + plotH / 2 - (y - cy) * scale;
  const bar = scaleKm((plotW / scale));
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="DejaVu Sans">`, `<rect width="${W}" height="${H}" fill="#ffffff"/>`];
  parts.push(`<defs><clipPath id="plot"><rect x="${left}" y="${top}" width="${plotW}" height="${plotH}"/></clipPath></defs>`);
  parts.push(`<rect x="${left}" y="${top}" width="${plotW}" height="${plotH}" fill="#f7f8fb" stroke="${GRID}"/>`);
  // km grid
  const g0x = Math.floor((cx - plotW / 2 / scale) / bar) * bar, g0y = Math.floor((cy - plotH / 2 / scale) / bar) * bar;
  for (let gx = g0x; sx(gx) <= left + plotW; gx += bar) if (sx(gx) >= left) parts.push(`<line x1="${sx(gx).toFixed(1)}" y1="${top}" x2="${sx(gx).toFixed(1)}" y2="${top + plotH}" stroke="${GRID}"/>`);
  for (let gy = g0y; sy(gy) >= top; gy += bar) if (sy(gy) <= top + plotH) parts.push(`<line x1="${left}" y1="${sy(gy).toFixed(1)}" x2="${left + plotW}" y2="${sy(gy).toFixed(1)}" stroke="${GRID}"/>`);
  // distance rings around the target
  for (const r of [bar, bar * 2]) parts.push(`<circle clip-path="url(#plot)" cx="${sx(0).toFixed(1)}" cy="${sy(0).toFixed(1)}" r="${(r * scale).toFixed(1)}" fill="none" stroke="#d6c4f5" stroke-dasharray="6 6"/>`);
  // labels: greedy placement among 8 offsets, avoiding earlier labels and markers
  const boxes = xy.map((p) => ({ x0: sx(p.x) - 9, y0: sy(p.y) - 9, x1: sx(p.x) + 9, y1: sy(p.y) + 9 }));
  const hit = (b) => boxes.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0);
  const order = [...xy.keys()].sort((a, b) => (xy[a].role === "target" ? -1 : xy[b].role === "target" ? 1 : 0));
  const labels = [];
  for (const i of order) {
    const p = xy[i]; const text = `${p.approx ? "≈ " : ""}${String(p.label || "").slice(0, 46)}`; const w = Math.max(24, textWidth(text, 13, p.role === "target") + 12), h = 22;
    const px = sx(p.x), py = sy(p.y);
    const offs = [[12, -h - 4], [12, 6], [-w - 12, -h - 4], [-w - 12, 6], [-w / 2, -h - 16], [-w / 2, 16], [16, -h / 2], [-w - 16, -h / 2], [24, -h - 26], [-w - 24, 28]];
    let pick = null;
    for (const [dx, dy] of offs) { const b = { x0: px + dx, y0: py + dy, x1: px + dx + w, y1: py + dy + h }; if (b.x0 >= left && b.x1 <= left + plotW && b.y0 >= top && b.y1 <= top + plotH && !hit(b)) { pick = b; break; } }
    if (!pick) { const [dx, dy] = offs[0]; pick = { x0: Math.min(Math.max(px + dx, left), left + plotW - w), y0: Math.min(Math.max(py + dy, top), top + plotH - h), x1: 0, y1: 0 }; pick.x1 = pick.x0 + w; pick.y1 = pick.y0 + h; }
    boxes.push(pick); labels.push({ p, text, b: pick, px, py });
  }
  for (const l of labels) {
    const nearX = Math.max(l.b.x0, Math.min(l.px, l.b.x1)), nearY = Math.max(l.b.y0, Math.min(l.py, l.b.y1));
    parts.push(`<line x1="${l.px.toFixed(1)}" y1="${l.py.toFixed(1)}" x2="${nearX.toFixed(1)}" y2="${nearY.toFixed(1)}" stroke="#9aa3b2" stroke-width="1"/>`);
  }
  for (const p of xy) {
    const x = sx(p.x).toFixed(1), y = sy(p.y).toFixed(1);
    if (p.role === "target") parts.push(`<circle cx="${x}" cy="${y}" r="11" fill="${TARGET}" stroke="#fff" stroke-width="3"/><circle cx="${x}" cy="${y}" r="17" fill="none" stroke="${TARGET}" stroke-width="2"/>`);
    else parts.push(`<circle cx="${x}" cy="${y}" r="7.5" fill="${p.role === "app" ? APP : PUBLIC}" stroke="#fff" stroke-width="2"/>`);
  }
  for (const l of labels) {
    parts.push(`<rect x="${l.b.x0.toFixed(1)}" y="${l.b.y0.toFixed(1)}" width="${(l.b.x1 - l.b.x0).toFixed(1)}" height="${(l.b.y1 - l.b.y0).toFixed(1)}" rx="5" fill="#ffffff" fill-opacity="0.93" stroke="${l.p.role === "target" ? TARGET : GRID}"/>`);
    parts.push(`<text x="${(l.b.x0 + 5).toFixed(1)}" y="${(l.b.y0 + 15.5).toFixed(1)}" font-size="13" fill="${INK}" ${l.p.role === "target" ? 'font-weight="bold"' : ""}>${esc(l.text)}</text>`);
  }
  // title, legend, scale bar, north arrow
  parts.push(`<text x="${left}" y="44" font-size="26" font-weight="bold" fill="${INK}">${esc(String(title || "Wells map").slice(0, 80))}</text>`);
  if (subtitle) parts.push(`<text x="${left}" y="74" font-size="15" fill="${MUTED}">${esc(String(subtitle).slice(0, 140))}</text>`);
  const ly = H - 70;
  const legend = [[TARGET, "Target well"], [APP, "Our app wells"], [PUBLIC, "Public AER / Petrinex wells"]];
  let lx = left;
  for (const [c, t] of legend) { parts.push(`<circle cx="${lx + 8}" cy="${ly}" r="7" fill="${c}"/><text x="${lx + 22}" y="${ly + 5}" font-size="14" fill="${INK}">${esc(t)}</text>`); lx += 30 + t.length * 8.4; }
  const barPx = bar * scale, bx = W - right - barPx - 10, by = H - 72;
  parts.push(`<rect x="${bx}" y="${by}" width="${(barPx / 2).toFixed(1)}" height="8" fill="${INK}"/><rect x="${(bx + barPx / 2).toFixed(1)}" y="${by}" width="${(barPx / 2).toFixed(1)}" height="8" fill="#ffffff" stroke="${INK}"/>`);
  parts.push(`<text x="${bx}" y="${by + 26}" font-size="13" fill="${INK}">0</text><text x="${(bx + barPx).toFixed(1)}" y="${by + 26}" font-size="13" fill="${INK}" text-anchor="end">${bar < 1 ? `${Math.round(bar * 1000)} m` : `${bar} km`}</text>`);
  const nx = W - right - 26, ny = top + 16;
  parts.push(`<path d="M ${nx} ${ny} l 12 34 l -12 -9 l -12 9 z" fill="${INK}"/><text x="${nx}" y="${ny + 54}" font-size="15" font-weight="bold" text-anchor="middle" fill="${INK}">N</text>`);
  const foot = [note, xy.some((p) => p.approx) ? "≈ = location estimated from the legal land description." : "", `Dashed rings every ${bar < 1 ? `${Math.round(bar * 1000)} m` : `${bar} km`} from the target. Drawn from coordinates.`].filter(Boolean).join(" ");
  parts.push(`<text x="${left}" y="${H - 30}" font-size="13" fill="${MUTED}">${esc(foot.slice(0, 170))}</text>`);
  parts.push("</svg>");
  return parts.join("");
}

/** Line or bar chart PNG. x: labels; series: [{ name, values: number|null[] }]. */
export function chartSvg({ title, subtitle = "", kind = "line", x, series, yLabel = "" }) {
  const labels = (x || []).map((v) => String(v ?? "")).slice(0, 120);
  const ser = (series || []).slice(0, 8).map((s) => ({ name: String(s.name || ""), values: labels.map((_, i) => (Number.isFinite(Number(s.values?.[i])) && s.values?.[i] !== null && s.values?.[i] !== "" ? Number(s.values[i]) : null)) }));
  if (!labels.length || !ser.length) throw new Error("The chart needs x labels and at least one series.");
  const W = 1200, H = 720, left = 90, right = 30, top = 100, bottom = 120;
  const pw = W - left - right, ph = H - top - bottom;
  const all = ser.flatMap((s) => s.values).filter((v) => v != null);
  let max = Math.max(0, ...all), min = Math.min(0, ...all);
  if (max === min) max = min + 1;
  const stepRaw = (max - min) / 5, mag = 10 ** Math.floor(Math.log10(stepRaw)), step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= stepRaw) || stepRaw;
  max = Math.ceil(max / step) * step; min = Math.floor(min / step) * step;
  const yv = (v) => top + ph - ((v - min) / (max - min)) * ph;
  const band = pw / labels.length;
  const xc = (i) => left + band * (i + 0.5);
  const p = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="DejaVu Sans">`, `<rect width="${W}" height="${H}" fill="#fff"/>`];
  p.push(`<text x="${left}" y="44" font-size="26" font-weight="bold" fill="${INK}">${esc(String(title || "").slice(0, 80))}</text>`);
  if (subtitle) p.push(`<text x="${left}" y="74" font-size="15" fill="${MUTED}">${esc(String(subtitle).slice(0, 140))}</text>`);
  for (let v = min; v <= max + step / 2; v += step) p.push(`<line x1="${left}" y1="${yv(v).toFixed(1)}" x2="${left + pw}" y2="${yv(v).toFixed(1)}" stroke="${GRID}"/><text x="${left - 10}" y="${(yv(v) + 5).toFixed(1)}" font-size="13" fill="${MUTED}" text-anchor="end">${fmt(v)}</text>`);
  if (yLabel) p.push(`<text transform="translate(24 ${top + ph / 2}) rotate(-90)" font-size="14" fill="${MUTED}" text-anchor="middle">${esc(yLabel)}</text>`);
  const every = Math.ceil(labels.length / 14);
  labels.forEach((l, i) => { if (i % every === 0) p.push(`<text x="${xc(i).toFixed(1)}" y="${top + ph + 24}" font-size="13" fill="${MUTED}" text-anchor="middle">${esc(l.slice(0, 14))}</text>`); });
  if (kind === "bar") {
    const bw = Math.max(2, (band * 0.78) / ser.length);
    ser.forEach((s, si) => s.values.forEach((v, i) => { if (v == null) return; const x0 = left + band * i + band * 0.11 + si * bw; const y0 = Math.min(yv(v), yv(0)); p.push(`<rect x="${x0.toFixed(1)}" y="${y0.toFixed(1)}" width="${(bw - 1).toFixed(1)}" height="${Math.abs(yv(v) - yv(0)).toFixed(1)}" fill="${PALETTE[si % PALETTE.length]}"/>`); }));
  } else {
    ser.forEach((s, si) => {
      const c = PALETTE[si % PALETTE.length]; let d = ""; let pen = false;
      s.values.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? "L" : "M"}${xc(i).toFixed(1)} ${yv(v).toFixed(1)} `; pen = true; });
      p.push(`<path d="${d}" fill="none" stroke="${c}" stroke-width="3" stroke-linejoin="round"/>`);
      s.values.forEach((v, i) => { if (v != null) p.push(`<circle cx="${xc(i).toFixed(1)}" cy="${yv(v).toFixed(1)}" r="4" fill="${c}"/>`); });
    });
  }
  p.push(`<line x1="${left}" y1="${yv(0).toFixed(1)}" x2="${left + pw}" y2="${yv(0).toFixed(1)}" stroke="${INK}"/>`);
  let lx = left;
  ser.forEach((s, si) => { const t = s.name.slice(0, 40); p.push(`<rect x="${lx}" y="${H - 56}" width="16" height="16" rx="3" fill="${PALETTE[si % PALETTE.length]}"/><text x="${lx + 22}" y="${H - 43}" font-size="14" fill="${INK}">${esc(t)}</text>`); lx += 40 + t.length * 8.4; });
  p.push("</svg>");
  return p.join("");
}

const argb = (v) => {
  const s = String(v || "").trim();
  const m = /^#?([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(s) || /^#?([0-9a-fA-F]{3})$/.exec(s);
  if (!m) return null;
  const hex = m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1];
  return `FF${hex.toUpperCase()}`;
};
const fill = (color) => (argb(color) ? { type: "pattern", pattern: "solid", fgColor: { argb: argb(color) } } : undefined);
/** Excel workbook. sheets: [{ name, columns, rows, style? }]; style (all optional, chosen by Grok): header_fill, header_font_color,
 *  header_bold, font, font_size, column_widths (list or {column: width}), zebra_fill, number_formats {column: format},
 *  freeze_header, autofilter, title, title_fill, title_font_color, tab_color, border_color. */
export async function buildXlsx(sheets) {
  const book = new ExcelJS.Workbook();
  book.creator = "UniqEnergy AER";
  const used = new Set();
  for (const s of sheets.slice(0, 10)) {
    const st = s.style && typeof s.style === "object" ? s.style : {};
    let name = String(s.name || "Data").replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31) || "Data";
    while (used.has(name)) name = `${name.slice(0, 28)} ${used.size}`;
    used.add(name);
    const title = typeof st.title === "string" && st.title.trim() ? st.title.trim().slice(0, 200) : "";
    const headerRow = title ? 2 : 1;
    const sheet = book.addWorksheet(name, { views: st.freeze_header === false ? [] : [{ state: "frozen", ySplit: headerRow }], ...(argb(st.tab_color) ? { properties: { tabColor: { argb: argb(st.tab_color) } } } : {}) });
    const font = { ...(typeof st.font === "string" && /^[\w .-]{2,40}$/.test(st.font) ? { name: st.font } : {}), ...(Number(st.font_size) >= 6 && Number(st.font_size) <= 36 ? { size: Number(st.font_size) } : {}) };
    if (title) {
      sheet.addRow([title]);
      const r = sheet.getRow(1);
      r.font = { ...font, bold: true, size: (font.size || 11) + 3, ...(argb(st.title_font_color) ? { color: { argb: argb(st.title_font_color) } } : {}) };
      r.height = 24;
      if (s.columns.length > 1) sheet.mergeCells(1, 1, 1, s.columns.length);
      if (fill(st.title_fill)) r.getCell(1).fill = fill(st.title_fill);
      r.getCell(1).alignment = { vertical: "middle" };
    }
    sheet.addRow(s.columns);
    const head = sheet.getRow(headerRow);
    head.font = { ...font, bold: st.header_bold !== false, ...(argb(st.header_font_color) ? { color: { argb: argb(st.header_font_color) } } : {}) };
    if (fill(st.header_fill)) s.columns.forEach((_, i) => { head.getCell(i + 1).fill = fill(st.header_fill); });
    head.alignment = { vertical: "middle", wrapText: true };
    for (const r of s.rows) sheet.addRow(r.map((v) => (v == null ? null : v)));
    const border = argb(st.border_color) ? { style: "thin", color: { argb: argb(st.border_color) } } : null;
    const zebra = fill(st.zebra_fill);
    if (Object.keys(font).length || zebra || border) {
      for (let i = 0; i < s.rows.length; i++) {
        const row = sheet.getRow(headerRow + 1 + i);
        if (Object.keys(font).length) row.font = font;
        if (zebra || border) for (let c = 1; c <= s.columns.length; c++) { const cell = row.getCell(c); if (zebra && i % 2 === 1) cell.fill = zebra; if (border) cell.border = { top: border, bottom: border, left: border, right: border }; }
      }
      if (border) for (let c = 1; c <= s.columns.length; c++) head.getCell(c).border = { top: border, bottom: border, left: border, right: border };
    }
    const widths = st.column_widths;
    s.columns.forEach((c, i) => {
      const given = Array.isArray(widths) ? widths[i] : widths && typeof widths === "object" ? widths[c] : null;
      const auto = Math.min(50, Math.max(String(c).length, ...s.rows.slice(0, 200).map((r) => String(r[i] ?? "").length)) + 2);
      sheet.getColumn(i + 1).width = Number(given) > 0 ? Math.min(120, Number(given)) : auto;
      const fmtStr = st.number_formats && typeof st.number_formats === "object" ? st.number_formats[c] : null;
      if (typeof fmtStr === "string" && fmtStr.length <= 40 && !/[$€£¥]/.test(fmtStr)) sheet.getColumn(i + 1).numFmt = fmtStr;
    });
    if (s.rows.length && st.autofilter !== false) sheet.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: headerRow, column: s.columns.length } };
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}

/** PDF report: title, the answer text, its tables and images (maps, charts). */
export function buildPdf({ title, subtitle = "", text = "", tables = [], images = [], sources = [] }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "LETTER", margin: 50, info: { Title: String(title || "AER report"), Author: "UniqEnergy AER" } });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c)); doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject);
    doc.registerFont("R", FONTS.regular); doc.registerFont("B", FONTS.bold);
    const width = doc.page.width - 100;
    doc.font("B").fontSize(18).fillColor(INK).text(String(title || "AER report"), { width });
    doc.font("R").fontSize(10).fillColor(MUTED).text([subtitle, `UniqEnergy AER · ${new Date().toLocaleDateString("en-CA", { timeZone: "America/Edmonton" })}`].filter(Boolean).join(" · "), { width });
    doc.moveDown();
    if (text) doc.font("R").fontSize(11).fillColor(INK).text(String(text), { width, lineGap: 2 });
    for (const img of images) {
      doc.moveDown();
      if (doc.y > doc.page.height - 360) doc.addPage();
      if (img.title) doc.font("B").fontSize(12).fillColor(INK).text(img.title, { width });
      doc.image(img.png, { fit: [width, 340], align: "center" });
      doc.y += 4;
    }
    for (const t of tables) {
      doc.moveDown();
      if (doc.y > doc.page.height - 120) doc.addPage();
      if (t.title) doc.font("B").fontSize(12).fillColor(INK).text(t.title, { width });
      const cols = t.columns.length; const cw = width / cols; const fs = cols > 8 ? 7 : cols > 5 ? 8 : 9;
      const row = (cells, bold) => {
        const h = Math.max(...cells.map((c) => doc.font(bold ? "B" : "R").fontSize(fs).heightOfString(String(c ?? "—"), { width: cw - 4 }))) + 6;
        if (doc.y + h > doc.page.height - 50) doc.addPage();
        const y = doc.y;
        if (bold) doc.rect(50, y, width, h).fill("#f1ecfb");
        cells.forEach((c, i) => doc.font(bold ? "B" : "R").fontSize(fs).fillColor(INK).text(String(c ?? "—"), 52 + i * cw, y + 3, { width: cw - 4 }));
        doc.moveTo(50, y + h).lineTo(50 + width, y + h).strokeColor(GRID).lineWidth(0.5).stroke();
        doc.x = 50; doc.y = y + h;
      };
      row(t.columns, true);
      for (const r of t.rows.slice(0, 500)) row(r, false);
      if (t.note) { doc.moveDown(0.3); doc.font("R").fontSize(9).fillColor(MUTED).text(t.note, 50, doc.y, { width }); }
    }
    if (sources.length) { doc.moveDown(); doc.font("R").fontSize(9).fillColor(MUTED).text(`Sources: ${sources.map((s) => s.name + (s.asOf ? ` (${s.asOf})` : "")).join("; ")}`, 50, doc.y, { width }); }
    doc.end();
  });
}

export const CONTENT_TYPES = { csv: "text/csv; charset=utf-8", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", html: "text/html; charset=utf-8" };
export const fontPaths = () => FONTS;
export const fontBytes = () => readFileSync(FONTS.regular).length;
