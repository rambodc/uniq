// Template 1 (Standard Mud Program) page renderer, shared by the browser (page previews) and Cloud Functions (the PDF).
// Pure: takes the program's values plus live facts and returns HTML strings. Every text value is escaped. The pages never
// mention Grok or where the information came from, and call the operator's own wells "UniqEnergy wells".
import { TEMPLATE_1, cleanLayout, fmtDate, km, pageTitleOf, productKey, visiblePages } from "./wellplanner.js";

const PW = 816, PH = 1056;
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const n0 = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? "—" : Math.round(Number(v)).toLocaleString("en-US"));
const n1 = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? "—" : Number(v).toLocaleString("en-US", { maximumFractionDigits: 1 }));
const money = (v) => (v == null || !Number.isFinite(v) ? "—" : "$" + Math.round(v).toLocaleString("en-US"));
const TOC = TEMPLATE_1.pages.map((p) => p.title);
const TONES = ["#e6ded0", "#d6ccb9", "#c4b79f", "#b9ac95", "#a89a82", "#998b74", "#8a7c66", "#7d705c", "#6f6352", "#62574a"];
const SW = ["#d6ccb9", "#b9ac95", "#998b74", "#6f6352", "#5a4f45"];

export const REPORT_CSS = '@page{size:8.5in 11in;margin:0}*{box-sizing:border-box;margin:0;padding:0}' +
 '.wpr{font-family:"IBM Plex Sans",system-ui,sans-serif;color:#1f2326;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
 '.wpr .page{width:816px;height:1056px;position:relative;overflow:hidden;background:#fff;page-break-after:always;break-after:page}' +
 '.wpr .hdr{position:absolute;left:40px;right:40px;top:22px;height:40px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid rgba(31,35,38,.12);padding-bottom:8px}' +
 '.wpr .hdr img{height:34px}.wpr .hdr .r{font-size:9px;color:#6b6f72;text-align:right;line-height:1.45}.wpr .hdr .r b{color:#1f2326;font-weight:600}' +
 '.wpr .ftr{position:absolute;left:40px;right:40px;bottom:20px;display:flex;justify-content:space-between;font-size:8px;color:#7b7f82;border-top:1px solid rgba(31,35,38,.10);padding-top:7px}' +
 '.wpr .body{position:absolute;left:40px;right:40px;top:84px;bottom:52px;display:flex;flex-direction:column;gap:14px}' +
 '.wpr .eyebrow{font-size:9px;letter-spacing:.16em;text-transform:uppercase;color:#8a7a68;font-weight:600}' +
 '.wpr h1{font-weight:300;font-size:34px;letter-spacing:-.01em;line-height:1.1;margin-top:8px}.wpr h2{font-weight:300;font-size:24px;line-height:1.15;margin-top:6px}' +
 '.wpr h3{font-size:9px;letter-spacing:.14em;text-transform:uppercase;color:#6b6f72;font-weight:600;margin-bottom:9px;display:flex;justify-content:space-between;align-items:baseline}' +
 '.wpr h3 em{font-style:normal;letter-spacing:.02em;text-transform:none;color:#8b8f92;font-weight:400}' +
 '.wpr p.lead{font-size:11.5px;line-height:1.6;color:#3a3f42;max-width:600px;margin-top:8px;white-space:pre-line}' +
 '.wpr .card{background:#fff;border:1px solid #e3e5e7;border-radius:6px;padding:16px 18px}' +
 '.wpr .glass{background:#fff;border:1px solid #e3e5e7;border-radius:6px;padding:16px 18px}' +
 '.wpr table{border-collapse:collapse;width:100%;font-size:9.8px}.wpr td,.wpr th{padding:5px 6px 5px 0;border-bottom:1px solid rgba(31,35,38,.08);text-align:left;font-weight:400;vertical-align:top}' +
 '.wpr th{background:#f1f2f3;font-size:8.3px;color:#5d6266;font-weight:600;letter-spacing:.04em;border-bottom:1px solid rgba(31,35,38,.2)}' +
 '.wpr td.n,.wpr th.n{text-align:right;font-family:"IBM Plex Mono",ui-monospace,monospace;font-size:9.3px;white-space:nowrap}.wpr th.n{font-family:inherit;font-size:8.3px}' +
 '.wpr tr:last-child td{border-bottom:0}.wpr tr.tot td{border-top:1px solid rgba(31,35,38,.3);font-weight:600}' +
 '.wpr .figs{display:flex;border-top:1px solid rgba(31,35,38,.16)}.wpr .fig{padding:10px 22px 0 0;margin-right:22px;border-right:1px solid rgba(31,35,38,.12)}.wpr .fig:last-child{border-right:0}' +
 '.wpr .fig .v{font-size:20px;font-weight:300}.wpr .fig .l{font-size:9px;color:#6b6f72;margin-top:2px}' +
 '.wpr .kv{display:grid;grid-template-columns:110px 1fr;font-size:10px}.wpr .kv div{padding:5px 0;border-bottom:1px solid rgba(31,35,38,.07)}.wpr .kv div:nth-child(odd){color:#5d6266;background:#f6f7f7;padding-left:6px}' +
 '.wpr .pill{display:inline-block;font-size:8px;padding:2px 6px;border-radius:999px;border:1px solid rgba(31,35,38,.2);color:#4a4e51}' +
 '.wpr .risk-High{background:#5a4f45;color:#fff;border-color:#5a4f45}.wpr .risk-Medium{background:#d9cfbf;border-color:#d9cfbf}.wpr .risk-Low{background:#fff}' +
 '.wpr ul.pr{list-style:none;font-size:10px;line-height:1.5;color:#33373a}.wpr ul.pr li{padding-left:12px;position:relative;margin-bottom:3px}' +
 '.wpr ul.pr li:before{content:"";position:absolute;left:0;top:6px;width:5px;height:1px;background:#8a7a68}' +
 '.wpr .ex{display:inline-block;font-size:9px;font-weight:700;letter-spacing:.16em;color:#9a5b2e;border:1.5px solid #9a5b2e;padding:4px 9px;border-radius:3px}' +
 '.wpr .toc div{display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid rgba(31,35,38,.07);font-size:11px}.wpr .toc span.n{font-family:"IBM Plex Mono",monospace;color:#8b8f92;font-size:10px}' +
 '.wpr .grid2{display:grid;grid-template-columns:1fr 1fr;gap:14px}.wpr .grid3{display:grid;grid-template-columns:1.1fr 1fr 1fr;gap:22px}' +
 '.wpr .mapbox{position:relative;border-radius:6px;overflow:hidden;background:#c9c3b6}.wpr .mapbox img{display:block;width:100%;height:100%;object-fit:cover}.wpr .mapbox svg{position:absolute;inset:0}' +
 '.wpr .empty{color:#9b9488;font-size:10px;font-style:italic}.wpr .sw{display:inline-block;width:8px;height:8px;border-radius:1px;margin-right:7px}' +
 '.wpr .bar{height:8px;background:#b9ac95;border-radius:1px}' +
 '.wpr .cb h3{margin-top:2px}.wpr .cb .lead{max-width:none;margin-top:0}.wpr .cb table td,.wpr .cb table th{padding-left:6px}' +
 '.wpr .pp{position:relative;outline:2px dashed #f05a3c;outline-offset:4px;border-radius:4px;background:rgba(240,90,60,.05)}' +
 '.wpr .pp-n{position:absolute;left:-14px;top:-14px;z-index:3;width:22px;height:22px;border-radius:50%;background:#f05a3c;color:#fff;font:700 11px/22px system-ui,sans-serif;text-align:center}';

