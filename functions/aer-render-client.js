// Client for aerRender (render/ codebase): sends an HTML document and gets back the PDF / images and the rendered text.
// target() -> the renderer URL; token(url) -> an ID token for it (the answer job's own service account).
/** A render problem the caller can show or retry (code "rejected"). */
export class AnswerError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

/** Sends one HTML document to aerRender. Returns { pdf, png, jpg (Buffers), text, pages, blocked }. Render problems become AnswerError("rejected") so Grok can fix them. */
export async function renderDocument(request, { fetchImpl = globalThis.fetch, target, token }) {
  const url = await target();
  let response;
  try {
    response = await fetchImpl(url, { method: "POST", headers: { Authorization: `Bearer ${await token(url)}`, "Content-Type": "application/json" }, body: JSON.stringify(request), signal: AbortSignal.timeout(110_000) });
  } catch (error) {
    throw new AnswerError("rejected", `The document renderer did not answer (${error instanceof Error ? error.name : "error"}). Try a simpler document.`);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new AnswerError("rejected", String(body?.error || `The document renderer failed (${response.status}).`).slice(0, 500));
  const out = { text: String(body.text || ""), pages: body.pages ?? null, blocked: Array.isArray(body.blocked) ? body.blocked : [], imageHeight: body.imageHeight ?? null,
    previews: (Array.isArray(body.previews) ? body.previews : []).filter((u) => typeof u === "string" && u.startsWith("data:image/jpeg;base64,")),
    previewInk: (Array.isArray(body.previewInk) ? body.previewInk : []).map(Number) };
  for (const k of ["pdf", "png", "jpg"]) if (typeof body[k] === "string") out[k] = Buffer.from(body[k], "base64");
  return out;
}