/** Esri World Imagery export for a lon/lat box (linear lon/lat, so points can be drawn on top). */
export function satUrl([w, s, e, n], width, height) {
  return "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export?bbox=" + [w, s, e, n].map((v) => v.toFixed(5)).join(",") + "&bboxSR=4326&imageSR=4326&size=" + width + "," + height + "&format=jpg&f=image";
}
/** A lon/lat box of the given pixel shape around a point, radius km (half the shorter side). */
export function boxAround(lat, lon, radiusKm, width, height) {
  const ky = 110.57, kx = 111.32 * Math.cos(lat * Math.PI / 180);
  const halfH = (height >= width ? radiusKm * height / width : radiusKm) / ky, halfW = (width >= height ? radiusKm * width / height : radiusKm) / kx;
  return [lon - halfW, lat - halfH, lon + halfW, lat + halfH];
}
/** A box holding two points with a margin, shaped width:height. */
export function boxAroundTwo(a, b, width, height) {
  const lat = (a.lat + b.lat) / 2, lon = (a.lon + b.lon) / 2;
  const kx = 111.32 * Math.cos(lat * Math.PI / 180), ky = 110.57;
  const needW = Math.abs(a.lon - b.lon) * kx * 1.3 + 8, needH = Math.abs(a.lat - b.lat) * ky * 1.3 + 8;
  const r = Math.max(needW / width, needH / height);
  return [lon - (r * width / 2) / kx, lat - (r * height / 2) / ky, lon + (r * width / 2) / kx, lat + (r * height / 2) / ky];
}
const project = ([w, s, e, n], width, height) => (lat, lon) => [((lon - w) / (e - w)) * width, ((n - lat) / (n - s)) * height];

/** The images a program needs (all Esri exports), so the PDF renderer can fetch and inline them. */
export function programImages(licence, values) {
  const out = {};
  if (licence?.lat != null && licence?.lon != null) {
    out.cover = satUrl(boxAround(licence.lat, licence.lon, 1.6, 736, 440), 736, 440);
    out.location = satUrl(boxAround(licence.lat, licence.lon, 5.6, 736, 430), 736, 430);
    const r = values?.route || {};
    if (Number.isFinite(Number(r.warehouse_lat)) && Number.isFinite(Number(r.warehouse_lon)) && r.warehouse_lat !== null && r.warehouse_lon !== null) out.route = satUrl(boxAroundTwo({ lat: licence.lat, lon: licence.lon }, { lat: Number(r.warehouse_lat), lon: Number(r.warehouse_lon) }, 736, 380), 736, 380);
  }
  return out;
}


/** Product rows with totals and (when prices are given) costs. */
export function productPlan(values, prices) {
  const rows = (values?.products || []).map((p) => {
    const total = (Number(p.qty_landing) || 0) + (Number(p.qty_lateral) || 0);
    const price = prices ? prices[productKey(p)] ?? null : null;
    return { ...p, total, price, cost: price != null ? price * total : null };
  });
  return { rows, cost: rows.reduce((a, r) => a + (r.cost || 0), 0), priced: rows.filter((r) => r.cost != null).length };
}
export function holeVolume(values) {
  const iv = values?.intervals || [];
  let m3 = 0;
  for (const i of iv) { const d = Number(i.hole_mm), a = Number(i.top_md), b = Number(i.bottom_md); if (d > 0 && b > a) m3 += Math.PI / 4 * (d / 1000) ** 2 * (b - a); }
  return Math.round(m3 * 10) / 10;
}

export function renderProgram(input) {
  const v = input.values || {};
  const L = input.licence || {};
  const nearby = (input.nearby || []).slice(0, 12);
  const marks = input.marks || {};
  const img = input.images || {};
  const rev = input.rev || "Rev 0", date = fmtDate(input.date) || "";
  const logo = input.logo || "/wellplanner/uniqenergy-logo.png";
  const name = L.name || "Drilling fluid program";
  const preparedFor = v.prepared_for || L.operator || "";
  const plan = v.plan || {};
  const iv = v.intervals || [];
  const layout = cleanLayout(input.layout);
  const VIS = visiblePages(layout);
  const pos = (n) => { const i = VIS.indexOf(String(n)); return i >= 0 ? i + 1 : Number(n) || 0; };
  const ed = input.editable === true;
  const blk = (id, html) => { const inner = marks[id] ? '<div class="pp" data-pp="' + esc(id) + '"><span class="pp-n">' + marks[id] + "</span>" + html + "</div>" : html; return ed ? '<div class="fx" data-f="' + esc(id) + '">' + inner + "</div>" : inner; };
  const lead = (id) => blk(id, v[id] ? '<p class="lead">' + esc(v[id]) + "</p>" : '<p class="lead empty">To be written.</p>');
  const page = (n, inner, opts = {}) => '<div class="page" id="p' + n + '">' + (opts.noHeader ? "" : '<div class="hdr"><img src="' + esc(logo) + '" alt="UniqEnergy"><div class="r"><b>Drilling Fluid Program</b> · ' + esc(name) + "<br>Prepared for " + esc(preparedFor) + " · " + esc(rev) + " · " + esc(date) + "</div></div>") +
    inner + '<div class="ftr"><span>Planned values are estimates to confirm before drilling.</span><span>Standard Mud Program · ' + esc(rev) + " · " + esc(date) + "</span><span>" + pos(n) + " / " + VIS.length + "</span></div></div>";
  const title = (n, t) => '<div class="eyebrow">' + String(pos(n)).padStart(2, "0") + " · " + esc(TOC[n - 1]) + "</div><h2>" + esc(t) + "</h2>";
  const table = (cols, rows, opts = {}) => { const tf = ed && rows.length ? Object.keys(v).find((k) => v[k] === rows) : null; return rows.length ? "<table" + (opts.cls ? ' class="' + opts.cls + '"' : "") + (tf ? ' data-tf="' + esc(tf) + '"' : "") + "><thead><tr>" + cols.map((c) => "<th" + (c.n ? ' class="n"' : "") + ">" + esc(c.label) + "</th>").join("") + "</tr></thead><tbody>" +
    rows.map((r, ri) => "<tr" + (r.__tot ? ' class="tot"' : "") + ">" + cols.map((c) => "<td" + (c.n ? ' class="n"' : "") + (tf && !r.__tot && c.key ? ' data-r="' + ri + '" data-k="' + esc(c.key) + '"' : "") + ">" + (c.html ? c.html(r) : esc(r[c.key] ?? "")) + "</td>").join("") + "</tr>").join("") + "</tbody></table>" : '<p class="empty">To be filled in.</p>'; };
  const mapImg = (src, w, h, overlay) => '<div class="mapbox" style="height:' + h + 'px">' + (src ? '<img src="' + esc(src) + '" alt="">' : "") + '<svg viewBox="0 0 ' + w + " " + h + '" preserveAspectRatio="none">' + overlay + "</svg></div>";
  const ivNames = iv.map((i) => i.name).filter(Boolean);

  const P = {};
  // 1 cover
  P[1] = () => {
    let overlay = "";
    if (L.lat != null) { const pr = project(boxAround(L.lat, L.lon, 1.6, 736, 440), 736, 440); const [x, y] = pr(L.lat, L.lon); overlay = '<circle cx="' + x + '" cy="' + y + '" r="9" fill="#fff" stroke="#1f2326" stroke-width="2"/><circle cx="' + x + '" cy="' + y + '" r="3" fill="#9a5b2e"/>'; }
    return page(1, '<img src="' + esc(logo) + '" alt="UniqEnergy" style="position:absolute;left:40px;top:30px;height:52px">' +
      '<div style="position:absolute;right:40px;top:36px;text-align:right;font-size:9.5px;color:#55595c;line-height:1.5"><b style="color:#1f2326;font-weight:600;font-size:11px">Drilling Fluid Program</b><br>' + esc(rev) + " · " + esc(date) + "</div>" +
      '<div style="position:absolute;left:40px;right:40px;top:104px"><div class="eyebrow">' + esc([L.wellType, L.field && L.field + " field", L.zone].filter(Boolean).join(" · ")) + "</div><h1>" + esc(name) + "</h1>" +
      '<div style="font-size:11px;color:#4a4e51;margin-top:8px">' + esc([L.operator, L.licence && "Licence " + L.licence, L.uwi && "UWI " + L.uwi, L.issued && "Issued " + fmtDate(L.issued)].filter(Boolean).join("  ·  ")) + "</div>" +
      '<div class="figs" style="margin-top:18px"><div class="fig"><div class="v">' + n0(L.md || plan.td_md) + ' m</div><div class="l">Projected depth, MD</div></div><div class="fig"><div class="v">≈' + n0(plan.landing_tvd) + ' m</div><div class="l">Landing, TVD</div></div><div class="fig"><div class="v">≈' + n0(plan.lateral_m) + ' m</div><div class="l">Lateral length</div></div><div class="fig"><div class="v">≈' + n0(v.volumes?.system_m3) + ' m³</div><div class="l">Circulating system at TD</div></div></div>' +
      '<div style="margin-top:22px">' + mapImg(img.cover, 736, 440, overlay) + "</div></div>" +
      '<div class="glass grid3" style="position:absolute;left:40px;right:40px;top:760px;height:220px">' +
      "<div>" + blk("prepared_for", '<h3>Prepared for</h3><div style="font-size:18px;font-weight:300">' + esc(preparedFor) + "</div>") + blk("cover_summary", '<p style="font-size:10px;line-height:1.55;color:#4a4e51;margin-top:10px;white-space:pre-line">' + esc(v.cover_summary || "") + "</p>") + "</div>" +
      '<div><h3>Program</h3><div class="kv" style="grid-template-columns:70px 1fr"><div>Template</div><div>Standard Mud Program</div><div>Mud system</div><div>' + esc(input.mudName || "—") + "</div><div>Intervals</div><div>" + esc(ivNames.join(" · ") || "—") + "</div><div>Basis</div><div>" + (nearby.length ? "Based on " + Math.min(6, nearby.length) + " nearby UniqEnergy wells" : "—") + "</div></div></div>" +
      '<div><h3>Key depths</h3><div class="kv" style="grid-template-columns:80px 1fr"><div>Surface shoe</div><div>≈' + n0(plan.surface_shoe_md) + " m</div><div>Kick-off</div><div>≈" + n0(plan.kop_md) + " m</div><div>Landing</div><div>≈" + n0(plan.landing_md) + " m MD</div><div>Landing TVD</div><div>≈" + n0(plan.landing_tvd) + " m</div><div>TD</div><div>" + n0(plan.td_md || L.md) + " m MD</div></div></div></div>", { noHeader: true });
  };
  // 2 overview
  P[2] = () => page(2, '<div class="body">' + title(2, "Overview") + lead("overview") +
    '<div class="grid2"><div class="card">' + blk("glance", "<h3>At a glance</h3>" + table([{ key: "label", label: "Item" }, { key: "value", label: "" }], v.glance || [])) + "</div>" +
    '<div class="card"><h3>Contents</h3><div class="toc">' + VIS.map((k, i) => "<div><span>" + esc(pageTitleOf(layout, k)) + '</span><span class="n">' + String(i + 1).padStart(2, "0") + "</span></div>").join("") + "</div></div></div>" +
    '<div class="card"><h3>Well</h3><div class="kv"><div>Operator</div><div>' + esc(L.operator) + "</div><div>Licence</div><div>" + esc(L.licence) + "</div><div>UWI</div><div>" + esc(L.uwi) + "</div><div>Field</div><div>" + esc(L.field) + "</div><div>Target</div><div>" + esc(L.zone) + "</div><div>Well type</div><div>" + esc(L.wellType) + "</div><div>Days on well</div><div>" + blk("days", esc(v.days || "—")) + "</div></div></div></div>");
  // 3 location
  P[3] = () => {
    let overlay = "";
    if (L.lat != null) {
      const box = boxAround(L.lat, L.lon, 5.6, 736, 430), pr = project(box, 736, 430), [cx, cy] = pr(L.lat, L.lon);
      const kx = 736 / ((box[2] - box[0]) * 111.32 * Math.cos(L.lat * Math.PI / 180));
      overlay = '<circle cx="' + cx + '" cy="' + cy + '" r="' + (5 * kx) + '" fill="none" stroke="#fff" stroke-width="1.4" stroke-dasharray="5 4"/>' +
        nearby.map((w, i) => { const [x, y] = pr(w.lat, w.lon); return '<circle cx="' + x + '" cy="' + y + '" r="7" fill="#1ce7be" stroke="#1f2326" stroke-width="1"/><text x="' + x + '" y="' + (y + 3.5) + '" font-size="9" font-family="sans-serif" text-anchor="middle" fill="#06202b" font-weight="700">' + (i + 1) + "</text>"; }).join("") +
        '<circle cx="' + cx + '" cy="' + cy + '" r="9" fill="#fff" stroke="#1f2326" stroke-width="2"/>';
    }
    return page(3, '<div class="body">' + title(3, "Location and offsets") + lead("location") + mapImg(img.location, 736, 430, overlay) +
      '<div class="card"><h3>Nearby UniqEnergy wells <em>within 5 km</em></h3>' + table([{ key: "i", label: "#" }, { key: "name", label: "Well" }, { key: "km", label: "Distance", n: true, html: (r) => n1(r.km) + " km" }, { key: "systemName", label: "Mud system" }, { key: "td", label: "TD", n: true, html: (r) => (r.td ? n0(r.td) + " m" : "—") }], nearby.map((w, i) => ({ ...w, i: i + 1 }))) + "</div></div>");
  };
  // 4 design
  P[4] = () => {
    const td = Number(plan.td_md || L.md) || 1, shoe = Number(plan.surface_shoe_md) || 0;
    const H = 470, y = (md) => 30 + Math.min(1, md / td) * (H - 50);
    const holes = iv.map((i, k) => { const w = Math.max(18, Math.min(60, Number(i.hole_mm) / 4 || 30)); return '<rect x="' + (100 - w / 2) + '" y="' + y(Number(i.top_md) || 0) + '" width="' + w + '" height="' + Math.max(2, y(Number(i.bottom_md) || td) - y(Number(i.top_md) || 0)) + '" fill="' + SW[k % SW.length] + '" opacity=".5"/>'; }).join("");
    const ticks = [0, shoe, plan.kop_md, plan.landing_md, td].filter((d) => d != null && d !== "").map((d) => '<line x1="40" x2="46" y1="' + y(Number(d)) + '" y2="' + y(Number(d)) + '" stroke="#8b8f92"/><text x="36" y="' + (y(Number(d)) + 3) + '" font-size="8.5" text-anchor="end" fill="#6b6f72" font-family="monospace">' + n0(d) + "</text>").join("");
    const labels = iv.map((i) => '<text x="140" y="' + ((y(Number(i.top_md) || 0) + y(Number(i.bottom_md) || td)) / 2) + '" font-size="9" fill="#33373a">' + esc(i.name) + " · " + esc(i.hole_mm ? i.hole_mm + " mm" : "") + "</text>" + (i.casing ? '<text x="140" y="' + ((y(Number(i.top_md) || 0) + y(Number(i.bottom_md) || td)) / 2 + 12) + '" font-size="8" fill="#7b7f82">' + esc(i.casing) + "</text>" : "")).join("");
    const schem = '<svg viewBox="0 0 330 ' + H + '" width="100%" height="' + H + '"><rect x="46" y="30" width="108" height="' + (H - 50) + '" fill="#f0e9dc"/>' + holes + '<rect x="96" y="30" width="8" height="' + (H - 50) + '" fill="#6f6352"/>' + (shoe ? '<line x1="70" x2="130" y1="' + y(shoe) + '" y2="' + y(shoe) + '" stroke="#1f2326" stroke-width="2"/>' : "") + ticks + labels + "</svg>";
    // vertical section
    const tvd = Number(plan.landing_tvd) || 0, lat = Number(plan.lateral_m) || 0, kop = Number(plan.kop_md) || 0, land = Number(plan.landing_md) || 0;
    const build = Math.max(0, land - kop), reach = build * 0.64 + lat || 1, maxT = Math.max(tvd, kop, 1) * 1.15;
    const vx = (h) => 60 + h / reach * 640, vy = (t) => 20 + t / maxT * 150;
    const path = tvd && lat ? '<path d="M' + vx(0) + "," + vy(0) + " L" + vx(0) + "," + vy(kop) + " Q" + vx(0) + "," + vy(tvd) + " " + vx(build * 0.64) + "," + vy(tvd) + " L" + vx(reach) + "," + vy(tvd) + '" fill="none" stroke="#1f2326" stroke-width="2"/>' : "";
    const fm = (v.formations || []).filter((f) => Number(f.tvd) > 0 && Number(f.tvd) < maxT).map((f, k) => '<line x1="60" x2="700" y1="' + vy(Number(f.tvd)) + '" y2="' + vy(Number(f.tvd)) + '" stroke="' + TONES[(k * 2 + 3) % TONES.length] + '" stroke-width="5" opacity=".55"/><text x="698" y="' + (vy(Number(f.tvd)) - 4) + '" font-size="8" text-anchor="end" fill="#6b6f72">' + esc(f.name) + "</text>").join("");
    const vsec = '<svg viewBox="0 0 736 190" width="100%" height="190"><rect x="60" y="20" width="640" height="150" fill="#ece5d8"/>' + fm + path + '<text x="56" y="24" font-size="8" text-anchor="end" fill="#6b6f72" font-family="monospace">0</text><text x="56" y="172" font-size="8" text-anchor="end" fill="#6b6f72" font-family="monospace">' + n0(maxT) + '</text><text x="700" y="185" font-size="8" text-anchor="end" fill="#6b6f72">TVD m vs horizontal displacement</text></svg>';
    return page(4, '<div class="body">' + title(4, "Wellbore and casing") + lead("design") +
      '<div class="grid2"><div class="card">' + blk("intervals", "<h3>Wellbore schematic <em>not to scale</em></h3>" + schem) + "</div>" +
      '<div class="card">' + blk("plan", '<h3>Key depths</h3><div class="kv"><div>Surface shoe</div><div>≈' + n0(plan.surface_shoe_md) + " m MD</div><div>Kick-off</div><div>≈" + n0(plan.kop_md) + " m MD</div><div>Landing</div><div>≈" + n0(plan.landing_md) + " m MD</div><div>Landing TVD</div><div>≈" + n0(plan.landing_tvd) + " m</div><div>Lateral</div><div>≈" + n0(plan.lateral_m) + " m " + esc(plan.lateral_dir || "") + "</div><div>TD</div><div>" + n0(plan.td_md || L.md) + " m MD</div></div>") +
      '<h3 style="margin-top:16px">Hole and casing</h3>' + table([{ key: "name", label: "Interval" }, { key: "md", label: "MD m", n: true, html: (r) => n0(r.top_md) + "–" + n0(r.bottom_md) }, { key: "hole_mm", label: "Hole mm", n: true }, { key: "casing", label: "Casing" }], iv) + "</div></div>" +
      '<div class="card"><h3>Vertical section</h3>' + vsec + "</div></div>");
  };
  // 5 formations
  P[5] = () => page(5, '<div class="body">' + title(5, "Formations and hazards") +
    '<div class="card">' + blk("formations", "<h3>Formation tops <em>TVD</em></h3>" + table([{ key: "name", label: "Formation", html: (r) => '<span class="sw" style="background:' + TONES[(v.formations || []).indexOf(r) % TONES.length] + '"></span>' + esc(r.name) }, { key: "tvd", label: "TVD m", n: true, html: (r) => n0(r.tvd) }, { key: "lith", label: "Lithology" }, { key: "hazard", label: "Hazard" }, { key: "risk", label: "Risk", html: (r) => (r.risk ? '<span class="pill risk-' + esc(r.risk) + '">' + esc(r.risk) + "</span>" : "") }], v.formations || [])) + "</div>" +
    '<div class="card">' + blk("events", "<h3>What happened on nearby UniqEnergy wells</h3>" + table([{ key: "well", label: "Well" }, { key: "where", label: "Where" }, { key: "what", label: "What happened" }], v.events || [])) + "</div></div>");
  // 6 fluids
  P[6] = () => {
    const tg = Object.fromEntries((v.targets || []).map((t) => [String(t.interval).toLowerCase(), t]));
    const cards = (v.fluids || []).map((f, k) => { const t = tg[String(f.interval).toLowerCase()] || {}; const i = iv.find((x) => String(x.name).toLowerCase() === String(f.interval).toLowerCase()); return '<div class="card"><h3 style="color:#1f2326;font-size:13px;letter-spacing:0;text-transform:none"><span><span class="sw" style="background:' + SW[k % SW.length] + '"></span>' + esc(f.interval) + "</span><em>" + (i ? n0(i.top_md) + "–" + n0(i.bottom_md) + " m MD" : "") + '</em></h3><div style="font-size:10px;color:#4a4e51;margin:-4px 0 8px">' + esc(f.system) + '</div><div class="kv" style="grid-template-columns:80px 1fr;margin-bottom:8px">' + [["Density", t.density], ["Funnel vis", t.fv], ["Fluid loss", t.fl], ["pH", t.ph], ["Calcium", t.ca]].filter(([, x]) => x).map(([a, b]) => "<div>" + a + "</div><div>" + esc(b) + "</div>").join("") + '</div><ul class="pr">' + [f.practice_1, f.practice_2, f.practice_3].filter(Boolean).map((p) => "<li>" + esc(p) + "</li>").join("") + "</ul></div>"; }).join("");
    return page(6, '<div class="body">' + title(6, "Fluid program by interval") + lead("fluids_text") + blk("fluids", cards ? '<div class="grid2">' + cards + "</div>" : '<p class="empty">To be filled in.</p>') + "</div>");
  };
  // 7 properties
  P[7] = () => {
    const nums = (s) => (String(s || "").replace(/,/g, "").match(/\d+(\.\d+)?/g) || []).map(Number).filter((x) => x > 900 && x < 2500);
    const rows = (v.targets || []).map((t) => ({ ...t, d: nums(t.density) }));
    const lo = 950, hi = Math.max(1150, ...rows.flatMap((r) => r.d)) + 20;
    const bars = rows.map((r, k) => { const y0 = 30 + k * 36; const a = r.d.length ? Math.min(...r.d) : null, b = r.d.length ? Math.max(...r.d) : null; const x = (d) => 150 + (d - lo) / (hi - lo) * 520; return '<text x="140" y="' + (y0 + 12) + '" font-size="9.5" text-anchor="end" fill="#33373a">' + esc(r.interval) + "</text>" + (a != null ? '<rect x="' + x(a === b ? a - 10 : a) + '" y="' + y0 + '" width="' + Math.max(6, x(b) - x(a === b ? a - 10 : a)) + '" height="18" fill="' + SW[k % SW.length] + '"/><text x="' + (x(b) + 6) + '" y="' + (y0 + 12) + '" font-size="8.5" fill="#6b6f72" font-family="monospace">' + esc(r.density) + "</text>" : ""); }).join("");
    const axis = [lo, 1000, 1050, 1100, 1150, 1200, 1250, 1300].filter((d) => d <= hi).map((d) => '<line x1="' + (150 + (d - lo) / (hi - lo) * 520) + '" x2="' + (150 + (d - lo) / (hi - lo) * 520) + '" y1="22" y2="' + (30 + rows.length * 36) + '" stroke="rgba(31,35,38,.08)"/><text x="' + (150 + (d - lo) / (hi - lo) * 520) + '" y="' + (44 + rows.length * 36) + '" font-size="8" text-anchor="middle" fill="#8b8f92" font-family="monospace">' + d + "</text>").join("");
    return page(7, '<div class="body">' + title(7, "Mud properties and weight") + lead("properties_text") +
      '<div class="card"><h3>Mud weight by interval <em>kg/m³</em></h3><svg viewBox="0 0 736 ' + (60 + rows.length * 36) + '" width="100%" height="' + (60 + rows.length * 36) + '">' + axis + bars + "</svg></div>" +
      '<div class="card">' + blk("targets", "<h3>Targets by interval</h3>" + table([{ key: "interval", label: "Interval" }, { key: "density", label: "Density" }, { key: "fv", label: "Funnel viscosity" }, { key: "fl", label: "Fluid loss" }, { key: "ph", label: "pH" }, { key: "ca", label: "Calcium" }], v.targets || [])) + "</div></div>");
  };
  // 8 volumes
  P[8] = () => {
    const vo = v.volumes || {}, hole = holeVolume(v);
    const items = [["Hole at TD", vo.hole_m3 ?? hole], ["Surface", vo.surface_m3], ["Circulating system", vo.system_m3], ["Dilution", vo.dilution_m3], ["Contingency", vo.contingency_m3]];
    const max = Math.max(1, ...items.map(([, x]) => Number(x) || 0));
    return page(8, '<div class="body">' + title(8, "Volumes") + lead("volumes_text") +
      blk("volumes", '<div class="card"><div class="figs" style="border-top:0">' + items.map(([l, x]) => '<div class="fig"><div class="v">' + n1(x) + ' m³</div><div class="l">' + l + "</div></div>").join("") + '</div><div style="margin-top:20px;display:grid;gap:8px">' + items.map(([l, x], k) => '<div style="display:grid;grid-template-columns:130px 1fr 60px;gap:10px;align-items:center;font-size:10px"><span>' + l + '</span><div class="bar" style="width:' + ((Number(x) || 0) / max * 100) + "%;background:" + SW[k % SW.length] + '"></div><span style="text-align:right;font-family:monospace">' + n1(x) + "</span></div>").join("") + "</div></div>") +
      '<div class="card"><h3>Hole volume by interval</h3>' + table([{ key: "name", label: "Interval" }, { key: "len", label: "Length m", n: true, html: (r) => n0((Number(r.bottom_md) || 0) - (Number(r.top_md) || 0)) }, { key: "hole_mm", label: "Hole mm", n: true }, { key: "vol", label: "Volume m³", n: true, html: (r) => n1(Math.PI / 4 * ((Number(r.hole_mm) || 0) / 1000) ** 2 * ((Number(r.bottom_md) || 0) - (Number(r.top_md) || 0))) }], iv) + "</div></div>");
  };
  // 9 products
  P[9] = () => {
    const plan9 = productPlan(v, input.prices || null);
    const priced = !!input.prices;
    const cols = [{ key: "name", label: "Product" }, { key: "use", label: "Use" }, { key: "unit", label: "Unit", n: true }, { key: "qty_landing", label: "To landing", n: true, html: (r) => n0(r.qty_landing) }, { key: "qty_lateral", label: "Lateral", n: true, html: (r) => n0(r.qty_lateral) }, { key: "total", label: "Total", n: true, html: (r) => "<b>" + n0(r.total) + "</b>" }];
    if (priced) cols.push({ key: "price", label: input.example ? "Example $/unit" : "$/unit", n: true, html: (r) => (r.price != null ? n0(r.price) : "—") }, { key: "cost", label: input.example ? "Example cost $" : "Cost $", n: true, html: (r) => (r.cost != null ? n0(r.cost) : "—") });
    const rows = [...plan9.rows]; if (priced) rows.push({ __tot: true, name: input.example ? "Example total" : "Total", cost: plan9.cost, total: null, qty_landing: null, qty_lateral: null, price: null });
    const top = plan9.rows.filter((r) => r.cost).sort((a, b) => b.cost - a.cost).slice(0, 6);
    const bars = priced && top.length ? '<div class="card"><h3>' + (input.example ? "Largest example costs" : "Largest costs") + '</h3><div style="display:grid;gap:6px">' + top.map((r) => '<div style="display:grid;grid-template-columns:150px 1fr 70px;gap:10px;align-items:center;font-size:9.5px"><span>' + esc(r.name) + '</span><div class="bar" style="width:' + (r.cost / top[0].cost * 100) + '%"></div><span style="text-align:right;font-family:monospace">' + money(r.cost) + "</span></div>").join("") + "</div></div>" : "";
    return page(9, '<div class="body"><div style="display:flex;justify-content:space-between;align-items:flex-end"><div>' + title(9, "Products and quantities") + "</div>" + (priced && input.example ? '<span class="ex">EXAMPLE PRICING</span>' : "") + "</div>" + lead("products_text") +
      '<div class="card">' + blk("products", "<h3>Product plan <em>" + esc(input.mudName || "") + "</em></h3>" + table(cols, rows, { cls: "tight" })) + "</div>" + bars + "</div>");
  };
  // 10 solids
  P[10] = () => {
    const heads = [0, 1, 2, 3].map((k) => ivNames[k] || "Interval " + (k + 1));
    return page(10, '<div class="body">' + title(10, "Solids control and equipment") + lead("solids_text") +
      '<div class="card">' + blk("equipment", "<h3>Equipment</h3>" + table([{ key: "item", label: "Item" }, { key: "spec", label: "Spec" }, { key: "setting", label: "Setting" }, { key: "intervals", label: "Intervals" }], v.equipment || [])) + "</div>" +
      '<div class="card">' + blk("solids_targets", "<h3>Solids targets</h3>" + table([{ key: "property", label: "Property" }, { key: "i1", label: heads[0] }, { key: "i2", label: heads[1] }, { key: "i3", label: heads[2] }, { key: "i4", label: heads[3] }], v.solids_targets || [])) + "</div></div>");
  };
  // 11 contingency and HSE
  P[11] = () => page(11, '<div class="body">' + title(11, "Contingency, HSE and disposal") +
    '<div class="card">' + blk("contingency", "<h3>Contingency</h3>" + table([{ key: "problem", label: "Problem" }, { key: "signs", label: "Signs" }, { key: "response", label: "Response" }, { key: "products", label: "Products" }], v.contingency || [])) + "</div>" +
    '<div class="card">' + blk("hse", "<h3>HSE and disposal</h3>" + table([{ key: "topic", label: "Topic" }, { key: "text", label: "" }], v.hse || [])) + "</div></div>");
  // 12 route
  P[12] = () => {
    const r = v.route || {};
    let overlay = "";
    const wlat = Number(r.warehouse_lat), wlon = Number(r.warehouse_lon);
    const hasW = r.warehouse_lat != null && r.warehouse_lon != null && Number.isFinite(wlat) && Number.isFinite(wlon);
    if (L.lat != null && hasW) {
      const pr = project(boxAroundTwo({ lat: L.lat, lon: L.lon }, { lat: wlat, lon: wlon }, 736, 380), 736, 380); const [a, b] = pr(L.lat, L.lon), [c, d] = pr(wlat, wlon);
      overlay = '<line x1="' + c + '" y1="' + d + '" x2="' + a + '" y2="' + b + '" stroke="#fff" stroke-width="3" stroke-dasharray="8 6"/><circle cx="' + c + '" cy="' + d + '" r="8" fill="#9a5b2e" stroke="#fff" stroke-width="2"/><circle cx="' + a + '" cy="' + b + '" r="9" fill="#fff" stroke="#1f2326" stroke-width="2"/>';
    }
    const straight = L.lat != null && hasW ? km(L.lat, L.lon, wlat, wlon) : null;
    return page(12, '<div class="body">' + title(12, "Route to site") + lead("route_text") + (hasW ? mapImg(img.route, 736, 380, overlay) : "") +
      '<div class="grid2"><div class="card">' + blk("route", '<h3>Delivery</h3><div class="kv"><div>From</div><div>' + esc(r.warehouse || "—") + "</div><div>Carrier</div><div>" + esc(r.carrier || "—") + "</div><div>Road distance</div><div>" + (r.distance_km ? n1(r.distance_km) + " km" : "—") + "</div><div>Drive</div><div>" + esc(r.drive || "—") + "</div><div>Straight line</div><div>" + (straight != null ? n0(straight) + " km" : "—") + "</div></div>") +
      blk("route_notes", '<h3 style="margin-top:14px">Notes</h3><ul class="pr">' + (v.route_notes || []).map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul>") + "</div>" +
      '<div class="card">' + blk("roads", "<h3>Roads</h3>" + table([{ key: "road", label: "Road" }, { key: "km", label: "km", n: true, html: (x) => n1(x.km) }], v.roads || [])) + "</div></div></div>");
  };
  // custom pages: blocks of text, a simple table, or key-value rows (data-ce marks what the editor can type into)
  const ce = (kind, attrs, ph) => (ed ? ' data-ce="' + kind + '"' + attrs + (ph ? ' data-ph="' + esc(ph) + '"' : "") : "");
  const customPage = (id) => {
    const pg = layout.custom[id];
    const blocks = (pg?.blocks || []).map((b) => {
      const B = ' data-b="' + esc(b.id) + '"';
      const head = b.title || ed ? "<h3" + ce("bt", B, "Block title") + ">" + esc(b.title) + "</h3>" : "";
      let body = "";
      if (b.kind === "text") body = b.text || ed ? '<p class="lead"' + ce("text", B, "Type here") + ">" + esc(b.text) + "</p>" : "";
      else if (b.kind === "table") body = "<table><thead><tr>" + b.cols.map((c, ci) => "<th" + ce("col", B + ' data-i="' + ci + '"', "Column") + ">" + esc(c) + "</th>").join("") + "</tr></thead><tbody>" +
        b.rows.map((r, ri) => "<tr>" + r.cells.map((c, ci) => "<td" + ce("cell", B + ' data-r="' + ri + '" data-i="' + ci + '"', "") + ">" + esc(c) + "</td>").join("") + "</tr>").join("") + "</tbody></table>";
      else if (b.kind === "kv") body = '<div class="kv">' + b.items.map((it, ri) => "<div" + ce("k", B + ' data-r="' + ri + '"', "Label") + ">" + esc(it.k) + "</div><div" + ce("v", B + ' data-r="' + ri + '"', "Value") + ">" + esc(it.v) + "</div>").join("") + "</div>";
      return '<div class="card cb"' + B + ">" + head + body + "</div>";
    }).join("");
    return page(id, '<div class="body"><div class="eyebrow">' + String(pos(id)).padStart(2, "0") + " · " + esc(pg?.title || "Page") + "</div><h2" + ce("pt", "", "Page title") + ">" + esc(pg?.title || "Page") + "</h2>" + blocks + "</div>");
  };
  const only = input.only && input.only.length ? input.only.map(String) : VIS;
  return { css: REPORT_CSS, pages: only.map((n) => { try { return { n, html: layout.custom[n] ? customPage(n) : P[n]() }; } catch (e) { return { n, html: page(n, '<div class="body"><p class="empty">This page could not be drawn (' + esc(e?.message || e) + ").</p></div>") }; } }) };
}

export const PAGE_SIZE = { width: PW, height: PH };
